#!/usr/bin/env python3
"""Choose which map pack of a game the site shows: the one with the given version.

    .venv/Scripts/python tools/use_map_pack.py                    # list the packs
    .venv/Scripts/python tools/use_map_pack.py c79e81548272a8fb5b1b   # show that one

The newest-published pack is the one everyone sees, so this only marks the chosen one as published now.
Nothing is deleted: the other packs, their pictures and their edits stay, and choosing another pack
again undoes it.
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from tracker.config import DEFAULT_DATABASE, setting  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("fingerprint", nargs="?", help="the version to show; leave out to list them")
    parser.add_argument("--database", default=setting("MONGODB_DB", DEFAULT_DATABASE))
    parser.add_argument("--game", default="platinum")
    args = parser.parse_args()
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    try:
        store = MongoStore(uri, args.database)
    except StorageError as error:
        raise SystemExit(str(error))
    packs = store.client[args.database]["map_packs"]
    found = list(packs.find({"game": args.game}, {"published": 1}).sort("published", -1))
    if not args.fingerprint:
        for index, one in enumerate(found):
            edits = store.client[args.database]["map_overrides"].count_documents({"pack": one["_id"]})
            print(f"{one['_id'].split(':')[1]}  {one['published']:%Y-%m-%d %H:%M}  {edits} edited{'  <- shown now' if index == 0 else ''}")
        return
    key = f"{args.game}:{args.fingerprint}"
    if not any(one["_id"] == key for one in found):
        raise SystemExit(f"No such map version. Run it with no version to list them.")
    packs.update_one({"_id": key}, {"$set": {"published": datetime.now(timezone.utc)}})
    print(f"'{args.database}' now shows {args.fingerprint}.")


if __name__ == "__main__":
    main()
