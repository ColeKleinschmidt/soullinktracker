"""Run the app locally: .venv\\Scripts\\python -m tracker"""

from __future__ import annotations

import argparse
import socket
import threading
import webbrowser

import uvicorn

from .accounts import Accounts
from .config import DEFAULT_DATABASE, setting
from .diagnostics import log_failures
from .discord import DiscordSignIn
from .server import WEB_DIR, create_app
from .service import Trackers
from .storage import MemoryStore, MongoStore, StorageError

# Local development only. Hosting needs its own start-up settings.
HOST = "127.0.0.1"
# Sign-in only works on the port registered as a redirect address with Discord.
DEFAULT_PORT = 8777


def main() -> None:
    parser = argparse.ArgumentParser(description="Soul link tracker (local development)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT,
                        help="sign-in needs this port's redirect address added in Discord")
    parser.add_argument("--memory", action="store_true",
                        help="do not use MongoDB; data is lost on exit")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    with socket.socket() as probe:
        if probe.connect_ex((HOST, args.port)) == 0:
            raise SystemExit(f"Port {args.port} is in use. Close the other tracker or use --port.")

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

    url = f"http://{HOST}:{args.port}/"
    print(f"Dashboard: {url}\nPress Ctrl+C to stop.")
    if not args.no_browser:
        threading.Timer(1.0, webbrowser.open, [url]).start()
    app = create_app(Accounts(store), Trackers(store, on_failures=log_failures),
                     DiscordSignIn(client_id, client_secret), url.rstrip("/"))
    # No access log: sign-in codes appear in callback addresses.
    uvicorn.run(app, host=HOST, port=args.port, log_level="warning", access_log=False)


if __name__ == "__main__":
    main()
