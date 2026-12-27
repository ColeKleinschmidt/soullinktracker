"""Accepts snapshots from each player's browser and holds their dashboard state."""

from __future__ import annotations

import copy
import threading
import time
import uuid
from typing import Callable

from .game_data import GameData
from .platinum import GameState, SaveNotLoaded, SnapshotError, parse_snapshot
from .roster import ABSENT_SINCE, apply_snapshot, settle
from .storage import Store

# The Lua script writes every second, so an older file means it has stopped.
GAME_STALE_AFTER_SECONDS = 15
# The reading tab checks in every 5 seconds.
CONTACT_STALE_AFTER_SECONDS = 20
# The reader sends the player's position about twice a second while they move; older than this and it is not trusted.
POSITION_STALE_AFTER_SECONDS = 10
# While a better sender is sending, a lesser one that is also sending for the same player is told its data is not needed and changes nothing. Two senders would
# hash the same game differently, each telling the other its data was unknown, and the 150 KB snapshot would go back and forth (and "who is reading the game", and
# the messages worded for each, would flip with every request). The order, best first: a helper (a program that reads the game from outside DeSmuME), the game
# running in the browser ("emulator"), a browser page reading the Lua script's folder ("page": its file is only as fresh as the script that last wrote it).
SENDER_ORDER = ("helper", "emulator", "page")
HELPER_QUIET_SECONDS = 30


def parse_position(data: object) -> dict:
    """A player's live position, {map, x, z, facing}, from what the reader's page sends. Raises ValueError (or KeyError, TypeError) if it is not one:
    a map number below 1024 and tiles below 4096, as the game's own locations are. The real server and the design preview's partner simulator both use it,
    so they cannot disagree about what a position is."""
    position = {"map": int(data["map"]), "x": int(data["x"]), "z": int(data["z"]), "facing": int(data.get("facing", 0))}  # type: ignore[index, attr-defined]
    if not (0 <= position["map"] < 1024 and 0 <= position["x"] < 4096 and 0 <= position["z"] < 4096):
        raise ValueError("Not a position.")
    return position


class PositionTrail:
    """The last few seconds of where a player was, each position with the time it was written (in memory only, like the position itself). The page that draws the partner
    asks for these and not just the latest: a poll that came late, or two positions that arrived together, then cost it no step, and it can play them back at the times
    they were taken. A position that is the same as the one before is not a new step; it only shows the game is still being played."""

    #: How many steps are kept, and how far back they are offered.
    LENGTH = 12
    SPAN_SECONDS = 4.0

    def __init__(self) -> None:
        self._steps: list[tuple[float, dict]] = []
        self._heard = -float("inf")

    def add(self, position: dict, at: float) -> None:
        """A position written at time `at` (the server's clock). One that is not later than the last step is put just after it, so the steps stay in order."""
        self._heard = max(self._heard, at)
        if self._steps and self._steps[-1][1] == position:
            return
        if self._steps and at <= self._steps[-1][0]:
            at = self._steps[-1][0] + 0.001
        self._steps.append((at, position))
        del self._steps[:-self.LENGTH]

    @property
    def latest(self) -> dict | None:
        return self._steps[-1][1] if self._steps else None

    @property
    def heard(self) -> float:
        """When the game last wrote a position (even the same one again): a position that has not been renewed for a few seconds is stale."""
        return self._heard

    def recent(self, now: float) -> list[tuple[dict, float]]:
        """The steps of the last few seconds, oldest first, each with how many seconds ago it was written; the newest is always there."""
        kept = [(position, round(now - at, 3)) for at, position in self._steps if now - at <= self.SPAN_SECONDS]
        return kept or ([(self._steps[-1][1], round(now - self._steps[-1][0], 3))] if self._steps else [])


