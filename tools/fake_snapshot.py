#!/usr/bin/env python3
"""Make fake game data, for tests and for previewing the dashboard.

    .venv/Scripts/python tools/fake_snapshot.py --watch
    .venv/Scripts/python -m tracker --memory     (in a second terminal)

Then choose the runtime/demo folder on the dashboard.
"""

from __future__ import annotations

import json
import struct
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tracker import pk4, platinum  # noqa: E402


def encode_string(text: str, size: int) -> bytes:
    values = {character: value for value, character in pk4.CHARACTERS.items() if value >= 0x121}
    encoded = [values[c] for c in text][: size // 2 - 1] + [pk4.TERMINATOR]
    return struct.pack(f"<{len(encoded)}H", *encoded).ljust(size, b"\0")


def make_pokemon(
    species: int, *, pid: int, nickname: str, party: tuple[int, int, int] | None = None,
    experience: int = 135, met_location: int = 16, trainer: tuple[int, int] = (12345, 54321),
    ivs: tuple[int, ...] = (31, 20, 15, 10, 5, 0), evs: tuple[int, ...] = (4, 12, 0, 8, 0, 0),
    gender: int = 0, is_egg: bool = False, held_item: int = 0, moves: tuple[int, ...] = (33,), ability: int = 65,
    friendship: int = 70, trainer_name: str = "Dawn", met_level: int = 5, status: int = 0,
) -> bytes:
    """Build an encrypted Pokémon. `party` is (level, hp, max_hp)."""
    data = bytearray(pk4.BOX_SIZE)
    struct.pack_into("<HHHHI", data, 0x08, species, held_item, *trainer, experience)
    data[0x14] = friendship
    data[0x15] = ability
    data[0x18:0x1E] = bytes(evs)
    data[0x40] = gender << 1
    for index, move in enumerate(moves):
        struct.pack_into("<H", data, 0x28 + 2 * index, move)
    iv_word = sum(value << (5 * index) for index, value in enumerate(ivs))
    struct.pack_into("<I", data, 0x38, iv_word | (is_egg << 30) | (1 << 31))
    struct.pack_into("<H", data, 0x46, met_location)
    data[0x48:0x5E] = encode_string(nickname, 22)
    data[0x68:0x78] = encode_string(trainer_name, 16)
    data[0x84] = met_level

    blocks = [bytes(data[8 + i * 32 : 40 + i * 32]) for i in range(4)]
    stored = [b""] * 4
    for logical, position in enumerate(pk4.block_order(pid)):
        stored[position] = blocks[logical]
    joined = b"".join(stored)
    check = pk4.checksum(joined)
    result = struct.pack("<IHH", pid, 0, check) + pk4.crypt(joined, check)

    if party:
        level, hp, max_hp = party
        stats = bytearray(pk4.PARTY_SIZE - pk4.BOX_SIZE)
        struct.pack_into("<IBBHH", stats, 0, status, level, 0, hp, max_hp)
        result += pk4.crypt(bytes(stats), pid)
    return result


def make_snapshot(party: list[bytes], boxes: dict[tuple[int, int], bytes],
                  trainer_name: str = "Dawn", trainer_ids: tuple[int, int] = (12345, 54321),
                  defeated: tuple[int, ...] | None = None, gender: int = 0, bag: dict[int, int] | None = None,
                  set_flags: tuple[int, ...] = (), story: dict[int, int] | None = None) -> str:
    """`boxes` maps (box number, slot number), both starting at 1, to data. `bag` is item number to how many (put in the first pocket, which is as good as any to the decoder)."""
    pc = bytearray(platinum.PC_BYTES)
    for (box, slot), raw in boxes.items():
        start = ((box - 1) * platinum.BOX_SLOTS + slot - 1) * pk4.BOX_SIZE
        pc[start : start + pk4.BOX_SIZE] = raw
    # The game's trainer info: the name, the two ids, the money, then the gender (0 a boy, 1 a girl).
    trainer = encode_string(trainer_name, 16) + struct.pack("<HHIB", *trainer_ids, 0, gender)
    flags = bytearray(platinum.FLAG_BYTES)
    for number in defeated or ():
        flag = platinum.TRAINER_FLAG_BASE + number
        flags[flag // 8] |= 1 << flag % 8
    for flag in set_flags:
        flags[flag // 8] |= 1 << flag % 8
    story_bytes = bytearray(platinum.VAR_BYTES)
    for number, value in (story or {}).items():
        struct.pack_into("<H", story_bytes, 2 * (number - platinum.FIRST_VAR), value)
    bag_bytes = bytearray(platinum.BAG_BYTES)
    for slot, (item, count) in enumerate((bag or {}).items()):
        struct.pack_into("<HH", bag_bytes, 4 * slot, item, count)
    return json.dumps({
        "format": platinum.SNAPSHOT_FORMAT,
        "sequence": 1,
        "game_code": platinum.SUPPORTED_GAME_CODE,
        "state": "ok",
        "trainer": trainer.ljust(platinum.TRAINER_BYTES, b"\0").hex(),
        "party_header": struct.pack("<II", 6, len(party)).hex(),
        "party": b"".join(party).ljust(platinum.PARTY_BYTES, b"\0").hex(),
        "pc": pc.hex(),
        **({"trainer_flags": flags.hex()} if defeated is not None else {}),
        **({"vars": story_bytes.hex()} if story is not None else {}),
        **({"bag": bag_bytes.hex()} if bag is not None else {}),
    })


def main() -> None:
    party = [
        make_pokemon(387, pid=0x1A2B3C4D, nickname="Sprout", party=(14, 38, 41), moves=(33, 71)),
        make_pokemon(396, pid=0x55AA1234, nickname="Pip", party=(12, 0, 33), met_location=17),
        make_pokemon(403, pid=0x0BADF00D, nickname="Volt", party=(11, 9, 31), met_location=18),
    ]
    boxes = {
        (1, 1): make_pokemon(63, pid=0xCAFE0001, nickname="Spoons", experience=2000, met_location=18),
        (1, 7): make_pokemon(41, pid=0xCAFE0002, nickname="Echo", experience=800, met_location=46),
        (3, 30): make_pokemon(129, pid=0xCAFE0003, nickname="Splash", experience=1500, met_location=3),
    }
    output = ROOT / "runtime" / "demo" / "snapshot.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    contents = make_snapshot(party, boxes)
    output.write_text(contents, encoding="utf-8")
    print(f"Wrote {output}")
    if "--watch" in sys.argv:
        print("Rewriting it every 3 seconds. Press Ctrl+C to stop.")
        try:
            while True:
                time.sleep(3)
                output.write_text(contents, encoding="utf-8")
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
