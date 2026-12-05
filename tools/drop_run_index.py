#!/usr/bin/env python3
"""Lets players be in up to three runs: removes the database's old "one run per player" rule.

    .venv/Scripts/python tools/drop_run_index.py --database soullink

The runs collection used to have a unique index on `members`, which made the database itself refuse a second run for a
player. The site now limits players to three runs in its own code (tracker/accounts.py, MAX_RUNS), so that index has to go.
The site drops it by itself when it starts, if its login may drop indexes; a login limited to the least it needs may not,
so run this once with the tools login (the one in your local .env) before deploying the version that allows several runs.
Running it again does nothing.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT)]

from tracker.config import setting  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--database", action="append", required=True, help="a database to fix; repeat for several")
    args = parser.parse_args()
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    for name in args.database:
        try:
            # Opening the store removes the old index (see MongoStore._free_members_index).
            store = MongoStore(uri, name)
        except StorageError as error:
            raise SystemExit(str(error))
        index = store.client[name]["runs"].index_information().get("members_1", {})
        print(f"'{name}': " + ("the one-run-per-player rule is STILL there; this login may not drop indexes."
                              if index.get("unique") else "players may be in several runs."))
        store.close()


if __name__ == "__main__":
    main()
