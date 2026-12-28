"""Run the app. Locally: .venv\\Scripts\\python -m tracker

A web host adds --hosted (the Dockerfile does).
"""

from __future__ import annotations

import argparse
import socket
import threading
import webbrowser

import uvicorn

from .accounts import Accounts
from .config import DEFAULT_DATABASE, LOCAL_PORT, ConfigError, helper_download, serving, setting
from .diagnostics import log_failures
from .discord import DiscordSignIn
from .server import WEB_DIR, create_app
from .service import Trackers
from .storage import MemoryStore, MongoStore, StorageError

def main() -> None:
    parser = argparse.ArgumentParser(description="The Nuzlocke Tracker")
    parser.add_argument("--hosted", action="store_true",
                        help="serve the public site using PUBLIC_URL and PORT")
    parser.add_argument("--port", type=int, default=LOCAL_PORT,
                        help="local port; sign-in needs its redirect added in Discord")
    parser.add_argument("--memory", action="store_true",
                        help="do not use MongoDB; data is lost on exit")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    if args.hosted and args.memory:
        raise SystemExit("A hosted site needs MongoDB. Remove --memory.")
    try:
        where = serving(args.hosted, args.port)
        download = helper_download()
    except ConfigError as error:
        raise SystemExit(str(error))

    if not args.hosted:
        with socket.socket() as probe:
            if probe.connect_ex((where.host, where.port)) == 0:
                raise SystemExit(
                    f"Port {where.port} is in use. Close the other tracker or use --port.")

    if not (WEB_DIR / "index.html").is_file():
        raise SystemExit("Build the web app first: cd web, then npm install and npm run build.")

    client_id = setting("DISCORD_CLIENT_ID")
    client_secret = setting("DISCORD_CLIENT_SECRET")
    if not client_id or not client_secret:
        raise SystemExit("Set DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET in .env.")

    try:
        if args.memory:
            store = MemoryStore()
            print("Using memory only. Nothing will be saved.")
        else:
            uri = setting("MONGODB_URI")
            if not uri:
                raise SystemExit("Set MONGODB_URI in .env, or run with --memory.")
            database = setting("MONGODB_DB", DEFAULT_DATABASE)
            store = MongoStore(uri, database)
            print(f"Connected to MongoDB, database '{database}'.")
    except StorageError as error:
        raise SystemExit(f"{error} Check MONGODB_URI and Atlas Network Access.")

    if args.hosted:
        print(f"Serving {where.public_url} on port {where.port}.")
        if where.aliases:
            print(f"Sending {', '.join(where.aliases)} on to it.")
    else:
        print(f"Dashboard: {where.public_url}/\nPress Ctrl+C to stop.")
        if not args.no_browser:
            threading.Timer(1.0, webbrowser.open, [where.public_url + "/"]).start()
    # A host's disk is temporary, so failed slots are only recorded locally.
    trackers = Trackers(store, on_failures=None if args.hosted else log_failures)
    app = create_app(Accounts(store), trackers,
                     DiscordSignIn(client_id, client_secret), where.public_url,
                     admin_ids=tuple(one.strip() for one in setting("ADMIN_DISCORD_IDS").split(",") if one.strip()),
                     helper_download=download, aliases=where.aliases,
                     site={"contact": setting("CONTACT_EMAIL"), "source": setting("SOURCE_URL", "https://github.com/ColeKleinschmidt/soullinktracker"),
                           "version": setting("RENDER_GIT_COMMIT")})
    # No access log: sign-in codes appear in callback addresses.
    uvicorn.run(app, host=where.host, port=where.port, log_level="warning",
                access_log=False)


if __name__ == "__main__":
    main()
