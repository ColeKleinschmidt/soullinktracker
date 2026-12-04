#!/usr/bin/env python3
"""Compare two dumps from lua/save_dump.lua and show what changed.

    .venv/Scripts/python tools/diff_save_dumps.py before.bin after.bin

Use it to find where the game keeps something. Take a dump, do one thing in the
game (beat a trainer, earn a badge), take another, and the bytes that changed
are listed with the bits that flipped. The party and PC boxes change all the
time, so they are hidden unless you pass --all.
"""

from __future__ import annotations

import argparse
from pathlib import Path

# Offsets from the start of the save data (see lua/soullink_reader.lua).
KNOWN = [
    (0x98, 0xA0 + 6 * 236, "party"),
    (0xCF30, 0xCF30 + 18 * 30 * 136, "PC boxes"),
]


def region(offset: int) -> str | None:
    for start, end, name in KNOWN:
        if start <= offset < end:
            return name
    return None


def bits(old: int, new: int) -> str:
    turned_on = [str(i) for i in range(8) if new >> i & 1 and not old >> i & 1]
    turned_off = [str(i) for i in range(8) if old >> i & 1 and not new >> i & 1]
    return " ".join(filter(None, [f"on: bit {','.join(turned_on)}" if turned_on else "", f"off: bit {','.join(turned_off)}" if turned_off else ""]))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--all", action="store_true", help="include the party and PC boxes")
    args = parser.parse_args()

    before, after = args.before.read_bytes(), args.after.read_bytes()
    if len(before) != len(after):
        raise SystemExit(f"The dumps differ in size ({len(before)} and {len(after)} bytes).")
    changed = [i for i in range(len(before)) if before[i] != after[i]]
    shown = [i for i in changed if args.all or region(i) is None]
    hidden = len(changed) - len(shown)
    print(f"{len(changed)} bytes changed" + (f", {hidden} of them in the party or PC (hidden)" if hidden else ""))
    for i in shown:
        # A flag is a single bit, so a one-bit change is the interesting kind.
        flipped = bin(before[i] ^ after[i]).count("1")
        note = "  <-- one bit" if flipped == 1 else ""
        print(f"  0x{i:05X}  {before[i]:08b} -> {after[i]:08b}  {bits(before[i], after[i])}{note}"
              + (f"   [{region(i)}]" if region(i) else ""))


if __name__ == "__main__":
    main()