class TrackerService:
    def __init__(self, store: Store, owner: str,
                 clock: Callable[[], float] = time.time,
                 on_failures: Callable[[list[dict]], None] | None = None,
                 game_data: GameData | None = None) -> None:
        self._on_failures = on_failures
        self._store = store
        self._owner = owner
        self._clock = clock
        self._game_data = game_data or GameData()
        self._lock = threading.Lock()
        self._instance = uuid.uuid4().hex[:8]  # distinguishes server restarts
        self._revision = 0
        self._document: dict | None = None  # matches what is stored
        self._unreadable: list[str] = []
        self._content_id: str | None = None  # the last upload accepted
        self._game_status = "waiting"
        self._game_message = ""
        self._contact_at: float | None = None
        self._game_seen_at: float | None = None
        self._location: dict | None = None  # where the player is, from the snapshot: in memory only
        self._trail = PositionTrail()  # the live position and the last few steps before it, from the reader's small file: in memory only
        self._source: str | None = None  # who sent the last thing: "helper", "page" (the browser reading the Lua script's folder) or "emulator" (the game running in the browser)
        self._sender_at: dict[str, float] = {}  # when each kind of sender last sent anything that was heard

    def use_game_data(self, data: GameData) -> None:
        """The data of the game this tracker is for (the run's own game, from its pack): what later snapshots are described with."""
        with self._lock:
            self._game_data = data

    def via(self) -> str | None:
        """Who is sending this player's game: "helper", "page" (the browser and the Lua script's folder), "emulator" (the game running in the browser), or None before anything has been sent."""
        with self._lock:
            return self._source

    def _yields(self, source: str, now: float) -> str | None:
        """Notes who is sending. Returns the better sender that has sent lately if this one should be ignored (the lock is held), else None."""
        better = SENDER_ORDER[:SENDER_ORDER.index(source)] if source in SENDER_ORDER else ()
        for other in better:
            if now - self._sender_at.get(other, -float("inf")) < HELPER_QUIET_SECONDS:
                return other
        self._sender_at[source] = now
        self._source = source
        return None

    def set_position(self, position: dict, age: float = 0.0, source: str = "page") -> None:
        """The player's live position ({map, x, z, facing}), sent a couple of times a second, and how many seconds ago the game wrote it (the page that forwards it
        knows from the file's own time, so a slow request or a late look at the file does not move the step in time). Never stored: it is gone in seconds."""
        with self._lock:
            now = self._clock()
            if self._yields(source, now):
                return
            self._trail.add(position, now - min(max(age, 0.0), POSITION_STALE_AFTER_SECONDS))

    def locate(self) -> tuple[dict | None, float | None]:
        """Where the player is, while their game is being read (None otherwise, so a closed game leaves no marker behind), and how many seconds ago the reader sent
        it: the live position when the reader sends one (the page uses its age to play the steps back at the times they were taken), else the snapshot's, with no age
        (the map is current, the tile may lag)."""
        with self._lock:
            if self._status()[0] != "ok":
                return None, None
            age = self._clock() - self._trail.heard
            if self._trail.latest and age < POSITION_STALE_AFTER_SECONDS:
                return self._trail.latest, age
            return self._location, None

    def trail(self) -> list[tuple[dict, float]]:
        """The steps of the last few seconds that the live position took, oldest first, each with how many seconds ago it was written (empty when there is no live
        position: a closed game, or only the snapshot's)."""
        with self._lock:
            if self._status()[0] != "ok" or self._clock() - self._trail.heard >= POSITION_STALE_AFTER_SECONDS:
                return []
            return self._trail.recent(self._clock())

    def location(self) -> dict | None:
        """Where the player is (see `locate`)."""
        return self.locate()[0]

    def restore(self) -> None:
        """Show the most recent save before the game is connected."""
        with self._lock:
            self._document = self._store.latest(self._owner)
            self._revision += 1

    def upload(self, text: str, content_id: str, age_seconds: float, source: str = "page") -> dict:
        """Apply a snapshot. Raises StorageError if it could not be saved."""
        with self._lock:
            now = self._clock()
            winner = self._yields(source, now)
            if winner:
                return {"accepted": True, winner: True}
            self._contact_at = now
            self._saw_game(now - age_seconds)
            if age_seconds > GAME_STALE_AFTER_SECONDS:
                # An old file must not replace newer data.
                return {"accepted": False}
            try:
                state = parse_snapshot(text)
            except SaveNotLoaded as error:
                self._set_game("waiting", str(error))
            except SnapshotError as error:
                self._set_game("error", str(error))
            else:
                if state.failures and self._on_failures:
                    self._on_failures(state.failures)
                self._apply(state, now)
                self._set_game("ok", "Reading your game.")
            self._content_id = content_id
            return {"accepted": True}

    def heartbeat(self, content_id: str, age_seconds: float, source: str = "page") -> dict:
        """The sender has nothing new. `resend` asks for the data again."""
        with self._lock:
            now = self._clock()
            winner = self._yields(source, now)
            if winner:
                return {"resend": False, winner: True}
            self._contact_at = now
            known = content_id == self._content_id
            self._saw_game(now - age_seconds)
            if age_seconds <= GAME_STALE_AFTER_SECONDS:
                if known and self._game_status == "ok" and self._document:
                    pokemon = copy.deepcopy(self._document["pokemon"])
                    if settle(pokemon, now):
                        self._commit({**self._document, "pokemon": pokemon})
            return {"resend": not known}

    def _saw_game(self, written_at: float) -> None:
        """Record when the game last wrote, not when we heard about it."""
        self._game_seen_at = max(written_at, self._game_seen_at or written_at)

    def _winning_party(self, state: GameState) -> list[dict]:
        """The party as it is now, in a form small enough to keep with every trainer beaten."""
        keep = ("key", "species_id", "species", "nickname", "level", "is_shiny", "is_egg", "gender", "form",
                "types", "held_item", "ability", "nature", "hp", "max_hp")
        party = sorted((slot for slot in state.slots if slot.area == "party"), key=lambda slot: slot.slot)
        team = []
        for slot in party:
            described = self._game_data.describe(slot.pokemon)
            entry = {name: described[name] for name in keep if name in described}
            entry["moves"] = described["moves"]
            team.append(entry)
        return team

    def _apply(self, state: GameState, now: float) -> None:
        trainer = state.trainer
        save_id = f"{self._owner}:{trainer.trainer_id:05}-{trainer.secret_id:05}"
        switched = not self._document or self._document["_id"] != save_id
        previous = self._store.load(save_id) if switched else self._document

        # Work on a copy so a failed write leaves the current state untouched.
        document = copy.deepcopy(previous) if previous else {
            "_id": save_id, "owner": self._owner, "pokemon": {}}
        trainer_info = {"name": trainer.name, "id": trainer.trainer_id}
        changed = previous is None or document.get("trainer") != trainer_info
        document["trainer"] = trainer_info
        changed |= apply_snapshot(document["pokemon"], state, self._game_data, now)
        if state.defeated is not None and document.get("defeated") != state.defeated:
            before = document.get("defeated")
            # Trainers beaten since the last reading (never on the first one, which only shows
            # what was beaten long ago): the party that won is kept with them.
            fresh = sorted(set(state.defeated) - set(before)) if before is not None else []
            if fresh:
                team = self._winning_party(state)
                won = document.setdefault("beaten_with", {})
                for number in fresh:
                    won[str(number)] = team
            document["defeated"] = state.defeated
            changed = True
        if state.rival is not None and document.get("rival") != state.rival:
            document["rival"] = state.rival
            changed = True
        # Whether the player is a boy or a girl, for the picture that marks them on their partner's map (kept apart from `trainer`, whose two fields the API promises).
        if state.gender is not None and document.get("gender") != state.gender:
            document["gender"] = state.gender
            changed = True
        # Where the player is now is only ever kept in memory: it changes often, means nothing once the game stops, and
        # would otherwise rewrite the whole saved document each time. Nothing of it reaches the database.
        self._location = state.location
        if state.item_flags is not None and document.get("item_flags") != state.item_flags:
            document["item_flags"] = state.item_flags
            changed = True
        # Kept as the game has it now, not added to: a save loaded from before a gift puts the item back on the map.
        if state.gifts is not None and document.get("gifts") != state.gifts:
            document["gifts"] = state.gifts
            changed = True
        # The items this save has ever had, in the bag or held by one of its Pokémon, and only ever added to: a key item or a TM stays "had" after it is used up or
        # given away, which the bag alone could not say. A reader without the bag adds nothing.
        if state.bag is not None:
            seen = set(document.get("items_seen", ())) | set(state.bag) | {slot.pokemon.held_item for slot in state.slots if slot.pokemon.held_item}
            if sorted(seen) != document.get("items_seen"):
                document["items_seen"] = sorted(seen)
                changed = True
        if not state.unreadable:
            changed |= settle(document["pokemon"], now)

        if changed:
            self._commit(document)
        elif switched:
            self._document = document
            self._revision += 1
        if state.unreadable != self._unreadable:
            self._unreadable = state.unreadable
            self._revision += 1

    def _commit(self, document: dict) -> None:
        self._store.save(document)
        self._document = document
        self._revision += 1

    def _set_game(self, status: str, message: str) -> None:
        if (status, message) != (self._game_status, self._game_message):
            self._game_status, self._game_message = status, message
            self._revision += 1

    def _status(self) -> tuple[str, str]:
        now = self._clock()
        helper = self._source == "helper"
        emulator = self._source == "emulator"
        if self._contact_at is None:
            return "waiting", "Connect your game to start."
        if now - self._contact_at > CONTACT_STALE_AFTER_SECONDS:
            return "stale", ("Lost contact with the helper. Is it running?" if helper
                             else "Lost contact with the game in your browser. Is the page still open?" if emulator
                             else "Lost contact with the page that reads your game.")
        if self._game_seen_at is None or now - self._game_seen_at > GAME_STALE_AFTER_SECONDS:
            return "stale", ("The helper can't read your game. Is DeSmuME open with your game loaded?" if helper
                             else "The game in your browser is paused or closed." if emulator
                             else "The game data is old. Is DeSmuME running with the Lua script?")
        return self._game_status, self._game_message

    def describe(self, mon, fields: tuple[str, ...]) -> dict:
        """What the game's data says of a Pokémon, with only the named fields."""
        described = self._game_data.describe(mon)
        return {name: described[name] for name in fields if name in described}

    def mark_traded(self, pokemon_key: str) -> None:
        """A Pokémon this player gave to their partner (docs/MULTIPLAYER_PLAN.md, Phase 3): not lost, not missing, and it comes back as it was if it is traded back. The game
        stops reporting it a moment later, which would otherwise make it "missing". Who it went to is not kept (a run has two players, and a
        name kept here would end up in this player's export and outlive the partner's account): the screens say "your partner" or "you"."""
        with self._lock:
            document = self._document
            entry = (document or {}).get("pokemon", {}).get(pokemon_key)
            if entry is None:
                return
            pokemon = copy.deepcopy(document["pokemon"])
            pokemon[pokemon_key].pop(ABSENT_SINCE, None)
            pokemon[pokemon_key].update(location="traded", box=None, slot=None)
            self._commit({**document, "pokemon": pokemon})

    def knows(self, pokemon_key: str) -> bool:
        """Whether this Pokémon is in the current save's party or boxes. One the game no longer has (a catch undone by loading an
        older save) is remembered but "missing", and can't be linked."""
        with self._lock:
            entry = (self._document or {}).get("pokemon", {}).get(pokemon_key)
            return entry is not None and entry["location"] not in ("missing", "traded")

    def status(self) -> tuple[str, str]:
        """Whether the game is connected, and a message about it, without the Pokémon."""
        with self._lock:
            return self._status()

    def state(self, since: str | None = None) -> dict:
        """`pokemon` is left out if nothing has changed from revision `since`."""
        with self._lock:
            status, message = self._status()
            document = self._document or {}
            revision = f"{self._instance}-{self._revision}"
            state = {
                "status": status,
                "message": message,
                "revision": revision,
                # How the game is being read: "helper", "page" (the browser and the Lua script's folder), "emulator" (the game running in the browser), or None before anything has been sent.
                "via": self._source,
                "trainer": document.get("trainer"),
                "unreadable": list(self._unreadable),
            }
            if since != revision:
                state["pokemon"] = [
                    {k: v for k, v in entry.items() if k != ABSENT_SINCE}
                    for entry in copy.deepcopy(list(document.get("pokemon", {}).values()))
                ]
            return state


