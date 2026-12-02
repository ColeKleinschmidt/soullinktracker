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

from tracker.config import setting  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("rom", help="path to the .nds game file (only read)")
    parser.add_argument("--database", action="append", required=True, help="a database to update; repeat for several")
    args = parser.parse_args()
    pack, _ = build_map_pack.build(args.rom, draw=False)
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    for name in args.database:
        try:
            store = MongoStore(uri, name, one_run_per_player=False)
        except StorageError as error:
            raise SystemExit(str(error))
        packs = store.client[name]["map_packs"]
        newest = packs.find_one({"game": pack["game"]}, sort=[("published", -1)])
        if not newest:
            print(f"'{name}' has no {pack['game']} map.")
            continue
        packs.update_one({"_id": newest["_id"]}, {"$set": {"pack.trainers": pack["trainers"], "pack.species": pack["species"]}})
        print(f"'{name}': trainers updated on {newest['_id'].split(':')[1][:8]} ({len(pack['trainers']['list'])} trainers).")
        store.close()


if __name__ == "__main__":
    main()
