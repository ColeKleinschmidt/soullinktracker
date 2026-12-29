#!/usr/bin/env python3
"""Copy the mock runs into a database as the example runs anyone can look at.

    .venv/Scripts/python tools/publish_example.py                       # the site's database
    .venv/Scripts/python tools/publish_example.py --database soullink_mock

There are two: the mock "Sinnoh Run" (a Soul Link, its two made-up players renamed) and the mock "Sinnoh Nuzlocke" (one made-up player). Neither can be mistaken
for a real account. Running it again replaces them. It never touches any other run.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from seed_mock_run import APP_COLLECTION, ME, MOCK_DATABASE, PARTNER, RUN_ID, SOLO_RUN_ID  # noqa: E402

from tracker.config import DEFAULT_DATABASE, setting  # noqa: E402
from tracker.server import EXAMPLE_RUN, EXAMPLE_SOLO_RUN  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402

YOU, FRIEND, SOLO = "example:you", "example:sunny", "example:solo"
NAMES = {YOU: "Dawn", FRIEND: "Sunny", SOLO: "Dawn"}
# For each example: the mock run it is copied from, its own id, its players, and what the copy renames.
# Each example has an invite of its own (the database keeps one run per invite code). Neither can be joined: a Nuzlocke has no partner, and the Soul Link's partner is made up.
INVITES = {EXAMPLE_RUN: "EXAMPLE-RUN-NOT-FOR-JOINING", EXAMPLE_SOLO_RUN: "EXAMPLE-NUZLOCKE-NOT-FOR-JOINING"}
EXAMPLES = [
    (RUN_ID, EXAMPLE_RUN, (YOU, FRIEND), {RUN_ID: EXAMPLE_RUN, ME: YOU, PARTNER: FRIEND, "mocklink": "examplelink"}),
    (SOLO_RUN_ID, EXAMPLE_SOLO_RUN, (SOLO,), {SOLO_RUN_ID: EXAMPLE_SOLO_RUN, ME: SOLO}),
]


def renamed(value, renames):
    """The same document with the mock run's ids swapped for the example's."""
    if isinstance(value, str):
        for old, new in renames.items():
            value = value.replace(old, new)
        return value
    if isinstance(value, dict):
        return {renamed(key, renames): renamed(item, renames) for key, item in value.items()}
    if isinstance(value, list):
        return [renamed(item, renames) for item in value]
    return value


def copy_example(source, destination, run_id: str, example_id: str, players: tuple[str, ...], renames: dict[str, str]) -> None:
    run = source["runs"].find_one({"_id": run_id})
    if not run:
        raise SystemExit("Seed the mock runs first: tools/seed_mock_run.py")
    # Out with the old example, wherever it is stored.
    destination["runs"].delete_many({"_id": example_id})
    destination["saves"].delete_many({"owner": {"$regex": f"^{example_id}/"}})
    destination["links"].delete_many({"run_id": example_id})
    destination[APP_COLLECTION].delete_many({"_id": example_id})
    destination["users"].delete_many({"_id": {"$in": list(players)}})
    for user in players:
        destination["users"].insert_one({"_id": user, "name": NAMES[user], "avatar": None})
    destination["runs"].insert_one({**renamed(run, renames), "invite": INVITES[example_id]})
    # Links made in the app have their own ids; the copy gets new ones, so both can share a database.
    for link in source["links"].find({"run_id": run_id}):
        renames.setdefault(link["_id"], "ex" + link["_id"])
    for name, query in (("saves", {"owner": {"$regex": f"^{run_id}/"}}), ("links", {"run_id": run_id})):
        found = [renamed(one, renames) for one in source[name].find(query)]
        if found:
            destination[name].insert_many(found)
    extras = source[APP_COLLECTION].find_one({"_id": run_id})
    if extras:
        destination[APP_COLLECTION].insert_one(renamed(extras, renames))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--database", default=setting("MONGODB_DB", DEFAULT_DATABASE))
    parser.add_argument("--with-edits", action="store_true", help="also copy the map editor's edits, replacing any made on the destination")
    args = parser.parse_args()
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    try:
        mock = MongoStore(uri, MOCK_DATABASE)
        target = mock if args.database == MOCK_DATABASE else MongoStore(uri, args.database)
    except StorageError as error:
        raise SystemExit(str(error))
    source, destination = mock.client[MOCK_DATABASE], target.client[args.database]

    for run_id, example_id, players, renames in EXAMPLES:
        copy_example(source, destination, run_id, example_id, players, dict(renames))
    # The map the example uses, which every run of that game shares.
    if args.database != MOCK_DATABASE:
        newest = source["map_packs"].find_one({"game": "platinum"}, sort=[("published", -1)])
        if newest:
            key = newest["_id"]
            destination["map_pictures"].delete_many({"pack": key})
            pictures = list(source["map_pictures"].find({"pack": key}))
            for start in range(0, len(pictures), 100):
                destination["map_pictures"].insert_many(pictures[start:start + 100])
            destination["map_packs"].replace_one({"_id": key}, newest, upsert=True)
            # Edits made in the map editor on this computer. They replace any made on the site itself,
            # so they only go across when asked.
            if args.with_edits:
                destination["map_overrides"].delete_many({"pack": key})
                edits = list(source["map_overrides"].find({"pack": key}))
                for start in range(0, len(edits), 50):
                    destination["map_overrides"].insert_many(edits[start:start + 50])
                print(f"{len(edits)} map edits copied.")
            print(f"The Platinum map ({len(pictures)} pictures) is in '{args.database}'.")
    print(f"The example runs (a Soul Link and a Nuzlocke) are in '{args.database}'.")


if __name__ == "__main__":
    main()
