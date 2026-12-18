#!/usr/bin/env python3
"""The real tracker server on this computer, for testing playing together with two players (tools/two_player/README.md).

    .venv/Scripts/python -X utf8 tools/two_player/server.py

It serves the production build (`web/dist`, built with `npm run build` in `web/`) on 127.0.0.1, with an in-memory store (gone when it stops), a made-up Discord and TWO signed-in
players, Ash and Jeff, in one run. `/e2e/login/1` and `/e2e/login/2` sign a browser in as Ash or Jeff (use 127.0.0.1, not localhost: the page's Origin is checked). Nothing touches
the live site or its database.

When it is ready it writes `config.json` in the test folder (SOULLINK_TWO_DIR): the address, the two sign-in tokens, the two players' keys and this process's id.

    SOULLINK_TWO_DIR     the test folder (default: soullink-two-player in the system temp folder)
    SOULLINK_TWO_PORT    the port (default 8803)
    SOULLINK_PACK        optional: a map pack file (tools/build_map_pack.py), so the site's own map pages have data too
    PYTHONPATH           must reach `mongomock` (a stand-in for the database; not a project package: pip install mongomock --target <folder>)
"""

from __future__ import annotations

import datetime
import json
import os
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

# Under `pythonw` (the windowless Python the rig uses) there may be no stdout or stderr, and uvicorn's logging asks them whether they are a terminal.
for _name in ("stdout", "stderr"):
    if getattr(sys, _name) is None:
        setattr(sys, _name, open(os.devnull, "w"))

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT))

import uvicorn  # noqa: E402
from fastapi.responses import RedirectResponse  # noqa: E402
from tracker.accounts import Accounts  # noqa: E402
from tracker.discord import Identity  # noqa: E402
from tracker.server import create_app  # noqa: E402
from tracker.service import Trackers  # noqa: E402
from tracker.storage import MemoryStore  # noqa: E402

DIR = Path(os.environ.get("SOULLINK_TWO_DIR") or Path(tempfile.gettempdir()) / "soullink-two-player").resolve()
PORT = int(os.environ.get("SOULLINK_TWO_PORT", "8803"))
URL = f"http://127.0.0.1:{PORT}"
NAMES = {1: "Ash", 2: "Jeff"}


class FakeDiscord:
    def authorize_url(self, redirect_uri, state, prompt="none"):
        return "https://discord.invalid/"

    def identify(self, code, redirect_uri):
        return Identity("1", "Player 1", None)


DIR.mkdir(parents=True, exist_ok=True)
(DIR / "config.json").unlink(missing_ok=True)  # a script that waits for it must not read the last run's

try:
    import mongomock
except ImportError:
    sys.exit("The site's pages need a stand-in for the database, and `mongomock` is not a project package: pip install mongomock --target <a folder>, then set PYTHONPATH to that folder.")

store = MemoryStore()
store.extras = mongomock.MongoClient()["soullink_two_player"]["run_extras"]  # without it the site has no run pages and shows "Not Found"
if os.environ.get("SOULLINK_PACK"):
    pack = json.loads(Path(os.environ["SOULLINK_PACK"]).read_text(encoding="utf-8"))
    store.extras.database["map_packs"].insert_one({"_id": "platinum:test", "game": "platinum", "published": datetime.datetime.now(datetime.timezone.utc), "pack": pack})
accounts = Accounts(store)
tokens = [accounts.sign_in(Identity(str(n), NAMES[n], None)) for n in (1, 2)]
app = create_app(accounts, Trackers(store), FakeDiscord(), URL, ROOT / "web" / "dist")


@app.get("/e2e/login/{n}")
def e2e_login(n: int):
    """Local test only: the made-up Discord has no real sign-in, so this signs the browser in as player n and goes to the site."""
    response = RedirectResponse("/", status_code=303)
    response.set_cookie("soul_link_session", tokens[n - 1], httponly=True, samesite="lax", max_age=86400)
    return response


app.router.routes.insert(0, app.router.routes.pop())  # before the site's catch-all
server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=PORT, log_level="warning"))
threading.Thread(target=server.run, daemon=True).start()
while not server.started:
    time.sleep(0.05)


def call(path: str, token: str, body: dict | None = None):
    request = urllib.request.Request(URL + path, data=None if body is None else json.dumps(body).encode(), headers={"X-Soul-Link": "1", "Cookie": f"soul_link_session={token}", "Origin": URL})
    return json.loads(urllib.request.urlopen(request).read())


call("/api/runs", tokens[0], {"name": "Test run"})
invite = call("/api/me", tokens[0])["run"]["invite"]
call("/api/runs/join", tokens[1], {"code": invite})
players = [call("/api/me", token)["player"] for token in tokens]
(DIR / "config.json").write_text(json.dumps({"tokens": tokens, "players": players, "url": URL, "pid": os.getpid()}), encoding="utf-8")
print("ready", players, URL, flush=True)
while True:
    time.sleep(1)
