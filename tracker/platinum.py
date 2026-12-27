"""Reads the snapshot written by lua/soullink_reader.lua."""

from __future__ import annotations

import json
import struct
from dataclasses import dataclass, field
from pathlib import Path

from . import pk4

SNAPSHOT_FORMAT = 1
SUPPORTED_GAME_CODE = "CPUE"  # Pokémon Platinum, US English
# Other releases laid out the same (Europe, and the German, French, Italian and Spanish ones; tools/data/reader_platinum.json `regions`), which only the browser's reader
# follows (it finds the save by its structure). Not run on any of them yet: no file of one was available. Japanese (CPUJ) and Korean (CPUK) text is not in the western table.
OTHER_RELEASES = ("CPUP", "CPUD", "CPUF", "CPUI", "CPUS")

PARTY_SLOTS = 6
BOX_COUNT = 18
BOX_SLOTS = 30

TRAINER_BYTES = 0x20
PARTY_HEADER_BYTES = 8
RIVAL_BYTES = 16  # eight characters of two bytes
ITEM_FLAGS = range(730, 1360)  # the flags the game sets when an item is picked up off the ground: hidden items (730-1013 in Platinum), then items in sight (1014-1339)
LOCATION_BYTES = 20  # the game's Location: map number, warp, x, z, facing (five 4-byte numbers)
MAP_COUNT = 1024  # a larger map number means the bytes are not a location
PARTY_BYTES = PARTY_SLOTS * pk4.PARTY_SIZE
PC_BYTES = BOX_COUNT * BOX_SLOTS * pk4.BOX_SIZE

# More bad PC slots than this means we are reading the wrong memory, not a few
# damaged Pokémon.
MAX_UNREADABLE = 5

# Event flags: a trainer's "defeated" flag is flag TRAINER_FLAG_BASE + their number in the
# game's trainer list. Found by comparing saves before and after fights.
TRAINER_FLAG_BASE = 1360
TRAINER_COUNT = 928
FLAG_BYTES = 286  # flags 0 to 2287, one bit each

# The story numbers ("vars"), two bytes each, stored just before the flags. The first is number 0x4000 in the game's scripts.
VAR_BYTES = 0x240
FIRST_VAR = 0x4000
# Items people hand over, which the map takes off once the game has recorded them: {key: ("area:item" as in the map pack's rows), flag or var}. A bag cannot say
# which of the eight Potion gifts was taken; the game can.
_GIFTS = json.loads((Path(__file__).resolve().parent / "data" / "gift_flags_platinum.json").read_text(encoding="utf-8"))["gifts"]
GIFT_FLAGS = {one["key"]: one["flag"] for one in _GIFTS if "flag" in one}
GIFT_VARS = {one["key"]: (one["var"], one["atLeast"]) for one in _GIFTS if "var" in one}

# The bag, the eight pockets one after another in the save (PKHeX's SAV4Pt, checked against dumps of a real run): each slot is an item number and a count (two bytes
# each), packed from the start of its pocket, an empty slot all zeros. Offsets are from the start of the bag (save + 0x630), then how many slots the pocket has: items,
# key items, TMs and HMs, mail, medicine, berries, balls, battle items.
BAG_BYTES = 0x770
BAG_POCKETS = ((0x000, 165), (0x294, 50), (0x35C, 100), (0x4EC, 12), (0x51C, 40), (0x5BC, 64), (0x6BC, 15), (0x6F8, 30))
MAX_ITEM_NUMBER = 700  # Platinum has 467 items; a number far past that means these bytes are not a bag
MAX_ITEM_COUNT = 999


class SnapshotError(ValueError):
    """The snapshot cannot be used. The message is shown to the player."""


class SaveNotLoaded(SnapshotError):
    """The game is running but no save is in memory yet."""


@dataclass(frozen=True)
class Trainer:
    name: str
    trainer_id: int
    secret_id: int


