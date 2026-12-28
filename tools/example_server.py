#!/usr/bin/env python3
"""The real tracker server over the MOCK database, on this computer (port 8812), for looking at the example run exactly as the site serves it.

    .venv/Scripts/python -X utf8 tools/publish_example.py --database soullink_mock     # first: put the example run there
    .venv/Scripts/python -X utf8 tools/example_server.py

Only /api/example is asked of it (tools/landing_shots.mjs does). Discord is a stand-in, so nobody can really sign in; use it for nothing else, since it is the real server over a database.
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import uvicorn  # noqa: E402

from seed_mock_run import MOCK_DATABASE  # noqa: E402
from tracker.accounts import Accounts  # noqa: E402
from tracker.config import setting  # noqa: E402
from tracker.discord import Identity  # noqa: E402
from tracker.server import create_app  # noqa: E402
from tracker.service import Trackers  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402

PORT = 8812


class NoDiscord:
    def authorize_url(self, redirect_uri, state, prompt="none"):
        return "https://discord.invalid/"

    def identify(self, code, redirect_uri):
        return Identity("1", "Nobody", None)


def main() -> None:
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    try:
        store = MongoStore(uri, MOCK_DATABASE)
    except StorageError as error:
        raise SystemExit(str(error))
    app = create_app(Accounts(store), Trackers(store), NoDiscord(), f"http://127.0.0.1:{PORT}", ROOT / "web" / "dist")
    print(f"The example run, from '{MOCK_DATABASE}', on http://127.0.0.1:{PORT}/api/example", flush=True)
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
