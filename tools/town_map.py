#!/usr/bin/env python3
"""Draws the game's own Town Map from the game file: the one picture of the whole region the game itself drew.

    .venv/Scripts/python -X utf8 tools/town_map.py "<game file>.nds" [folder]      # writes town_map.png (256 x 192) there

It is the best guide there is to where the land and the sea are, where the highlands are and where the lakes are, drawn by the
game's own artists (see `.claude/skills/map-terrain`). It is only a guide: it is stylised, so a square can be a square out
(tools/terrain_analysis.py lines it up with the grid).

Platinum (US): `graphic/tmap_gra.narc`, top screen = tile map member 22, tiles member 19, palette member 0. Another game keeps
its Town Map in another file with other members: list the file's members with --members and look at each (the tile maps are
NSCR files, the tiles NCGR, the palettes NCLR), then change MEMBERS below. Colours that matter in Platinum's: sea
(24,164,189), (49,180,205), (65,205,222) and the shore (148,238,246); land is green (139,205,74), light green (164,222,98) and dark
greens; highland is yellow-olive (213,197,74) and (148,164,32); the three lakes are (98,246,213) with a white rim.
"""

from __future__ import annotations

import argparse
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from build_map_pack import Rom, archive  # noqa: E402

# Platinum (US). The file, and the members of the top screen: its tile map, its tiles, its palette.
FILE = "graphic/tmap_gra.narc"
MEMBERS = {"map": 22, "tiles": 19, "palette": 0}
SEA = [(24, 164, 189), (49, 180, 205), (65, 205, 222), (148, 238, 246)]
HIGHLAND = [(213, 197, 74), (148, 164, 32)]
LAKE = [(98, 246, 213), (255, 255, 255)]


def palette(blob: bytes) -> list[tuple[int, int, int]]:
    """An NCLR palette: 15-bit colours."""
    assert blob[0x10:0x14] == b"TTLP", "not a palette"
    size = struct.unpack_from("<I", blob, 0x20)[0]
    at = 0x28
    out = []
    for i in range(min(size, len(blob) - at) // 2):
        value = struct.unpack_from("<H", blob, at + 2 * i)[0]
        out.append(((value & 31) * 255 // 31, ((value >> 5) & 31) * 255 // 31, ((value >> 10) & 31) * 255 // 31))
    return out


def tiles(blob: bytes) -> tuple[list[list[int]], int]:
    """An NCGR: 8 by 8 pixel tiles, 4 or 8 bits a pixel."""
    assert blob[0x10:0x14] == b"RAHC", "not a tile set"
    depth = struct.unpack_from("<I", blob, 0x1C)[0]
    size = struct.unpack_from("<I", blob, 0x28)[0]
    data = blob[0x30:0x30 + size]
    bpp = 4 if depth == 3 else 8
    step = 32 if bpp == 4 else 64
    out = []
    for t in range(len(data) // step):
        raw = data[t * step:(t + 1) * step]
        out.append([p for byte in raw for p in (byte & 15, byte >> 4)] if bpp == 4 else list(raw))
    return out, bpp


def tile_map(blob: bytes) -> tuple[int, int, list[int]]:
    """An NSCR: the tile (and flips, and palette bank) at each place of a screen."""
    assert blob[0x10:0x14] == b"NRCS", "not a tile map"
    width, height = struct.unpack_from("<HH", blob, 0x18)
    size = struct.unpack_from("<I", blob, 0x20)[0]
    data = blob[0x24:0x24 + size]
    return width // 8, height // 8, [struct.unpack_from("<H", data, 2 * i)[0] for i in range(len(data) // 2)]


def draw(files: list[bytes], map_member: int, tile_member: int, palette_member: int) -> Image.Image:
    width, height, entries = tile_map(files[map_member])
    pixels, bpp = tiles(files[tile_member])
    colours = palette(files[palette_member])
    picture = Image.new("RGB", (width * 8, height * 8))
    for n, entry in enumerate(entries[:width * height]):
        tile, flip_x, flip_y, bank = entry & 0x3FF, (entry >> 10) & 1, (entry >> 11) & 1, entry >> 12
        if tile >= len(pixels):
            continue
        for y in range(8):
            for x in range(8):
                value = pixels[tile][(7 - y if flip_y else y) * 8 + (7 - x if flip_x else x)]
                index = value + (bank * 16 if bpp == 4 else 0)
                if index < len(colours):
                    picture.putpixel(((n % width) * 8 + x, (n // width) * 8 + y), colours[index])
    return picture


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("rom")
    parser.add_argument("folder", nargs="?", default=".")
    parser.add_argument("--members", action="store_true", help="list what each member of the file is")
    args = parser.parse_args()
    files = archive(Rom(args.rom).file(FILE))
    if args.members:
        for number, blob in enumerate(files):
            print(number, len(blob), blob[0x10:0x14])
        return
    out = Path(args.folder) / "town_map.png"
    draw(files, MEMBERS["map"], MEMBERS["tiles"], MEMBERS["palette"]).save(out)
    print(f"Town Map -> {out}")


if __name__ == "__main__":
    main()
