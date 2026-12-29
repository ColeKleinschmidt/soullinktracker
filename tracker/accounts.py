"""Players, their sign-in sessions and the runs they play together."""

from __future__ import annotations

import base64
import hashlib
import re
import secrets
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Callable

from .catalogue import DEFAULT_GAME, DEFAULT_MODE, MODES, max_players, mode_of, playable_games
from .discord import Identity
from .storage import AlreadyInRun, Store

# How long a sign-in lasts without the player coming back. It starts over whenever it has less than half left and the player is
# on the site, so someone who plays now and then never has to sign in again.
SESSION_SECONDS = 90 * 24 * 60 * 60
# The most runs one player may be in at once. Enforced here, never only in the page.
MAX_RUNS = 3
MAX_RUN_NAME = 40
# No 0/O or 1/I/L, which are easy to misread. 10 characters is about 49 bits.
INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
INVITE_LENGTH = 10
JOIN_ATTEMPTS = 10
JOIN_WINDOW_SECONDS = 10 * 60
# The dashboard asks for its state every second, so don't read the session and
# run from the database every time. Changes made here clear the cache at once.
# This assumes a single server process.
CACHE_SECONDS = 10
# Pairing a helper (a program that reads the game from outside DeSmuME): the player asks the site for a short code, types it into the helper
# within ten minutes, and the helper gets a long-lived token of its own. The token is shown once and only its hash is kept, as with sessions.
PAIRING_SECONDS = 10 * 60
PAIRING_LENGTH = 6
# Most helpers one player may have paired at once (a laptop, a desktop, a second drive...).
MAX_DEVICES = 5
MAX_DEVICE_NAME = 40
# Guessing a code: it takes 31^6 tries to hit one, but nobody is signed in when a helper pairs, so the limit is on where the tries come from, and on all of them.
PAIR_ATTEMPTS = 10
PAIR_ATTEMPTS_ALL = 60
PAIR_WINDOW_SECONDS = 60


class AccountError(ValueError):
    """A request that cannot be done. The message is shown to the player."""

    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class Player:
    """The signed-in player, as worked out from their session. `run` is the one they are looking at (the one a request asked
    for, if they are in it, else their newest); `runs` is every run they are in."""

    user: dict
    run: dict | None
    runs: tuple[dict, ...] = ()

    @property
    def tracking_key(self) -> str | None:
        """Whose game data this player may read and write."""
        return f"{self.run['_id']}/{self.user['_id']}" if self.run else None

    @property
    def partner_key(self) -> str | None:
        """Whose game data this player may also read, but never write."""
        if self.run:
            for member in self.run["members"]:
                if member != self.user["_id"]:
                    return f"{self.run['_id']}/{member}"
        return None


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_invite() -> str:
    return "".join(secrets.choice(INVITE_ALPHABET) for _ in range(INVITE_LENGTH))


def clean_invite(code: str) -> str:
    """The code from what a player typed or pasted: the code itself (in any case, with spaces or dashes), or an invite link."""
    found = re.search(r"[?&/]join[=/]([^\s&#]+)", code)
    return re.sub(r"[\s-]", "", found.group(1) if found else code).upper()


def _limit_message() -> str:
    return f"You can be in {MAX_RUNS} runs at most. Leave or delete one first."


