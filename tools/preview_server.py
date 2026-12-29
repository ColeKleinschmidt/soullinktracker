#!/usr/bin/env python3
"""Serves the mock run to the design preview, straight from MongoDB.

    .venv/Scripts/python tools/preview_server.py

There is no sign-in, so it only listens to this computer, only uses the mock
database, and is not part of the website. Seed it with tools/seed_mock_run.py.

It also holds a simulated partner (see tools/simulate_partner.py): a position the preview shows as the partner's, kept in memory only and gone a few seconds after
the simulator stops, the way a real reader's position is. Nothing about it is written to the database.

It also stands in for the helper's pairing (the Run page in Settings): a code to ask for, a list of paired helpers, and `POST /preview-api/simulate/helper` to
make one pair or start reading, so the Connect screen can be seen in each of its states. All in memory.
"""

from __future__ import annotations

import asyncio
import secrets
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import uvicorn  # noqa: E402
from fastapi import Body, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402
from seed_mock_run import ME, MOCK_DATABASE  # noqa: E402
from starlette.middleware.trustedhost import TrustedHostMiddleware  # noqa: E402

from tracker.accounts import INVITE_ALPHABET, PAIRING_LENGTH, PAIRING_SECONDS, AccountError, Accounts, Player  # noqa: E402
from tracker.catalogue import mode_of  # noqa: E402
from tracker.config import setting  # noqa: E402
from tracker.rooms import PONG, parse_message, position_message, presence_message, welcome_message  # noqa: E402
from tracker.runview import RunViews, add_run_routes  # noqa: E402
from tracker.service import POSITION_STALE_AFTER_SECONDS, PositionTrail, Trackers, parse_position  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402

PORT = 8790


