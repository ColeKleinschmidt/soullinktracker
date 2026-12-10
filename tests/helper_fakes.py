"""A made-up emulator for testing the helper: 4 MB of DS memory laid out as Platinum keeps it, readable like another program's memory.

Nothing here touches a real process. `FakeEmulator` has the two methods the helper needs from DeSmuME (`read` and `find`), so the reader, the loop and the
uploads can all be tried without a game, and bad moments (a read landing halfway through the game changing something) can be made to happen on purpose.
"""

from __future__ import annotations

import json
import struct
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parent.parent
RAM_START = 0x02000000
RAM_BYTES = 0x400000


class FakeEmulator:
    def __init__(self, host_base: int = 0x1_4000_0000, game_code: bytes = b"CPUE", with_decoy: bool = True) -> None:
        self.host_base = host_base
        self.ram = bytearray(RAM_BYTES)
        self.ram[0x3FFE0C:0x3FFE10] = game_code
        self.with_decoy = with_decoy
        self.reads = 0
        self.alive = True
        # Called with (address, length) before each read; a test uses it to change memory at a chosen moment.
        self.before_read: Callable[[int, int], None] | None = None

    def put(self, ds_address: int, data: bytes) -> None:
        offset = ds_address - RAM_START
        self.ram[offset:offset + len(data)] = data

    def get(self, ds_address: int, length: int) -> bytes:
        offset = ds_address - RAM_START
        return bytes(self.ram[offset:offset + length])

    def read(self, address: int, length: int) -> bytes | None:
        self.reads += 1
        if self.before_read:
            self.before_read(address, length)
        offset = address - self.host_base
        if not self.alive or not 0 <= offset <= RAM_BYTES - length:
            return None
        return bytes(self.ram[offset:offset + length])

    def find(self, needle: bytes):
        if not self.alive:
            return
        if self.with_decoy:
            # The game file itself holds the code too, near the start of a buffer that is not the 4 MB block: not a place to read the game from.
            yield 0x7000_0000_0000 + 0xC
        index = self.ram.find(needle)
        while index != -1:
            yield self.host_base + index
            index = self.ram.find(needle, index + 1)


def put_save(emulator: FakeEmulator, snapshot_text: str, rival: bytes | None = None, location: bytes | None = None,
             pointer: int = 0x02200000) -> int:
    """Puts what a snapshot says into the emulator where Platinum keeps it; returns where the save starts (DS address). Reads the offsets from the table the
    helper itself uses, so a wrong table would show up in the tests that compare with the Lua script."""
    table = json.loads((ROOT / "tools" / "data" / "reader_platinum.json").read_text(encoding="utf-8"))
    fields = {name: (int(pair[0], 16), int(pair[1], 16)) for name, pair in table["fields"].items()}
    emulator.put(int(table["base_pointer"], 16), struct.pack("<I", pointer))
    save = pointer + int(table["save_from_pointer"], 16)
    snapshot = json.loads(snapshot_text)
    contents = {"trainer": snapshot["trainer"], "party_header": snapshot["party_header"], "party": snapshot["party"], "pc": snapshot["pc"]}
    if "trainer_flags" in snapshot:
        contents["flags"] = snapshot["trainer_flags"]
    if "bag" in snapshot:
        contents["bag"] = snapshot["bag"]
    for name, hexed in contents.items():
        offset, length = fields[name]
        data = bytes.fromhex(hexed)
        assert len(data) == length, (name, len(data), length)
        emulator.put(save + offset, data)
    if rival is not None:
        emulator.put(save + fields["rival"][0], rival.ljust(fields["rival"][1], b"\0"))
    if location is not None:
        emulator.put(save + fields["location"][0], location.ljust(fields["location"][1], b"\0"))
    return save


def put_position(emulator: FakeEmulator, map_number: int, x: int, z: int, facing: int, pointer: int = 0x02200000) -> None:
    """The chain of pointers the game keeps from the save to the player's map object (see lua/soullink_reader.lua)."""
    table = json.loads((ROOT / "tools" / "data" / "reader_platinum.json").read_text(encoding="utf-8"))
    spec = {name: int(value, 16) for name, value in table["position"].items()}
    field_system, avatar, map_object, location = 0x02300000, 0x02310000, 0x02320000, 0x02330000
    emulator.put(pointer + spec["field_system"], struct.pack("<I", field_system))
    emulator.put(field_system + spec["avatar"], struct.pack("<I", avatar))
    emulator.put(field_system + spec["location"], struct.pack("<I", location))
    emulator.put(avatar + spec["map_object"], struct.pack("<I", map_object))
    emulator.put(location, struct.pack("<I", map_number))
    emulator.put(map_object + spec["x"], struct.pack("<I", x))
    emulator.put(map_object + spec["z"], struct.pack("<I", z))
    emulator.put(map_object + spec["facing"], struct.pack("<I", facing))
