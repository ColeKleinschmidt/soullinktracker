#!/usr/bin/env python3
"""Serves the mock run to the design preview, straight from MongoDB.

    .venv/Scripts/python tools/preview_server.py

There is no sign-in, so it only listens to this computer, only uses the mock
database, and is not part of the website. Seed it with tools/seed_mock_run.py.
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import uvicorn  # noqa: E402
from fastapi import FastAPI, HTTPException, Request  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402
from seed_mock_run import ME, MOCK_DATABASE  # noqa: E402
from starlette.middleware.trustedhost import TrustedHostMiddleware  # noqa: E402

from tracker.accounts import AccountError, Accounts, Player  # noqa: E402
from tracker.config import setting  # noqa: E402
from tracker.runview import RunViews, add_run_routes  # noqa: E402
from tracker.service import Trackers  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402

PORT = 8790


def create_app(store: MongoStore) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    database = store.client[MOCK_DATABASE]

    @app.exception_handler(StorageError)
    async def storage_failed(_request: Request, error: StorageError):
        return JSONResponse({"detail": str(error)}, status_code=503)

    @app.exception_handler(AccountError)
    async def refused(_request: Request, error: AccountError):
        return JSONResponse({"detail": str(error)}, status_code=error.status)

    def viewer(request: Request) -> Player:
        """The mock player, looking at the chosen run or else the newest."""
        run = request.query_params.get("run", "")
        user = store.user(ME)
        runs = list(database["runs"].find({"members": ME}).sort("created_at", -1))
        if not user or not runs:
            raise HTTPException(404, "No mock run yet. Run tools/seed_mock_run.py.")
        return Player(user, next((one for one in runs if one["_id"] == run), runs[0]))

    def own_page(request: Request) -> None:
        if request.headers.get("x-soul-link") != "1":
            raise HTTPException(403, "Missing request header.")

    class MockViews(RunViews):
        def summaries(self, player: Player) -> list[dict]:
            return [{"id": one["_id"], "name": one["name"], "game": one["game"],
                     "partner": (store.user(next((m for m in one["members"] if m != ME), "")) or {}).get("name", "No partner yet")}
                    for one in database["runs"].find({"members": ME}).sort("created_at", -1)]

    # This server only runs on your own computer, so the one viewer may edit the map.
    add_run_routes(app, MockViews(store, Accounts(store), Trackers(store), live_status=False), "/preview-api", viewer, own_page,
                   lambda request: None)

    return app


def main() -> None:
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    try:
        store = MongoStore(uri, MOCK_DATABASE, one_run_per_player=False)
    except StorageError as error:
        raise SystemExit(str(error))
    print(f"Preview data from '{MOCK_DATABASE}' on http://127.0.0.1:{PORT}", flush=True)
    uvicorn.run(create_app(store), host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
