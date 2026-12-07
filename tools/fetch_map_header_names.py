#!/usr/bin/env python3
"""Writes tools/data/map_header_names_platinum.txt: what the game calls each of its maps (JUBILIFE_CITY_POKECENTER_1F, MT_CORONET_B1F...),
one name per line, in the order of the game's own list of maps, so line n is map n.

    .venv/Scripts/python tools/fetch_map_header_names.py

The list is the pret/pokeplatinum decompilation's generated/map_headers.txt (the names it gives the ROM's map headers). The map pack builder
turns each name into the label of a room ("Pokémon Center 1F", "B1F", "Mart") with tools/map_rooms.py. The file is public and fetched once;
the request carries only a plain client name.
"""

from __future__ import annotations

import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
URL = "https://raw.githubusercontent.com/pret/pokeplatinum/main/generated/map_headers.txt"
OUT = ROOT / "tools" / "data" / "map_header_names_platinum.txt"
PREFIX = "MAP_HEADER_"


def main() -> int:
    request = urllib.request.Request(URL, headers={"User-Agent": "soullink-tracker-data/1.0"})
    with urllib.request.urlopen(request, timeout=60) as reply:
        lines = [line.strip() for line in reply.read().decode("utf-8").splitlines() if line.strip()]
    if not lines or not all(line.startswith(PREFIX) for line in lines):
        print("The list is not what was expected (every line should start with MAP_HEADER_).", file=sys.stderr)
        return 1
    OUT.write_text("\n".join(line[len(PREFIX):] for line in lines) + "\n", encoding="utf-8", newline="\r\n")
    print(f"{len(lines)} map names written to {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
