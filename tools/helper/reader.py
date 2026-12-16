"""Reads the game from the emulator's memory and says it the way the Lua script does.

`Reader.snapshot()` makes the same JSON `lua/soullink_reader.lua` writes to snapshot.json (same keys, same states), and `Reader.position()` the same line the
script writes to position.json, so the server's decoder and the rest of the app do not change. What differs is only that this runs outside the emulator:
it reads while the game runs, so a read can land halfway through the game changing something. Every read is therefore taken twice and used only if both
agree, and the save's address is checked at the start and the end.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .memory import Memory

DATA = Path(__file__).resolve().parent.parent / "data"
SNAPSHOT_FORMAT = 1
# As in the Lua script: the PC is most of the bytes and changes rarely, so it is read in full when the party changes or every few snapshots.
PC_EVERY_SNAPSHOTS = 3
# Two reads that disagree are tried again this many times before the reading is skipped (the next one comes a second later).
TEAR_TRIES = 4
TEAR_PAUSE_SECONDS = 0.004
# Looking for the emulator's memory costs a scan of its whole process, so a failed search is not repeated sooner than this.
RESCAN_AFTER_SECONDS = (2.0, 5.0, 10.0)
# When more than one place holds a game with a save (the emulator can keep old copies, as savestates or for rewinding), the live one is the one that changes:
# every place is read whole twice this far apart. Done once, not every second.
LIVE_PROBE_SECONDS = 0.25
PAGE_BYTES = 4096


@dataclass(frozen=True)
class Game:
    code: str
    name: str
    ram_start: int
    ram_bytes: int
    code_address: int
    base_pointer: int
    save_from_pointer: int
    fields: dict[str, tuple[int, int]]  # name: (offset from the start of the save data, length)
    position: dict[str, int] | None

    @classmethod
    def from_json(cls, data: dict) -> "Game":
        number = lambda text: int(text, 16)
        return cls(
            code=data["game_code"], name=data["name"], ram_start=number(data["ram_start"]), ram_bytes=number(data["ram_bytes"]),
            code_address=number(data["game_code_address"]), base_pointer=number(data["base_pointer"]),
            save_from_pointer=number(data["save_from_pointer"]),
            fields={name: (number(pair[0]), number(pair[1])) for name, pair in data["fields"].items()},
            position={name: number(value) for name, value in data["position"].items()} if data.get("position") else None,
        )

    @property
    def code_offset(self) -> int:
        return self.code_address - self.ram_start


def load_games(folder: Path = DATA) -> dict[str, Game]:
    """Every game the helper knows, by game code, from the tables in tools/data (reader_<game>.json)."""
    games = {}
    for path in sorted(folder.glob("reader_*.json")):
        game = Game.from_json(json.loads(path.read_text(encoding="utf-8")))
        games[game.code] = game
    return games


@dataclass
class Reading:
    """What one try at reading the game gave. `text` is the snapshot to send (None when there is nothing to send); `state` says why not."""

    state: str  # "ok", "wrong_game", "no_save", "no_emulator", "torn"
    text: str | None = None
    game_code: str | None = None


def printable_code(raw: bytes) -> str:
    """The four letters of a game code, with anything that is not a letter or digit as a question mark (the script does the same, so the JSON stays valid)."""
    return "".join(chr(b) if chr(b).isascii() and chr(b).isalnum() else "?" for b in raw)


class Reader:
    def __init__(self, memory: Memory, games: dict[str, Game] | None = None, clock: Callable[[], float] = time.monotonic,
                 sleep: Callable[[float], None] = time.sleep) -> None:
        self.memory = memory
        self.games = games if games is not None else load_games()
        self._clock = clock
        self._sleep = sleep
        self.candidates: list[tuple[int, Game]] = []  # where the emulated memory may start in the emulator, and for which game
        self.ram: int | None = None
        self.game: Game | None = None
        self._scans = 0
        self._next_scan = 0.0
        self._probed: tuple[int, ...] | None = None  # the places the live one was last picked from
        self._live: tuple[int, Game] | None = None
        self._pc_copy: str | None = None
        self._pc_pointer = self._pc_party = None
        self._pc_age = 0
        self._sequence = 0

    # Finding the game's memory -----------------------------------------------

    def attach(self, force: bool = False) -> bool:
        """Looks for the emulated memory in the emulator (a scan of its whole process: slow, so not repeated at once when nothing is found). True if found."""
        now = self._clock()
        if not force and now < self._next_scan:
            return self.ram is not None
        candidates = []
        for game in self.games.values():
            for address in self.memory.find(game.code.encode()):
                ram = address - game.code_offset
                # The emulated memory is one 4 MB block, so every byte of it must be readable. Other copies of the game code (the game file itself, a string in
                # the emulator's own memory) are not, and checking only the two ends is not enough: as the emulator's memory grows, unrelated memory passes.
                if ram > 0 and self.memory.read(ram, game.ram_bytes) is not None:
                    candidates.append((ram, game))
        self.candidates = candidates
        self.ram, self.game = (candidates[0] if candidates else (None, None))
        self._scans = 0 if candidates else self._scans + 1
        self._next_scan = now + RESCAN_AFTER_SECONDS[min(self._scans, len(RESCAN_AFTER_SECONDS) - 1)]
        return self.ram is not None

    def lost(self) -> None:
        """The emulator closed (or its memory moved): forget where it was, so the next try searches again."""
        self.candidates, self.ram, self.game = [], None, None
        self._probed = self._live = None
        self._pc_copy = None
        self._next_scan = 0.0

    # Reading ----------------------------------------------------------------------

    def ds(self, game: Game, ram: int, address: int, length: int) -> bytes | None:
        """Bytes at a DS address (0x02xxxxxx), or None if they are not in the game's memory or could not be read."""
        offset = address - game.ram_start
        if not 0 <= offset <= game.ram_bytes - length:
            return None
        return self.memory.read(ram + offset, length)

    def dword(self, game: Game, ram: int, address: int) -> int | None:
        raw = self.ds(game, ram, address, 4)
        return int.from_bytes(raw, "little") if raw is not None else None

    def stable(self, read: Callable[[], object]):
        """What `read` gives when two reads in a row agree, trying again a few times if the game changed things between them; None if it never settled."""
        for attempt in range(TEAR_TRIES):
            first = read()
            if first is not None and first == read():
                return first
            if attempt + 1 < TEAR_TRIES:
                self._sleep(TEAR_PAUSE_SECONDS)
        return None

    def _pointer_ok(self, game: Game, value: int | None) -> bool:
        return value is not None and game.ram_start <= value < game.ram_start + game.ram_bytes

    def _save_address(self, game: Game, ram: int) -> int | None:
        """Where the save data starts in memory, or None while no save is loaded (a title screen, a reset)."""
        pointer = self.dword(game, ram, game.base_pointer)
        pc_offset, pc_bytes = game.fields["pc"]
        if pointer is None or not (game.ram_start <= pointer < game.ram_start + game.ram_bytes - (game.save_from_pointer + pc_offset + pc_bytes)):
            return None
        save = pointer + game.save_from_pointer
        header = self.ds(game, ram, save + game.fields["party_header"][0], 4)
        return save if header is not None and int.from_bytes(header, "little") == 6 else None

    def _pick_live(self, places: list[tuple[int, Game]]) -> tuple[int, Game]:
        """Of several places that hold a game with a save, the live one: the one whose memory changes while the game runs (an old copy never does). If nothing
        changes (the emulator is paused) the first is used."""
        first = [self.memory.read(ram, game.ram_bytes) for ram, game in places]
        self._sleep(LIVE_PROBE_SECONDS)
        changed = []
        for (ram, game), before in zip(places, first):
            after = self.memory.read(ram, game.ram_bytes)
            if before is None or after is None:
                changed.append(-1)
            else:
                changed.append(sum(before[start:start + PAGE_BYTES] != after[start:start + PAGE_BYTES] for start in range(0, len(before), PAGE_BYTES)))
        return places[changed.index(max(changed))]

    def _choose(self) -> tuple[int, Game] | None:
        """Of the places the game's memory may be, the one with a save loaded (the live one, if old copies have saves too); else the first (a title screen has none)."""
        with_save = [(ram, game) for ram, game in self.candidates if self._save_address(game, ram) is not None]
        if not with_save:
            return (self.ram, self.game) if self.ram is not None and self.game is not None else None
        if len(with_save) == 1:
            chosen = with_save[0]
        else:
            key = tuple(ram for ram, _ in with_save)
            if key != self._probed:
                self._probed, self._live = key, self._pick_live(with_save)
            chosen = self._live
        self.ram, self.game = chosen
        return chosen

    def snapshot(self) -> Reading:
        """One reading of the game, as the Lua script would write it. Never raises for a closed emulator or a game in between states: it says which."""
        if self.ram is None or self.game is None:
            return Reading("no_emulator")
        chosen = self._choose()
        if chosen is None:
            return Reading("no_emulator")
        ram, game = chosen
        raw_code = self.memory.read(ram + game.code_offset, 4)
        if raw_code is None:
            self.lost()
            return Reading("no_emulator")
        code = printable_code(raw_code)
        self._sequence += 1
        header = {"format": SNAPSHOT_FORMAT, "sequence": self._sequence, "game_code": code}
        if code != game.code:
            return Reading("wrong_game", json.dumps({**header, "state": "wrong_game"}, separators=(",", ":")), code)

        pointer = self.dword(game, ram, game.base_pointer)
        save = self._save_address(game, ram)
        if save is None:
            return Reading("no_save", json.dumps({**header, "state": "no_save"}, separators=(",", ":")), code)

        small = ("trainer", "party_header", "flags", "party", "rival", "location", "bag", "vars")

        def read_small():
            parts = {}
            for name in small:
                if name not in game.fields:
                    continue
                offset, length = game.fields[name]
                data = self.ds(game, ram, save + offset, length)
                if data is None:
                    return None
                parts[name] = data
            # The save must not have moved while it was read (a different save loaded).
            return parts if self.dword(game, ram, game.base_pointer) == pointer else None

        parts = self.stable(read_small)
        if parts is None:
            return Reading("torn", None, code)
        party = parts["party"]
        pc = self._pc(game, ram, save, pointer, party)
        if pc is None:
            return Reading("torn", None, code)
        body = {**header, "state": "ok", "trainer": parts["trainer"].hex(), "party_header": parts["party_header"].hex(), "trainer_flags": parts["flags"].hex(), "party": party.hex()}
        if "rival" in parts:
            body["rival"] = parts["rival"].hex()
        if "location" in parts:
            body["location"] = parts["location"].hex()
        if "bag" in parts:
            body["bag"] = parts["bag"].hex()
        if "vars" in parts:
            body["vars"] = parts["vars"].hex()
        body["pc"] = pc
        return Reading("ok", json.dumps(body, separators=(",", ":")), code)

    def _pc(self, game: Game, ram: int, save: int, pointer: int | None, party: bytes) -> str | None:
        """The PC as hex: the last full copy while nothing in the party has changed and it is recent, else a fresh read."""
        if self._pc_copy is not None and self._pc_pointer == pointer and self._pc_party == party and self._pc_age < PC_EVERY_SNAPSHOTS:
            self._pc_age += 1
            return self._pc_copy
        offset, length = game.fields["pc"]
        data = self.stable(lambda: self.ds(game, ram, save + offset, length))
        if data is None or self.dword(game, ram, game.base_pointer) != pointer:
            self._pc_copy = None
            return None
        self._pc_copy, self._pc_pointer, self._pc_party, self._pc_age = data.hex(), pointer, party, 1
        return self._pc_copy

    def position(self) -> str | None:
        """Where the player is right now, as the script writes it ({"map":..,"x":..,"z":..,"facing":..}), or None while it cannot be read (a title screen, a battle
        being set up). A handful of reads following the game's own pointers from the save to the player's map object."""
        chosen = self._choose() if self.ram is not None else None
        if chosen is None:
            return None
        ram, game = chosen
        spec = game.position
        if not spec:
            return None

        def read_once():
            save_pointer = self.dword(game, ram, game.base_pointer)
            if not self._pointer_ok(game, save_pointer):
                return None
            field_system = self.dword(game, ram, save_pointer + spec["field_system"])
            if not self._pointer_ok(game, field_system):
                return None
            avatar = self.dword(game, ram, field_system + spec["avatar"])
            if not self._pointer_ok(game, avatar):
                return None
            map_object = self.dword(game, ram, avatar + spec["map_object"])
            location = self.dword(game, ram, field_system + spec["location"])
            if not self._pointer_ok(game, map_object) or not self._pointer_ok(game, location):
                return None
            numbers = (self.dword(game, ram, location), self.dword(game, ram, map_object + spec["x"]),
                       self.dword(game, ram, map_object + spec["z"]), self.dword(game, ram, map_object + spec["facing"]))
            return None if None in numbers else numbers

        numbers = self.stable(read_once)
        if numbers is None:
            return None
        return '{"map":%d,"x":%d,"z":%d,"facing":%d}' % numbers
