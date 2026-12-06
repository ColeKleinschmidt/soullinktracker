#!/usr/bin/env python3
"""Find where a game keeps the player's LIVE position (every step) in DeSmuME's memory, and a pointer chain to it.

Read only: it looks at DeSmuME from outside (like tools/direct_read_test.py) and never writes. Stand still in the overworld, then:

    .venv/Scripts/python tools/find_player_position.py                 # Platinum: uses the saved Location as the known answer
    .venv/Scripts/python tools/find_player_position.py --x 300 --z 760 # any game: the tile you are standing on (a debug view, or
                                                                       # a save editor, or the game's own coordinates)

How it works (Platinum, pokeplatinum `MapObject`): the player is a map object that keeps its tile three times in a row, as the
tile it started on, the tile before and the tile now (x, y, z as 32-bit numbers each). So the tile you stand on shows up as
"x, y, z, x, y, z" (previous, current) next to the start tile. The tool finds those, then follows who points at the object (the
player avatar, the field system, then the save) until it reaches memory that never moves. For another game, the same method
finds the equivalent; check the offsets against that game's decompilation or notes, and see `.claude/skills/add-game/reference/02-live-reader.md`.
"""

from __future__ import annotations

import argparse
import struct
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
import direct_read_test as game  # noqa: E402

BASE = game.RAM_START


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--x", type=int, help="the tile you stand on (default: the saved Location, Platinum)")
    parser.add_argument("--z", type=int)
    args = parser.parse_args()

    processes = game.emulator_processes()
    if not processes:
        raise SystemExit("DeSmuME is not running.")
    process = game.Process(processes[0][0])
    rams, _ = game.find_ram(process)
    if not rams:
        raise SystemExit("No Platinum save found in DeSmuME's memory (load your save first).")
    data = process.read(rams[0], game.RAM_BYTES)
    words = np.frombuffer(data, "<u4")

    def word(address: int) -> int:
        return int(words[(address - BASE) // 4])

    def holders(target: int) -> list[int]:
        return [BASE + 4 * int(i) for i in np.nonzero(words == target)[0]]

    save = BASE + struct.unpack_from("<I", data, game.BASE_POINTER_OFFSET)[0] - BASE + game.SAVE_FROM_POINTER
    if args.x is None or args.z is None:
        # Platinum: the saved Location is the tile of the last battle or menu, so open and close the Start menu first.
        _, _, args.x, args.z, _ = struct.unpack_from("<5i", data, save - BASE + 0x1280)
        print(f"using the saved Location: x={args.x} z={args.z} (open and close the Start menu first so it is current)")

    # Previous tile then current tile, each (x, y, z): x at w, z at w+2, again at w+3 and w+5 (the object keeps both).
    found = [int(i) for i in np.nonzero(words == args.x)[0]
             if i + 5 < len(words) and words[i + 2] == args.z and words[i + 3] == args.x and words[i + 5] == args.z]
    if not found:
        print("No object holds that tile twice in a row. Are x and z right? Stand still, then try again.")
        return
    for first in found:
        # `first` is the previous tile (MapObject.xPrev at +0x58), the current tile follows (x at +0x64).
        start = BASE + 4 * first - 0x58
        print(f"\nmap object at {start:#x}: local ID {word(start + 8):#x} (0xff is the player), "
              f"x {word(start + 0x64)} y {word(start + 0x68)} z {word(start + 0x6C)}, facing {word(start + 0x28)}")
        chain = [("map object", start)]
        level = [start]
        for depth in range(1, 5):
            nxt = []
            for target in level:
                for holder in holders(target):
                    if holder not in [c[1] for c in chain]:
                        nxt.append(holder)
                        print(f"  {'  ' * depth}{target:#x} is pointed at from {holder:#x}" + ("  <- fixed memory?" if holder < BASE + 0x120000 else ""))
            level = nxt[:8]
            chain += [("holder", h) for h in level]
            if not level:
                break
    print("\nThe holders of the object are fields of the player avatar, then (a level up) of the field system. Match them to the")
    print("decompilation's struct layouts; a chain that starts at an address the game never moves is what the reader can follow.")


if __name__ == "__main__":
    main()