class SimulatedPartner:
    """Where the simulated partner is, as the reader would report it: kept in memory, and gone when it has been quiet for as long as a real position is
    kept (`POSITION_STALE_AFTER_SECONDS`), so a simulator that was stopped hard leaves no marker behind."""

    def __init__(self, clock=time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._trail = PositionTrail()
        self._on = False

    def set(self, position: dict, age: float = 0.0) -> None:
        """A position sent now that was written `age` seconds ago (a simulator that is sending late says so, as the page that forwards a real game's file does)."""
        with self._lock:
            self._trail.add(position, self._clock() - min(max(age, 0.0), POSITION_STALE_AFTER_SECONDS))
            self._on = True

    def clear(self) -> None:
        with self._lock:
            self._trail = PositionTrail()
            self._on = False

    def current(self) -> dict | None:
        return self.locate()[0]

    def locate(self) -> tuple[dict | None, float | None]:
        """The position and how many seconds ago it was sent, as the real server's `/api/partner/position` says them."""
        with self._lock:
            age = self._clock() - self._trail.heard
            return (self._trail.latest, age) if self._on and self._trail.latest and age < POSITION_STALE_AFTER_SECONDS else (None, None)

    def trail(self) -> list[tuple[dict, float]]:
        """The steps of the last few seconds, oldest first, each with how many seconds ago it was sent (as `TrackerService.trail`)."""
        with self._lock:
            if not self._on or self._clock() - self._trail.heard >= POSITION_STALE_AFTER_SECONDS:
                return []
            return self._trail.recent(self._clock())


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

    simulated = SimulatedPartner()
    # What the helper pairing looks like from the page: the paired helpers, whether one is reading the game, and the made-up download.
    helper: dict = {"devices": [], "reading": False}

    def own_page(request: Request) -> None:
        if request.headers.get("x-soul-link") != "1":
            raise HTTPException(403, "Missing request header.")

    class MockViews(RunViews):
        def read(self, *args, **kwargs) -> dict:
            """The run as the page asks for it. The mock partner has no game to read, so its position is the simulated one, if the simulator is running:
            that is what makes the page ask for the live position at all (it does so only for a partner that has one)."""
            data = super().read(*args, **kwargs)
            data["partner"]["location"] = simulated.current()
            data["me"]["via"] = "helper" if helper["reading"] else None
            return data

        def summaries(self, player: Player) -> list[dict]:
            return [{"id": one["_id"], "name": one["name"], "game": one["game"], "mode": mode_of(one),
                     "partner": "" if mode_of(one) == "nuzlocke"
                     else (store.user(next((m for m in one["members"] if m != ME), "")) or {}).get("name", "No partner yet")}
                    for one in database["runs"].find({"members": ME}).sort("created_at", -1)]

    # This server only runs on your own computer, so the one viewer may edit the map.
    add_run_routes(app, MockViews(store, Accounts(store), Trackers(store), live_status=False), "/preview-api", viewer, own_page,
                   lambda request: None)

    @app.get("/preview-api/partner/position")
    def partner_position():
        """What the live site's /api/partner/position answers: where the partner is, asked for about once a second while the map is open."""
        location, age = simulated.locate()
        recent = [[age_of, step["map"], step["x"], step["z"], step["facing"]] for step, age_of in simulated.trail()]
        return JSONResponse({"location": location, "age": None if age is None else round(age, 3), "recent": recent}, headers={"Cache-Control": "no-store"})

    @app.websocket("/preview-api/ws")
    async def room_socket(socket: WebSocket):
        """The live room (tracker/rooms.py) as the design preview has it: nobody is signed in, so the only thing on the line is the simulated partner. It says when they appear and
        go, every position they take (the simulator posts a couple of times a second), and the same position again every few seconds as a sign of life."""
        await socket.accept()
        position = simulated.current()
        online, last, last_sent = position is not None, position, time.monotonic()
        await socket.send_text(welcome_message(online, position))
        try:
            while True:
                try:
                    if parse_message(await asyncio.wait_for(socket.receive_text(), 0.08)) == {"t": "ping"}:
                        await socket.send_text(PONG)
                except asyncio.TimeoutError:
                    pass
                position = simulated.current()
                if (position is not None) != online:
                    online = position is not None
                    await socket.send_text(presence_message(online))
                if position is not None and (position != last or time.monotonic() - last_sent > 4.0):
                    await socket.send_text(position_message(position))
                    last_sent = time.monotonic()
                last = position
        except (WebSocketDisconnect, RuntimeError):
            pass

    @app.post("/preview-api/simulate/partner")
    def simulate_partner(request: Request, body: dict = Body()):
        """tools/simulate_partner.py sends the simulated partner's position here a couple of times a second, and {"stop": true} when it ends."""
        own_page(request)
        if body.get("stop"):
            simulated.clear()
            return {"ok": True}
        try:
            age = body.get("age", 0)
            simulated.set(parse_position(body), float(age) if isinstance(age, (int, float)) and age == age else 0.0)
        except (ValueError, KeyError, TypeError, AttributeError):
            raise HTTPException(400, "Not a position.") from None
        return {"ok": True}

    @app.get("/preview-api/helper/download")
    def helper_download():
        return {"available": True, "link": "#helper-download", "version": "0.1.0", "sha256": "0123456789abcdef" * 4}

    @app.post("/preview-api/helper/code")
    def helper_code(request: Request):
        own_page(request)
        return {"code": "".join(secrets.choice(INVITE_ALPHABET) for _ in range(PAIRING_LENGTH)), "expires_in": PAIRING_SECONDS}

    @app.get("/preview-api/helper/devices")
    def helper_devices():
        return {"devices": helper["devices"]}

    @app.post("/preview-api/helper/revoke")
    def helper_revoke(request: Request, body: dict = Body()):
        own_page(request)
        helper["devices"] = [one for one in helper["devices"] if one["id"] != body.get("id")]
        if not helper["devices"]:
            helper["reading"] = False
        return {}

    @app.post("/preview-api/simulate/helper")
    def simulate_helper(request: Request, body: dict = Body()):
        """{"pair": true} adds a helper; {"reading": true} (or false) says whether it is reading the game; {"reset": true} forgets all of it."""
        own_page(request)
        if body.get("reset"):
            helper.update(devices=[], reading=False)
        if body.get("pair"):
            helper["devices"].append({"id": secrets.token_hex(4), "name": body.get("name") or "Gaming PC", "run": "Sinnoh Run",
                                      "created": datetime.now(timezone.utc).isoformat()})
        if "reading" in body:
            helper["reading"] = bool(body["reading"])
        return {"ok": True}

    return app


def main() -> None:
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    try:
        store = MongoStore(uri, MOCK_DATABASE)
    except StorageError as error:
        raise SystemExit(str(error))
    print(f"Preview data from '{MOCK_DATABASE}' on http://127.0.0.1:{PORT}", flush=True)
    uvicorn.run(create_app(store), host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
