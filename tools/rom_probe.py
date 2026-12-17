#!/usr/bin/env python3
"""Look inside a Nintendo DS game file to find where its data lives (read-only).

This collects the searches that found Platinum's map table, item table and hidden items, so the next
game or ROM hack starts from a tool instead of from scratch. Everything is found by shape, never by
a fixed address, so it works on any region.

    python tools/rom_probe.py GAME.nds info
    python tools/rom_probe.py GAME.nds find 28000480 --where overlays --context 12
    python tools/rom_probe.py GAME.nds table "H:1-467 B:1-9 B:0-2 H:0 H" --min 100 --where arm9
    python tools/rom_probe.py GAME.nds scripts 7b00
    python tools/rom_probe.py GAME.nds files fielddata
    python tools/rom_probe.py GAME.nds text "Twinleaf Town"
    python tools/rom_probe.py GAME.nds text --bank 433 --lines 20

`table` describes one row as fields: H is a 16-bit number, B a byte, I a 32-bit number, each with an
allowed range (`H:1-467`) or a single value (`H:0`), or nothing at all to accept anything. It reports
every place where at least --min rows in a row fit, with the first rows, so a table is found by its
shape: a row size that repeats and fields that stay in range.
"""

from __future__ import annotations

import argparse
import hashlib
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from nds_rom import Rom, archive  # noqa: E402

SIZES = {"B": 1, "H": 2, "I": 4}


def decompress(blob: bytes) -> bytes:
    """The game's backwards-LZ packing, used for some programs and overlays."""
    data = bytearray(blob)
    header, extra = struct.unpack_from("<II", data, len(data) - 8)
    header_length, packed = header >> 24, header & 0xFFFFFF
    out = bytearray(data) + bytearray(extra)
    src, dst, end = len(data) - header_length, len(data) + extra, len(data) - packed
    while src > end:
        src -= 1
        flags = data[src]
        for _ in range(8):
            if src <= end:
                break
            if flags & 0x80:
                src -= 2
                pair = data[src] | (data[src + 1] << 8)
                length, back = (pair >> 12) + 3, (pair & 0xFFF) + 3
                for _ in range(length):
                    out[dst - 1] = out[dst + back - 1]
                    dst -= 1
            else:
                src -= 1
                dst -= 1
                out[dst] = data[src]
            flags = (flags << 1) & 0xFF
    return bytes(out)


