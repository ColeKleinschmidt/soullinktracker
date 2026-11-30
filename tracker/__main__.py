"""Run the app locally: .venv\\Scripts\\python -m tracker"""

from __future__ import annotations

import argparse
import socket
import threading
import webbrowser

import uvicorn

from .config import DEFAULT_DATABASE, setting
from .diagnostics import log_failures
from .server import create_app
from .service import TrackerService
from .storage import MemoryStore, MongoStore, StorageError

# Not configurable: without sign-in, nothing else may reach the server.
HOST = "127.0.0.1"


def main() -> None:
    parser = argparse.ArgumentParser(description="Soul link tracker (local development)")
    parser.add_argument("--port", type=int, default=8777)
    parser.add_argument("--memory", action="store_true",
                        help="do not use MongoDB; data is lost on exit")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()

    with socket.socket() as probe:
        if probe.connect_ex((HOST, args.port)) == 0:
            raise SystemExit(f"Port {args.port} is in use. Close the other tracker or use --port.")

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
        service = TrackerService(store, on_failures=log_failures)
        service.restore()
    except StorageError as error:
        raise SystemExit(f"{error} Check MONGODB_URI and Atlas Network Access.")

    url = f"http://{HOST}:{args.port}/"
    print(f"Dashboard: {url}\nPress Ctrl+C to stop.")
    if not args.no_browser:
        threading.Timer(1.0, webbrowser.open, [url]).start()
    uvicorn.run(create_app(service), host=HOST, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
