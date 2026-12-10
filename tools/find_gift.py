#!/usr/bin/env python3
"""Who hands out an item, from what script, and where do they stand? (Generation 4; read-only)

    .venv/Scripts/python -X utf8 tools/find_gift.py ROM "Old Rod"        every hand-over of that item (part of a name will do)
    .venv/Scripts/python -X utf8 tools/find_gift.py ROM --all            every hand-over of the game, and the ones no map's script file holds
    .venv/Scripts/python -X utf8 tools/find_gift.py ROM "TM27" --pack soullink_mock   also say whether the newest pack of that database has it

It uses the builder's own pattern (`GIVE`, `puts_item_in_bag`, `starter_of` in tools/build_map_pack.py), so what it lists is what `read_items` reads. For each
hand-over it prints the place, the map, the script file and the script's number in it, and where the script is started from: a person, a trigger tile or a
sign (with its tile, and how many jumps back it was found), or nothing (a script that starts when a map loads or a cutscene plays, which no tile names; the
item then stands in its place's list with no marker). A hand-over in a script file that no map uses is a script shared by several maps (the Pal Pad's, in
every Pokémon Center's basement): look it up in the decompilation (res/field/scripts/*.s) and add it by hand to tools/data/item_sources_<game>.json.

Use it first whenever someone asks "where do I get X" and the map has no spot for it, then confirm the giver in the decompilation's res/field/maps/<map>/scripts.s.
"""

from __future__ import annotations

import argparse
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import build_map_pack as b  # noqa: E402
from nds_rom import Rom, archive  # noqa: E402


def squash(text: str) -> str:
    return "".join(ch for ch in text.lower().replace("’", "'") if ch.isalnum())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("rom", help="path to the .nds game file (only read)")
    parser.add_argument("item", nargs="?", help="an item's name, or part of it")
    parser.add_argument("--all", action="store_true", help="every hand-over, not one item's")
    parser.add_argument("--pack", metavar="DATABASE", help="a database whose newest pack says whether it has each hand-over")
    args = parser.parse_args()
    if not args.item and not args.all:
        raise SystemExit("Name an item, or use --all.")

    rom = Rom(args.rom)
    banks = archive(rom.file("msgdata/pl_msg.narc"))
    item_names = next((lines for lines in (b.text_bank(blob) for blob in banks if len(blob) > 4 and 400 < struct.unpack_from("<H", blob)[0] < 600)
                       if len(lines) > 213 and lines[1] == "Master Ball"), [])
    places = b.location_names(banks)
    matrices = archive(rom.file("fielddata/mapmatrix/map_matrix.narc"))
    encounters = archive(rom.file("fielddata/encountdata/pl_enc_data.narc"))
    events = archive(rom.file("fielddata/eventdata/zone_event.narc"))
    headers = b.map_headers(rom.program(), len(rom.file("fielddata/maptable/mapname.bin")) // 16, len(matrices), len(encounters), len(events), len(places))
    scripts = archive(rom.file("fielddata/script/scr_seq.narc"))

    # Where the newest pack of a database has each item handed over: item number to the names of the places (a gift found in a cave's room is listed
    # under the room's place, which is not always the one the map header names).
    have: dict[int, list[str]] = {}
    if args.pack:
        from tracker.config import setting
        from tracker.storage import MongoStore

        store = MongoStore(setting("MONGODB_URI"), args.pack)
        newest = (store.client[args.pack]["map_packs"].find_one({"game": b.GAME}, sort=[("published", -1)]) or {}).get("pack", {})
        named = {one["id"]: one["name"] for one in newest.get("areas", [])}
        for row in newest.get("items", []):
            if len(row) > 5 and row[5] == 2:
                have.setdefault(row[3], []).append(named.get(row[0], str(row[0])))
        store.close()

    want = squash(args.item) if args.item else ""
    users: dict[int, list[int]] = {}
    for index, row in enumerate(headers):
        users.setdefault(row[3], []).append(index)
    shown = 0
    for number, blob in enumerate(scripts):
        every = b.script_table(blob)
        if not every:
            continue
        starts = sorted(set(every))
        gives = list(b.GIVE.finditer(blob))
        owners = [max((s for s in starts if s <= one.start()), default=None) for one in gives]
        first_of: dict[int, int] = {}
        for found in gives:
            item, count = struct.unpack("<HH", found.group(1) + found.group(3))
            if not (1 <= item < len(item_names) and 1 <= count <= 99) or not b.puts_item_in_bag(found):
                continue
            if want and want not in squash(item_names[item]):
                continue
            owner = max((s for s in starts if s <= found.start()), default=None)
            # What the builder leaves out: a script that gives out many different items is the developers' test menu (only its first give is real).
            leftover = ""
            if owners.count(owner) >= b.TEST_MENU_GIVES and first_of.setdefault(owner, found.start()) != found.start():
                leftover = "  [test menu: the builder leaves it out]"
            n = every.index(owner) if owner in every else None
            where = f"script file {number}, script {n + 1 if n is not None else '?'}"
            held = users.get(number)
            if not held:
                print(f"{item_names[item]} x{count}: {where}, used by no map (a script shared by several maps: see the decompilation's res/field/scripts)")
                shown += 1
                continue
            for index in held:
                runs = b.script_starters(events[headers[index][9]])
                spot = b.starter_of(blob, every, starts, runs, owner, {})
                kind = "nothing starts it from a tile (a cutscene or a map's own script)" if spot is None else \
                    f"{'a person' if spot in runs[0].values() else 'a trigger tile or sign'} at tile {spot}"
                area = headers[index][10]
                if (area, item) in b.NEVER_GIVEN:
                    leftover = f"  [dead: {b.NEVER_GIVEN[(area, item)][:60]}...]"
                mark = leftover + ("" if not args.pack else (f"  [in the pack: {', '.join(have[item])}]" if item in have else "  [NOT in the pack]"))
                print(f"{item_names[item]} x{count}: {places[area]} (map {index}), {where}; {kind}{mark}")
                shown += 1
    print(f"{shown} hand-over(s) shown.")


if __name__ == "__main__":
    main()
