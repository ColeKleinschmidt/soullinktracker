#!/usr/bin/env python3
"""Writes tools/data/object_event_sprites_platinum.json: which member of the game's overworld sprite archive (data/mmodel/mmodel.narc) is the picture of each
kind of person, by the number the maps' event files give them (the "graphics" of an object event: a hiker, an old woman, a nurse...).

    .venv/Scripts/python tools/fetch_overworld_sprites.py

Three public files of the pret/pokeplatinum decompilation say it: generated/object_events_gfx.txt (the kinds, in the order of their numbers),
src/overlay005/object_event_gfx_data.c (which texture file each kind uses) and res/graphics/field_sprites/field_sprites.order (the files of the archive,
in order: a file's place is its member number). The map pack builder cuts each person's picture out of the ROM's own member (tools/nds_sprites.py).
The files are public and fetched once; the requests carry only a plain client name.
"""

from __future__ import annotations

import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://raw.githubusercontent.com/pret/pokeplatinum/main/"
OUT = ROOT / "tools" / "data" / "object_event_sprites_platinum.json"


def fetch(path: str) -> str:
    request = urllib.request.Request(BASE + path, headers={"User-Agent": "soullink-tracker-data/1.0"})
    with urllib.request.urlopen(request, timeout=60) as reply:
        return reply.read().decode("utf-8")


def main() -> int:
    kinds = [line.strip().removeprefix("OBJ_EVENT_GFX_") for line in fetch("generated/object_events_gfx.txt").splitlines() if line.strip()]
    order = [line.strip() for line in fetch("res/graphics/field_sprites/field_sprites.order").splitlines() if line.strip()]
    source = fetch("src/overlay005/object_event_gfx_data.c")
    table = source[source.index("gObjectEventGfxTexturesTable"):]
    table = table[:table.index("};")]
    members: dict[str, int] = {}
    for kind, file in re.findall(r"OBJ_EVENT_TEXTURE\(\s*(\w+),\s*(\w+)_nsbtx\)", table):
        if kind not in kinds or f"{file}.nsbtx" not in order:
            continue
        members[str(kinds.index(kind))] = order.index(f"{file}.nsbtx")
    if not members or len(order) != 470:
        print("The lists are not what was expected.", file=sys.stderr)
        return 1
    names = {str(kinds.index(kind)): kind for kind in kinds if str(kinds.index(kind)) in members}
    lines = ",\n".join(f'  "{number}": [{member}, "{names[number]}"]' for number, member in sorted(members.items(), key=lambda item: int(item[0])))
    about = "Each kind of person by the number the maps' event files give them: [the member of data/mmodel/mmodel.narc that is their picture, the decompilation's name for them]. Written by tools/fetch_overworld_sprites.py."
    OUT.write_text(f'{{\n "_about": {json.dumps(about)},\n "members": {{\n{lines}\n }}\n}}\n', encoding="utf-8", newline="\r\n")
    print(f"{len(members)} kinds of person written to {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