@dataclass(frozen=True)
class Slot:
    area: str  # "party" or "box"
    box: int | None  # 1-18 for boxes
    slot: int  # 1-based
    pokemon: pk4.Pokemon


@dataclass
class GameState:
    trainer: Trainer
    slots: list[Slot] = field(default_factory=list)
    unreadable: list[str] = field(default_factory=list)
    # Details of each unreadable slot, for diagnosing decoder problems.
    failures: list[dict] = field(default_factory=list)
    # Numbers of the trainers beaten, or None if this snapshot has no flags (an older reader).
    defeated: list[int] | None = None
    # What the player named their rival, or None if this snapshot doesn't have it (an older reader).
    rival: str | None = None
    # Whether the player is a boy (0, Lucas) or a girl (1, Dawn): the byte after their money in the game's trainer info (pokeplatinum TrainerInfo), or None.
    gender: int | None = None
    # Where the player is, {map, x, z, facing}, or None if the snapshot has none (an older reader) or it makes no sense.
    location: dict | None = None
    # The numbers of the item flags that are set (items picked up off the ground), or None without the game's flags.
    item_flags: list[int] | None = None
    # The handed-over items the game has recorded as given (keys of GIFT_FLAGS and GIFT_VARS), or None without the game's flags.
    gifts: list[str] | None = None
    # What is in the bag, item number to how many (every pocket together), or None if the snapshot has no bag (an older reader) or the bytes are not one.
    bag: dict[int, int] | None = None


def decode_bag(raw: bytes) -> dict[int, int] | None:
    """What the bag holds, item number to how many in all, or None if the bytes cannot be a bag (a slot with a count and no item, an item that does not exist, too many of one):
    reading the wrong memory, or a read that landed in the middle of a change."""
    bag: dict[int, int] = {}
    for offset, slots in BAG_POCKETS:
        for index in range(slots):
            item, count = struct.unpack_from("<HH", raw, offset + 4 * index)
            if item == 0 and count == 0:
                continue
            if not 1 <= item <= MAX_ITEM_NUMBER or not 1 <= count <= MAX_ITEM_COUNT:
                return None
            bag[item] = bag.get(item, 0) + count
    return bag


def decode_location(raw: bytes) -> dict | None:
    """The game's saved Location (pokeplatinum `Location`). `map` is the map's number in the game's list of maps and is
    current; x and z are tiles (across the whole overworld when outdoors, inside the room when not) and are only written
    when the game leaves the field, so they are where the player last stood for a battle or a menu."""
    map_number, _warp, x, z, facing = struct.unpack("<5i", raw)
    if not 0 <= map_number < MAP_COUNT or not 0 <= x < 4096 or not 0 <= z < 4096:
        return None
    return {"map": map_number, "x": x, "z": z, "facing": facing}