# How long a game's data, built from its pack, is kept before the pack is looked at again (a pack is changed in place when its data is rebuilt), and how long after
# a failed look the baseline is used before the next try.
GAME_DATA_KEPT_SECONDS = 300
GAME_DATA_RETRY_SECONDS = 60


class Trackers:
    """One TrackerService for each player in a run."""

    def __init__(self, store: Store, clock: Callable[[], float] = time.time,
                 on_failures: Callable[[list[dict]], None] | None = None,
                 dex_source: Callable[[str], dict | None] | None = None) -> None:
        self._store = store
        self._clock = clock
        self._on_failures = on_failures
        self._game_data = GameData()
        # Where a game's own data is read from: a function from the game's name to the `dex` of its newest map pack (or None). Set by the run routes, which hold the database.
        self.dex_source = dex_source
        self._games: dict[str, tuple[float, GameData]] = {}
        self._lock = threading.Lock()
        self._services: dict[str, TrackerService] = {}

    def game_data(self, game: str | None) -> GameData:
        """The data a run's game is described with: the baseline with the game's own facts (names, types, base HP, moves) from its pack when it has them. Kept for a few minutes."""
        if not game or not self.dex_source:
            return self._game_data
        now = self._clock()
        with self._lock:
            kept = self._games.get(game)
            if kept and now < kept[0]:
                return kept[1]
        try:
            dex = self.dex_source(game)
            data, until = (self._game_data.with_dex(dex), now + GAME_DATA_KEPT_SECONDS) if dex else (self._game_data, now + GAME_DATA_KEPT_SECONDS)
        except Exception:  # noqa: BLE001 - a pack that cannot be read must not stop anyone's game from being tracked
            data, until = self._game_data, now + GAME_DATA_RETRY_SECONDS
        with self._lock:
            self._games[game] = (until, data)
        return data

    def get(self, owner: str, game: str | None = None) -> TrackerService:
        """The tracker of one player in one run. Given the run's game, it describes Pokémon with that game's own data."""
        data = self.game_data(game) if game else None
        with self._lock:
            service = self._services.get(owner)
            if service is None:
                service = TrackerService(self._store, owner, self._clock,
                                         self._on_failures, data or self._game_data)
                # Kept only if this works, so a database error is retried.
                service.restore()
                self._services[owner] = service
        if data is not None:
            service.use_game_data(data)
        return service
