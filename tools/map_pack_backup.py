#!/usr/bin/env python3
"""Copy one version of a game's map (the pack, its pictures, its editor edits and its marker moves) to a folder, and back.

    .venv/Scripts/python tools/map_pack_backup.py export 04ff6048d727c08028de              # from the site's database
    .venv/Scripts/python tools/map_pack_backup.py restore backups/platinum-04ff6048d727c08028de --database soullink

`export` only reads. It writes backups/<game>-<version>/ with one BSON file for each collection (the format
mongodump uses, so mongorestore can read them too) and a manifest.json that says what is in it.

`restore` puts the files back under the same keys, replacing what is there under them, and touches no other version.
It does not make the version the one the site shows: use tools/use_map_pack.py for that. It writes to a database, so
the database has to be named, and the owner runs it for the live one.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import bson

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from tracker.config import DEFAULT_DATABASE, setting  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402

COLLECTIONS = ("map_packs", "map_pictures", "map_overrides", "map_markers")


def connect(database: str):
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    try:
        store = MongoStore(uri, database)
    except StorageError as error:
        raise SystemExit(str(error))
    return store, store.client[database]


def export(args: argparse.Namespace) -> None:
    _, database = connect(args.database)
    key = f"{args.game}:{args.version}"
    found = database["map_packs"].find_one({"_id": key})
    if not found:
        raise SystemExit(f"No map version {key} in '{args.database}'.")
    folder = Path(args.to or ROOT / "backups") / f"{args.game}-{args.version}"
    folder.mkdir(parents=True, exist_ok=True)
    counts = {}
    for name in COLLECTIONS:
        # A pack is one document with its own key; the others belong to it by their `pack` field.
        documents = [found] if name == "map_packs" else list(database[name].find({"pack": key}))
        (folder / f"{name}.bson").write_bytes(b"".join(bson.encode(document) for document in documents))
        counts[name] = len(documents)
    manifest = {"game": args.game, "version": args.version, "key": key, "from": args.database,
                "published": found["published"].isoformat(), "exported": datetime.now(timezone.utc).isoformat(), "counts": counts}
    (folder / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"{key} from '{args.database}' -> {folder}: " + ", ".join(f"{count} {name}" for name, count in counts.items()))


def restore(args: argparse.Namespace) -> None:
    folder = Path(args.folder)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    key = manifest["key"]
    _, database = connect(args.database)
    for name in COLLECTIONS:
        documents = bson.decode_all((folder / f"{name}.bson").read_bytes())
        if len(documents) != manifest["counts"][name]:
            raise SystemExit(f"{name}.bson holds {len(documents)} documents, the manifest says {manifest['counts'][name]}.")
        if name == "map_packs":
            for document in documents:
                database[name].replace_one({"_id": document["_id"]}, document, upsert=True)
        else:
            database[name].delete_many({"pack": key})
            for start in range(0, len(documents), 100):
                database[name].insert_many(documents[start:start + 100])
        print(f"  {name}: {len(documents)}")
    print(f"{key} restored into '{args.database}'. To make the site show it: tools/use_map_pack.py {manifest['version']} --database {args.database}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    one = commands.add_parser("export", help="write a map version to backups/")
    one.add_argument("version", help="the version (fingerprint) to copy")
    one.add_argument("--database", default=setting("MONGODB_DB", DEFAULT_DATABASE))
    one.add_argument("--game", default="platinum")
    one.add_argument("--to", help="a folder to put it in instead of backups/")
    one.set_defaults(run=export)
    two = commands.add_parser("restore", help="put a backup back into a database")
    two.add_argument("folder", help="a folder written by export")
    two.add_argument("--database", required=True, help="the database to write to (named, never assumed)")
    two.set_defaults(run=restore)
    arguments = parser.parse_args()
    arguments.run(arguments)


if __name__ == "__main__":
    main()
