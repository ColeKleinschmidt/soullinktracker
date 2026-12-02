#!/usr/bin/env python3
"""Copy the newest map pack of each game from the preview database into another database.

    .venv/Scripts/python tools/publish_map.py                  # the site's database
    .venv/Scripts/python tools/publish_map.py --with-edits     # and the map editor's edits

Only map packs and their pictures are copied: no runs, accounts or example. A pack is stored under
its own fingerprint, so older packs stay where they are and nothing is overwritten except the
same pack published again.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from seed_mock_run import MOCK_DATABASE  # noqa: E402

from tracker.config import DEFAULT_DATABASE, setting  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--database", default=setting("MONGODB_DB", DEFAULT_DATABASE))
    parser.add_argument("--with-edits", action="store_true", help="also copy the map editor's edits for those packs")
    args = parser.parse_args()
    if args.database == MOCK_DATABASE:
        raise SystemExit("That is the database the packs are copied from.")
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    try:
        store = MongoStore(uri, MOCK_DATABASE, one_run_per_player=False)
    except StorageError as error:
        raise SystemExit(str(error))
    source = store.client[MOCK_DATABASE]
    destination = store.client[args.database]
    for game in source["map_packs"].distinct("game"):
        newest = source["map_packs"].find_one({"game": game}, sort=[("published", -1)])
        key = newest["_id"]
        destination["map_pictures"].delete_many({"pack": key})
        pictures = list(source["map_pictures"].find({"pack": key}))
        for start in range(0, len(pictures), 100):
            destination["map_pictures"].insert_many(pictures[start:start + 100])
        destination["map_packs"].replace_one({"_id": key}, newest, upsert=True)
        print(f"{game}: {len(pictures)} pictures, version {newest['pack']['fingerprint'][:8]}, in '{args.database}'.")
        if args.with_edits:
            destination["map_markers"].delete_many({"pack": key})
            for moved in source["map_markers"].find({"pack": key}):
                destination["map_markers"].insert_one(moved)
            destination["map_overrides"].delete_many({"pack": key})
            edits = list(source["map_overrides"].find({"pack": key}))
            for start in range(0, len(edits), 50):
                destination["map_overrides"].insert_many(edits[start:start + 50])
            print(f"  {len(edits)} edits copied.")


if __name__ == "__main__":
    main()
