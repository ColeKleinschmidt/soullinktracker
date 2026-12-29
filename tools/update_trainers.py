#!/usr/bin/env python3
"""Rebuild the trainer data of the newest map pack of a game, in one or more databases.

    .venv/Scripts/python tools/update_trainers.py "<game file>" --database soullink_mock
    .venv/Scripts/python tools/update_trainers.py "<game file>" --database soullink

Only the trainers' part of the pack is replaced. The pack keeps its version, so the pictures and the
map editor's edits stay exactly as they are.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import build_map_pack  # noqa: E402
from bson import Binary  # noqa: E402

from tracker.config import setting  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("rom", help="path to the .nds game file (only read)")
    parser.add_argument("--database", action="append", required=True, help="a database to update; repeat for several")
    parser.add_argument("--vanilla", metavar="ROM", help="for a ROM hack: the vanilla game it was made from, to list what it changed")
    args = parser.parse_args()
    pack, _ = build_map_pack.build(args.rom, draw=False, vanilla=args.vanilla)
    sheets = build_map_pack.trainer_animation_pictures(build_map_pack.Rom(args.rom))
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    for name in args.database:
        try:
            store = MongoStore(uri, name)
        except StorageError as error:
            raise SystemExit(str(error))
        packs = store.client[name]["map_packs"]
        newest = packs.find_one({"game": pack["game"]}, sort=[("published", -1)])
        if not newest:
            print(f"'{name}' has no {pack['game']} map.")
            continue
        # Markers for gyms and the like: added beside the place that holds them, if not there already.
        areas = newest["pack"]["areas"]
        have = {a["name"]: a for a in areas}
        added = []
        for number, (label, (anchor, dx, dy)) in enumerate(build_map_pack.EXTRA_MARKERS.items(), 1000):
            if label not in have and anchor in have and have[anchor]["at"]:
                added.append({"id": number, "name": label, "squares": [], "inside": True, "tables": [],
                              "at": [have[anchor]["at"][0] + dx, have[anchor]["at"][1] + dy]})
        change = {"pack.trainers": pack["trainers"], "pack.species": pack["species"], "pack.items": pack["items"], "pack.itemNames": pack["itemNames"], "pack.machines": pack["machines"], "pack.dex": pack["dex"], "pack.shops": pack["shops"], "pack.maps": pack["maps"], "pack.origin": pack["origin"], "pack.itemNotes": pack["itemNotes"], "pack.noSource": pack["noSource"], "pack.itemWays": pack["itemWays"]}
        # Where the markers of bent routes go was changed (build_map_pack.bend_square): the same areas, built again.
        built = {a["id"]: a for a in pack["areas"]}
        moved = 0
        for one in areas:
            now = built.get(one["id"])
            if now and now["at"] and build_map_pack.is_bent_route(one["name"], one["squares"]) and now["at"] != one["at"]:
                one["at"] = now["at"]
                moved += 1
        # What a trade's Pokémon holds is fixed by the game (build_map_pack: trade_items), and a gift or egg has a note on how to get it.
        trades = 0
        for one in areas:
            now = built.get(one["id"])
            for special in one.get("special", []):
                match = now and next((s for s in now.get("special", []) if s["kind"] == special["kind"] and s["species"] == special["species"]), None)
                for field in ("held", "note"):
                    if match and match.get(field) != special.get(field):
                        if match.get(field) is None:
                            special.pop(field, None)
                        else:
                            special[field] = match[field]
                        trades += 1
        if added or moved or trades:
            change["pack.areas"] = sorted(areas + added, key=lambda a: a["id"])
            if trades:
                print(f"'{name}': {trades} trade, gift and egg details (held items, how to get them) set.")
            if moved:
                print(f"'{name}': {moved} route markers moved.")
        packs.update_one({"_id": newest["_id"]}, {"$set": change})
        # The intros of the story's trainers: a sheet of cells for each class, kept with the pack's other pictures.
        pictures = store.client[name]["map_pictures"]
        for picture, data in sheets.items():
            pictures.replace_one({"_id": f"{newest['_id']}:{picture}"},
                                 {"_id": f"{newest['_id']}:{picture}", "pack": newest["_id"], "name": picture, "png": Binary(data)}, upsert=True)
        print(f"'{name}': {len(sheets)} trainer intros saved.")
        print(f"'{name}': trainers updated on {newest['_id'].split(':')[1][:8]} ({len(pack['trainers']['list'])} trainers).")
        store.close()


if __name__ == "__main__":
    main()