def overlays(rom: Rom) -> dict[int, tuple[int, bytes]]:
    """Every overlay as {number: (load address, bytes)}, unpacked."""
    at, size = struct.unpack_from("<II", rom.data, 0x50)
    found = {}
    for k in range(size // 32):
        number, ram, _, _, _, _, file, packed = struct.unpack_from("<8I", rom.data, at + 32 * k)
        start, end = rom._files[file]
        blob = rom.data[start:end]
        found[number] = (ram, decompress(blob) if packed >> 24 else blob)
    return found


def pool(rom: Rom, where: str) -> dict[str, bytes]:
    """The bodies to search: the main program, the overlays, or the files (narc contents included)."""
    found: dict[str, bytes] = {}
    if where in ("all", "arm9"):
        found["arm9"] = rom.program()
    if where in ("all", "overlays"):
        found.update({f"overlay {n}": blob for n, (_, blob) in overlays(rom).items()})
    if where in ("all", "files"):
        for name, number in rom.paths.items():
            start, end = rom._files[number]
            blob = rom.data[start:end]
            if blob[:4] == b"NARC":
                try:
                    found.update({f"{name}#{i}": part for i, part in enumerate(archive(blob))})
                    continue
                except ValueError:
                    pass
            found[name] = blob
    return found


def parse_spec(text: str) -> list[tuple[str, int, int]]:
    fields = []
    for part in text.split():
        kind, _, limits = part.partition(":")
        low, _, high = limits.partition("-")
        fields.append((kind, int(low) if low else 0, int(high or low) if limits else (1 << (8 * SIZES[kind])) - 1))
    return fields


def cmd_info(rom: Rom, _: argparse.Namespace) -> None:
    print(f"game code {rom.code}, revision {rom.revision}, {len(rom._files)} files, {len(rom.paths)} named")
    print(f"main program {len(rom.program()):,} bytes")
    for number, (ram, blob) in overlays(rom).items():
        print(f"  overlay {number:3} at {ram:#010x}, {len(blob):,} bytes")


def cmd_program(rom: Rom, _: argparse.Namespace) -> None:
    """The fingerprint of the game's program: both processors' code, the overlay tables and every overlay, not the data files. A reader table lists the ones the in-game features were
    checked on (`programs`); web/src/emulator/rom.ts computes the same in the browser."""
    data = rom.data
    word = lambda at: struct.unpack_from("<I", data, at)[0]
    parts = [data[word(0x20):word(0x20) + word(0x2C)], data[word(0x30):word(0x30) + word(0x3C)]]
    for at, length in ((word(0x50), word(0x54)), (word(0x58), word(0x5C))):
        parts.append(data[at:at + length])
        for entry in range(at, at + length - 31, 32):
            file = word(0x48) + 8 * word(entry + 24)
            parts.append(data[word(file):word(file + 4)])
    print(f"{rom.code} revision {rom.revision}: {hashlib.sha1(b''.join(parts)).hexdigest()}")


def cmd_find(rom: Rom, args: argparse.Namespace) -> None:
    needle = bytes.fromhex(args.bytes)
    for name, blob in pool(rom, args.where).items():
        at = blob.find(needle)
        while at != -1:
            lo, hi = max(0, at - args.context), at + len(needle) + args.context
            print(f"{name} {at:#x}: {blob[lo:at].hex(' ')} [{needle.hex(' ')}] {blob[at + len(needle):hi].hex(' ')}")
            at = blob.find(needle, at + 1)


def cmd_table(rom: Rom, args: argparse.Namespace) -> None:
    fields = parse_spec(args.spec)
    layout = "<" + "".join(kind for kind, _, _ in fields)
    size = struct.calcsize(layout)
    for name, blob in pool(rom, args.where).items():
        for phase in range(0, size, args.align):
            run, begin = 0, 0
            for at in range(phase, len(blob) - size + 1, size):
                row = struct.unpack_from(layout, blob, at)
                if all(low <= value <= high for value, (_, low, high) in zip(row, fields)):
                    if not run:
                        begin = at
                    run += 1
                    continue
                if run >= args.min:
                    print(f"{name} {begin:#x}: {run} rows of {size} bytes; first {struct.unpack_from(layout, blob, begin)}")
                run = 0
            if run >= args.min:
                print(f"{name} {begin:#x}: {run} rows of {size} bytes; first {struct.unpack_from(layout, blob, begin)}")


def cmd_scripts(rom: Rom, args: argparse.Namespace) -> None:
    """Which script files contain these bytes, and how often (script commands are what people and signs run)."""
    needle = bytes.fromhex(args.bytes)
    for number, blob in enumerate(archive(rom.file("fielddata/script/scr_seq.narc"))):
        count = blob.count(needle)
        if count:
            print(f"script file {number}: {count}")


def cmd_files(rom: Rom, args: argparse.Namespace) -> None:
    """The named files (under a folder, if given): size, and how many files a NARC holds."""
    for name in sorted(rom.paths):
        if args.under and not name.startswith(args.under):
            continue
        start, end = rom._files[rom.paths[name]]
        blob = rom.data[start:end]
        inside = ""
        if blob[:4] == b"NARC":
            try:
                parts = archive(blob)
                sizes = sorted({len(part) for part in parts})
                inside = f", NARC of {len(parts)} ({'all ' + str(sizes[0]) if len(sizes) == 1 else f'{sizes[0]}-{sizes[-1]}'} bytes each)"
            except ValueError:
                inside = ", NARC (unreadable)"
        print(f"{name}: {end - start:,} bytes{inside}")


def message_banks(rom: Rom, archive_name: str | None) -> list[tuple[str, int, list[str]]]:
    """Every Generation 4 message bank: (archive, number, lines). Banks that don't decode are skipped."""
    from build_map_pack import text_bank

    names = [archive_name] if archive_name else [n for n in rom.paths if n.startswith("msgdata/") and n.endswith(".narc")]
    found = []
    for name in names:
        for number, blob in enumerate(archive(rom.file(name))):
            try:
                found.append((name, number, text_bank(blob)))
            except (struct.error, IndexError, ValueError, KeyError):
                pass
    return found


def cmd_text(rom: Rom, args: argparse.Namespace) -> None:
    """Find which message bank holds a word (place names, item names, trainer classes...), or print a bank."""
    for name, number, lines in message_banks(rom, args.archive):
        if args.bank is not None:
            if number == args.bank:
                print(f"{name} bank {number}: {len(lines)} lines")
                for i, line in enumerate(lines[args.start:args.start + args.lines], args.start):
                    print(f"  {i}: {line}")
            continue
        hits = [i for i, line in enumerate(lines) if args.word.lower() in line.lower()]
        if hits:
            print(f"{name} bank {number}: {len(lines)} lines; '{args.word}' at line {', '.join(map(str, hits[:8]))}"
                  f"{' ...' if len(hits) > 8 else ''}; e.g. {lines[hits[0]]!r}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("rom")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("info")
    commands.add_parser("program", help="the program's fingerprint, for a reader table's `programs`")
    find = commands.add_parser("find")
    find.add_argument("bytes", help="hex, such as 28000480")
    find.add_argument("--where", default="all", choices=["all", "arm9", "overlays", "files"])
    find.add_argument("--context", type=int, default=8)
    table = commands.add_parser("table")
    table.add_argument("spec", help='one row, such as "H:1-467 B:1-9 B:0-2 H:0 H"')
    table.add_argument("--min", type=int, default=50, help="fewest rows in a row to report")
    table.add_argument("--where", default="arm9", choices=["all", "arm9", "overlays", "files"])
    table.add_argument("--align", type=int, default=2, help="how far apart to try starting points, in bytes (default 2)")
    scripts = commands.add_parser("scripts")
    scripts.add_argument("bytes")
    files = commands.add_parser("files")
    files.add_argument("under", nargs="?", default="", help="only names starting with this, such as fielddata/")
    text = commands.add_parser("text", help="Generation 4 message banks")
    text.add_argument("word", nargs="?", default="", help="find the banks with a line containing this")
    text.add_argument("--archive", help="only this message archive, such as msgdata/pl_msg.narc")
    text.add_argument("--bank", type=int, help="print this bank instead of searching")
    text.add_argument("--start", type=int, default=0)
    text.add_argument("--lines", type=int, default=40)
    args = parser.parse_args()
    rom = Rom(args.rom)
    {"info": cmd_info, "program": cmd_program, "find": cmd_find, "table": cmd_table, "scripts": cmd_scripts, "files": cmd_files,
     "text": cmd_text}[args.command](rom, args)


if __name__ == "__main__":
    main()