def defeated_trainers(flags: bytes) -> list[int]:
    """The numbers of the trainers whose defeated flag is set."""
    return [number for number in range(TRAINER_COUNT)
            if flags[(TRAINER_FLAG_BASE + number) // 8] >> ((TRAINER_FLAG_BASE + number) % 8) & 1]


def given_gifts(flags: bytes, story: bytes | None) -> list[str]:
    """The hand-overs the game has recorded. Without the story numbers (an older reader) the few that only they record are not said."""
    given = [key for key, flag in GIFT_FLAGS.items() if flags[flag // 8] >> (flag % 8) & 1]
    if story is not None:
        given += [key for key, (var, least) in GIFT_VARS.items() if struct.unpack_from("<H", story, 2 * (var - FIRST_VAR))[0] >= least]
    return sorted(given)


def _field(snapshot: dict, name: str, size: int) -> bytes:
    try:
        value = bytes.fromhex(snapshot[name])
    except (KeyError, TypeError, ValueError) as error:
        raise SnapshotError(f"Snapshot field '{name}' is missing or invalid.") from error
    if len(value) != size:
        raise SnapshotError(f"Snapshot field '{name}' has the wrong size.")
    return value


def parse_snapshot(text: str) -> GameState:
    try:
        snapshot = json.loads(text)
    except json.JSONDecodeError as error:
        raise SnapshotError("Snapshot file is incomplete.") from error
    if not isinstance(snapshot, dict) or snapshot.get("format") != SNAPSHOT_FORMAT:
        raise SnapshotError("The Lua script and tracker versions do not match.")

    game_code = snapshot.get("game_code")
    if game_code != SUPPORTED_GAME_CODE and game_code not in OTHER_RELEASES:
        raise SnapshotError(
            f"Unsupported game '{game_code}'. Only Pokémon Platinum "
            f"({SUPPORTED_GAME_CODE}, and the European releases {', '.join(OTHER_RELEASES)}) is supported."
        )
    if snapshot.get("state") == "no_save":
        raise SaveNotLoaded("Waiting for you to load your save.")

    trainer_raw = _field(snapshot, "trainer", TRAINER_BYTES)
    header = _field(snapshot, "party_header", PARTY_HEADER_BYTES)
    capacity, count = struct.unpack("<II", header)
    if capacity != PARTY_SLOTS or count > PARTY_SLOTS:
        raise SaveNotLoaded(
            "Party data not found. Load your save; if you already have, the "
            "memory addresses do not match this ROM."
        )
    trainer = Trainer(
        name=pk4.decode_string(trainer_raw[:16]),
        trainer_id=struct.unpack_from("<H", trainer_raw, 0x10)[0],
        secret_id=struct.unpack_from("<H", trainer_raw, 0x12)[0],
    )

    state = GameState(trainer=trainer)
    state.gender = trainer_raw[0x18] if trainer_raw[0x18] in (0, 1) else None
    if "trainer_flags" in snapshot:
        flags = _field(snapshot, "trainer_flags", FLAG_BYTES)
        state.defeated = defeated_trainers(flags)
        state.item_flags = [n for n in ITEM_FLAGS if flags[n // 8] >> (n % 8) & 1]
        try:
            story = _field(snapshot, "vars", VAR_BYTES) if "vars" in snapshot else None
        except SnapshotError:
            story = None  # story numbers that cannot be read must not spoil the rest of the snapshot
        state.gifts = given_gifts(flags, story)
    if "bag" in snapshot:
        try:
            state.bag = decode_bag(_field(snapshot, "bag", BAG_BYTES))
        except SnapshotError:
            state.bag = None  # a bag that cannot be read must not spoil the rest of the snapshot
    if "rival" in snapshot:
        state.rival = pk4.decode_string(_field(snapshot, "rival", RIVAL_BYTES)) or None
    if "location" in snapshot:
        state.location = decode_location(_field(snapshot, "location", LOCATION_BYTES))
    party = _field(snapshot, "party", PARTY_BYTES)
    for index in range(count):
        raw = party[index * pk4.PARTY_SIZE : (index + 1) * pk4.PARTY_SIZE]
        _read_slot(state, raw, "party", None, index + 1)

    pc = _field(snapshot, "pc", PC_BYTES)
    for box in range(BOX_COUNT):
        for index in range(BOX_SLOTS):
            start = (box * BOX_SLOTS + index) * pk4.BOX_SIZE
            _read_slot(state, pc[start : start + pk4.BOX_SIZE], "box", box + 1, index + 1)

    if len(state.unreadable) > MAX_UNREADABLE:
        raise SnapshotError(
            f"{len(state.unreadable)} slots could not be decoded. The memory "
            "addresses probably do not match this ROM."
        )
    return state


def _read_slot(state: GameState, raw: bytes, area: str, box: int | None, slot: int) -> None:
    try:
        pokemon = pk4.decode(raw)
    except pk4.CorruptPokemon as error:
        where = f"party slot {slot}" if area == "party" else f"box {box} slot {slot}"
        state.unreadable.append(f"{where} ({error})")
        state.failures.append({"where": where, "reason": str(error), "raw": raw.hex()})
        return
    if pokemon is not None:
        state.slots.append(Slot(area, box, slot, pokemon))