class Accounts:
    def __init__(self, store: Store, clock: Callable[[], float] = time.time) -> None:
        self._store = store
        self._clock = clock
        self._lock = threading.Lock()
        self._cache: dict[str, tuple[float, dict, list[dict]]] = {}
        # Sessions whose time was just made longer, so the page can give the browser's cookie the longer time too.
        self._extended: set[str] = set()
        self._generation = 0
        self._join_attempts: dict[str, list[float]] = {}
        self._pair_attempts: dict[str, list[float]] = {}
        # Helpers' tokens, remembered for a few seconds as the sessions are: a helper uploads every second.
        self._device_cache: dict[str, tuple[float, Player]] = {}

    @property
    def store(self) -> Store:
        return self._store

    def _time(self) -> datetime:
        return datetime.fromtimestamp(self._clock(), timezone.utc)

    def _forget_cached(self) -> None:
        with self._lock:
            self._generation += 1
            self._cache.clear()
            self._device_cache.clear()

    # Sessions -----------------------------------------------------------

    def sign_in(self, identity: Identity) -> str:
        """Record the player and return a new session token."""
        user_id = f"discord:{identity.discord_id}"
        self._store.save_user(
            {"_id": user_id, "name": identity.name, "avatar": identity.avatar})
        token = secrets.token_urlsafe(32)
        # Only a hash is stored, so reading the database does not reveal tokens.
        self._store.create_session(
            _digest(token), user_id, self._time() + timedelta(seconds=SESSION_SECONDS))
        self._forget_cached()
        return token

    def take_extended(self, token: str | None) -> bool:
        """Whether this session's time was made longer since the last time this was asked (once true, it is not true again)."""
        if not token:
            return False
        with self._lock:
            key = _digest(token)
            if key in self._extended:
                self._extended.discard(key)
                return True
            return False

    def sign_out(self, token: str) -> None:
        self._store.delete_session(_digest(token))
        self._forget_cached()

    def player(self, token: str | None, run_id: str | None = None) -> Player | None:
        """The player the session belongs to, looking at run `run_id` if they are in it, else at their newest run."""
        if not token:
            return None
        key = _digest(token)
        now = self._clock()
        with self._lock:
            cached = self._cache.get(key)
            generation = self._generation
        if cached and now - cached[0] < CACHE_SECONDS:
            user, runs = cached[1], cached[2]
        else:
            session = self._store.session(key, self._time())
            user = self._store.user(session["user_id"]) if session else None
            if not session or not user:
                return None
            user_id = user["_id"]
            if session["expires_at"] - self._time() < timedelta(seconds=SESSION_SECONDS / 2):
                self._store.extend_session(key, self._time() + timedelta(seconds=SESSION_SECONDS))
                with self._lock:
                    self._extended.add(key)
            runs = self._store.runs_for(user_id)
            with self._lock:
                # Don't keep a result that a change made stale while we were reading.
                if generation == self._generation:
                    self._cache[key] = (now, user, runs)
        chosen = next((one for one in runs if one["_id"] == run_id), runs[0] if runs else None)
        return Player(user, chosen, tuple(runs))

    # Runs ---------------------------------------------------------------

    def create_run(self, player: Player, name: str, mode: str | None = None, game: str | None = None) -> str:
        """Starts a run with the player in it, and says its number. `mode` and `game` are checked here (a page that was open before modes existed sends neither: that
        is a Soul Link on Platinum, which is all it could make). A Nuzlocke still gets an invite code, which is never shown or accepted: the code is unique in the database, so every run has one."""
        name = " ".join(name.split())
        if not 1 <= len(name) <= MAX_RUN_NAME:
            raise AccountError(f"Give the run a name of up to {MAX_RUN_NAME} characters.")
        mode, game = mode or DEFAULT_MODE, game or DEFAULT_GAME
        if mode not in MODES:
            raise AccountError("Choose how to play: a Nuzlocke or a Soul Link.")
        if game not in playable_games():
            raise AccountError("That game can't be played here yet.")
        user_id = player.user["_id"]
        if len(self._store.runs_for(user_id)) >= MAX_RUNS:
            raise AccountError(_limit_message(), 409)
        run = {
            "_id": secrets.token_hex(12),
            "name": name,
            "game": game,
            "mode": mode,
            "members": [user_id],
            "invite": new_invite(),
            "created_at": self._time(),
        }
        try:
            for attempt in range(3):
                try:
                    self._store.create_run(run)
                    break
                except AlreadyInRun:
                    # Two runs were given the same invite by chance: try another.
                    if attempt == 2:
                        raise AccountError("The run could not be created. Try again.", 409) from None
                    run["invite"] = new_invite()
            # Two requests at once could both have passed the check above: the one that goes over the limit undoes itself.
            if len(self._store.runs_for(user_id)) > MAX_RUNS:
                self._store.delete_run(run["_id"])
                raise AccountError(_limit_message(), 409)
        finally:
            self._forget_cached()
        return run["_id"]

    def _invited_run(self, player: Player, code: str) -> tuple[str, dict]:
        """The run an invite (a code, or a link) is for. Each try counts against the limit on guessing."""
        self._count_join_attempt(player.user["_id"])
        code = clean_invite(code)
        run = self._store.run_by_invite(code) if len(code) == INVITE_LENGTH else None
        # A run for one player has no partner to invite: its code answers as one that does not exist.
        if not run or max_players(run) < 2:
            raise AccountError("That link or code doesn't work. Check it, or the run may be full.", 404)
        return code, run

    def peek_invite(self, player: Player, code: str) -> dict:
        """What an invite is for, so the player can see before they join: the run's name and who made it."""
        _, run = self._invited_run(player, code)
        user_id = player.user["_id"]
        return {
            "name": run["name"],
            "players": [(self._store.user(member) or {}).get("name", "Player") for member in run["members"] if member != user_id],
            "joined": user_id in run["members"],
            "full": len(run["members"]) >= max_players(run) and user_id not in run["members"],
            "mode": mode_of(run),
            "game": run.get("game", DEFAULT_GAME),
            "limit": len(self._store.runs_for(user_id)) >= MAX_RUNS and user_id not in run["members"],
        }

    def join_run(self, player: Player, code: str) -> str:
        """Joins the run an invite is for, and says its number."""
        user_id = player.user["_id"]
        code, run = self._invited_run(player, code)
        if user_id in run["members"]:
            raise AccountError("You're already in that run.", 409)
        if len(self._store.runs_for(user_id)) >= MAX_RUNS:
            raise AccountError(_limit_message(), 409)
        try:
            joined = self._store.join_run(code, user_id, max_players(run))
            if not joined:
                raise AccountError("That link or code doesn't work. Check it, or the run may be full.", 404)
            # As when creating: a second request at the same moment could have taken the last place under the limit.
            if len(self._store.runs_for(user_id)) > MAX_RUNS:
                self._store.leave_run(user_id, run["_id"], None)
                raise AccountError(_limit_message(), 409)
        finally:
            self._forget_cached()
        return run["_id"]

    def leave_run(self, player: Player) -> None:
        if not player.run:
            raise AccountError("You're not in a run.", 404)
        # A new code stops whoever left from using the old one to return.
        self._store.leave_run(player.user["_id"], player.run["_id"], new_invite())
        # A helper paired for this run can no longer upload for it.
        self._store.delete_devices(player.run["_id"], player.user["_id"])
        self._forget_cached()

    def rename_run(self, player: Player, name: str) -> None:
        """Gives the player's run a new name, for everyone in it."""
        name = " ".join(name.split())
        if not 1 <= len(name) <= MAX_RUN_NAME:
            raise AccountError(f"Give the run a name of up to {MAX_RUN_NAME} characters.")
        if not player.run:
            raise AccountError("You're not in a run.", 404)
        self._store.rename_run(player.run["_id"], name)
        self._forget_cached()

    def delete_run(self, player: Player) -> None:
        """Deletes the player's whole run for everyone in it."""
        if not player.run:
            raise AccountError("You're not in a run.", 404)
        self._store.delete_run(player.run["_id"])
        self._store.delete_devices(player.run["_id"])
        self._forget_cached()

    # Their own data ------------------------------------------------------

    def delete_account(self, player: Player) -> None:
        """Removes the player and everything kept about them: their account, sessions, helpers and game saves, what their game reported in each run, the links that name their
        Pokémon, and their part of what a run keeps beside it. A run with a partner carries on without them (with a new invite, so the old one cannot bring them back
        unasked); a run they were alone in is deleted. Nothing of the partner's own is touched."""
        user_id = player.user["_id"]
        for run in self._store.runs_for(user_id):
            owner = f"{run['_id']}/{user_id}"
            self._store.delete_saves_of(owner)
            self._store.delete_links_of(run["_id"], owner)
            self._store.forget_extras_of(run["_id"], user_id)
            # Deletes the run when they were its only player.
            self._store.leave_run(user_id, run["_id"], new_invite())
        self._store.delete_user_records(user_id)
        self._forget_cached()

    def export_account(self, player: Player) -> dict:
        """What is kept about the player, for them: nothing of anyone else's (a partner's own data is not here, and a link is shown from the player's own side only)."""
        user = player.user
        user_id = user["_id"]
        runs = []
        for run in self._store.runs_for(user_id):
            owner = f"{run['_id']}/{user_id}"
            snapshot = self._store.latest(owner)
            mine = [{"id": link["_id"], "linked": link.get("created_at"), "yourPokemon": ref.split("|", 1)[1]}
                    for link in self._store.links(run["_id"]) for ref in link["refs"] if ref.startswith(f"{owner}|")]
            runs.append({"id": run["_id"], "name": run["name"], "game": run.get("game"), "mode": mode_of(run), "created": run.get("created_at"), "players": len(run["members"]),
                         "yourGameAsLastReported": {key: value for key, value in (snapshot or {}).items() if key not in ("_id", "owner")},
                         "yourLinks": mine})
        saves = []
        for one in self._store.game_saves_for(user_id):
            kept = self._store.game_save(user_id, one["rom"]) or {}
            saves.append({**{key: value for key, value in one.items() if key not in ("_id", "user_id", "data")},
                          "gzippedSaveBase64": base64.b64encode(bytes(kept.get("data", b""))).decode("ascii")})
        return {
            "about": "What the Nuzlocke Tracker keeps about you. Your game files are not here: they were never sent to the site.",
            "exported": self._time(),
            "account": {"id": user_id, "name": user.get("name"), "avatar": user.get("avatar")},
            "runs": runs,
            "gameSaves": saves,
            "helpers": [{"name": one.get("name"), "paired": one.get("created_at")} for one in self._store.devices_for(user_id)],
        }

    # Helpers ------------------------------------------------------------

    def start_pairing(self, player: Player) -> dict:
        """A code for pairing a helper with the run the player is looking at. It works once, for ten minutes, and a new one replaces the old."""
        if not player.run:
            raise AccountError("Create or join a run first.", 409)
        code = "".join(secrets.choice(INVITE_ALPHABET) for _ in range(PAIRING_LENGTH))
        self._store.create_pairing(_digest(code), player.user["_id"], player.run["_id"], self._time() + timedelta(seconds=PAIRING_SECONDS))
        return {"code": code, "expires_in": PAIRING_SECONDS}

    def pair(self, code: str, name: str, source: str) -> dict:
        """Trades a pairing code for the helper's token (shown once). `source` is where the request came from, for the limit on guessing."""
        self._count_pair_attempt(source)
        code = re.sub(r"[\s-]", "", code).upper()
        pairing = self._store.take_pairing(_digest(code), self._time()) if len(code) == PAIRING_LENGTH else None
        if not pairing:
            raise AccountError("That code doesn't work. It may have run out: get a new one on the site.", 404)
        run, user = self._store.run_by_id(pairing["run_id"]), self._store.user(pairing["user_id"])
        if not run or not user or user["_id"] not in run["members"]:
            raise AccountError("That run is gone. Get a new code on the site.", 404)
        if len(self._store.devices_for(user["_id"])) >= MAX_DEVICES:
            raise AccountError(f"{MAX_DEVICES} helpers are paired already. Remove one in Settings, then get a new code.", 409)
        token = secrets.token_urlsafe(32)
        self._store.create_device({
            "_id": _digest(token), "device_id": secrets.token_hex(6), "user_id": user["_id"], "run_id": run["_id"],
            "name": " ".join(name.split())[:MAX_DEVICE_NAME] or "Helper", "created_at": self._time(),
        })
        return {"token": token, "player": user["name"], "run": run["name"]}

    def device_player(self, token: str) -> Player | None:
        """The player a helper's token belongs to, looking at the run it was paired with. None if the token is not one, was removed, or the
        player has left that run (so leaving a run ends the helper's access to it at once)."""
        key = _digest(token)
        now = self._clock()
        with self._lock:
            cached = self._device_cache.get(key)
            generation = self._generation
        if cached and now - cached[0] < CACHE_SECONDS:
            return cached[1]
        device = self._store.device(key)
        run = self._store.run_by_id(device["run_id"]) if device else None
        user = self._store.user(device["user_id"]) if device else None
        if not run or not user or user["_id"] not in run["members"]:
            return None
        player = Player(user, run, (run,))
        with self._lock:
            if generation == self._generation:
                self._device_cache[key] = (now, player)
        return player

    def devices(self, player: Player) -> list[dict]:
        """The helpers paired with the player, for the list in Settings."""
        listed = []
        for device in self._store.devices_for(player.user["_id"]):
            run = self._store.run_by_id(device["run_id"])
            listed.append({"id": device["device_id"], "name": device["name"], "run": run["name"] if run else None,
                           "created": device["created_at"].isoformat()})
        return listed

    def revoke_device(self, player: Player, device_id: str) -> None:
        self._store.delete_device(player.user["_id"], device_id)
        self._forget_cached()

    def _count_pair_attempt(self, source: str) -> None:
        """Slow down anyone guessing pairing codes, by where they come from and overall."""
        now = self._clock()
        with self._lock:
            recent = {where: [t for t in times if now - t < PAIR_WINDOW_SECONDS] for where, times in self._pair_attempts.items()}
            recent = {where: times for where, times in recent.items() if times}
            if len(recent.get(source, [])) >= PAIR_ATTEMPTS or sum(len(times) for times in recent.values()) >= PAIR_ATTEMPTS_ALL:
                self._pair_attempts = recent
                raise AccountError("Too many attempts. Wait a minute.", 429)
            self._pair_attempts = {**recent, source: [*recent.get(source, []), now]}

    def _count_join_attempt(self, user_id: str) -> None:
        """Slow down anyone guessing invite codes."""
        now = self._clock()
        with self._lock:
            recent = [t for t in self._join_attempts.get(user_id, [])
                      if now - t < JOIN_WINDOW_SECONDS]
            if len(recent) >= JOIN_ATTEMPTS:
                raise AccountError("Too many attempts. Wait a few minutes.", 429)
            self._join_attempts[user_id] = [*recent, now]

    def describe(self, player: Player) -> dict:
        """What the player's own page may know. No Discord IDs of other players."""
        run = None
        if player.run:
            players = []
            for member in player.run["members"]:
                user = self._store.user(member) or {"_id": member, "name": "Player"}
                players.append({**_public(user), "you": member == player.user["_id"]})
            full = len(players) >= max_players(player.run)
            run = {
                "id": player.run["_id"],
                "name": player.run["name"],
                "mode": mode_of(player.run),
                "game": player.run.get("game", DEFAULT_GAME),
                "players": players,
                "invite": None if full else player.run["invite"],
            }
        return {"user": _public(player.user), "run": run, "player": player.tracking_key,
                "runs": [{"id": one["_id"], "name": one["name"]} for one in player.runs], "max_runs": MAX_RUNS}


def _public(user: dict) -> dict:
    avatar_url = None
    if user.get("avatar"):
        discord_id = user["_id"].partition(":")[2]
        avatar_url = f"https://cdn.discordapp.com/avatars/{discord_id}/{user['avatar']}.png?size=64"
    return {"name": user["name"], "avatar_url": avatar_url}
