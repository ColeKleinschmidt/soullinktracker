"""The web app: signs players in, serves the dashboard and receives snapshots."""

from __future__ import annotations

import json
import secrets
import zlib
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .accounts import SESSION_SECONDS, AccountError, Accounts, Player
from .discord import DiscordSignIn, SignInError
from .kit import FILENAME as KIT_FILENAME, build_kit
from .service import TrackerService, Trackers
from .storage import StorageError

# Created by `npm run build` in the web folder.
WEB_DIR = Path(__file__).resolve().parent.parent / "web" / "dist"
LOCAL_HOSTS = ["127.0.0.1", "localhost"]
CALLBACK_PATH = "/auth/discord/callback"
HEALTH_PATH = "/healthz"
# Tells browsers to keep using https for a year.
HSTS = "max-age=31536000"
STATE_COOKIE = "soul_link_oauth_state"
STATE_SECONDS = 10 * 60

# A real snapshot is about 150 KB.
MAX_SENT_BYTES = 256 * 1024
MAX_SNAPSHOT_BYTES = 256 * 1024
MAX_FORM_BYTES = 1024

SECURITY_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; "
        "img-src 'self' https://raw.githubusercontent.com https://cdn.discordapp.com; "
        "frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    ),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}


class HostCheck(TrustedHostMiddleware):
    """Refuses other host names, except for the health check.

    A host's health checker may not use the site's public name. That address only
    says the server is running, so any name may ask.
    """

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "http" and scope["path"] == HEALTH_PATH:
            await self.app(scope, receive, send)
        else:
            await super().__call__(scope, receive, send)


async def read_body(request: Request, limit: int = MAX_SENT_BYTES) -> bytes:
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > limit:
            raise HTTPException(413, "Upload is too large.")
    return bytes(body)


async def read_field(request: Request, name: str) -> str:
    body = await read_body(request, MAX_FORM_BYTES)
    try:
        value = json.loads(body)[name]
    except (ValueError, KeyError, TypeError, RecursionError):
        value = None
    if not isinstance(value, str):
        raise HTTPException(400, f"Missing '{name}'.")
    return value


def decompress(body: bytes) -> bytes:
    """Gunzip without letting a tiny upload expand into a huge one."""
    inflater = zlib.decompressobj(wbits=31)
    try:
        result = inflater.decompress(body, MAX_SNAPSHOT_BYTES + 1)
    except zlib.error:
        raise HTTPException(400, "Upload is not valid gzip.") from None
    if len(result) > MAX_SNAPSHOT_BYTES:
        raise HTTPException(413, "Snapshot is too large.")
    if not inflater.eof:
        raise HTTPException(400, "Upload is incomplete.")
    return result


def report_fields(headers) -> tuple[str, float]:
    content_id = headers.get("x-content-id", "")
    try:
        age = float(headers.get("x-snapshot-age", ""))
    except ValueError:
        age = -1.0
    if not 1 <= len(content_id) <= 128 or not 0 <= age < float("inf"):
        raise HTTPException(400, "Missing snapshot details.")
    return content_id, age


def create_app(accounts: Accounts, trackers: Trackers, sign_in: DiscordSignIn,
               public_url: str, web_dir: Path = WEB_DIR) -> FastAPI:
    """`public_url` is the address players use, such as https://example.com."""
    address = urlsplit(public_url)
    origin = f"{address.scheme}://{address.netloc}"
    secure = address.scheme == "https"
    redirect_uri = origin + CALLBACK_PATH
    # The prefix makes browsers refuse the cookie unless it is secure and ours.
    session_cookie = "__Host-soul_link_session" if secure else "soul_link_session"

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    # Rejecting other host names stops DNS rebinding attacks.
    hosts = LOCAL_HOSTS if address.hostname in LOCAL_HOSTS else [address.hostname]
    app.add_middleware(HostCheck, allowed_hosts=hosts)
    app.add_middleware(GZipMiddleware, minimum_size=1000)

    @app.middleware("http")
    async def add_security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.update(SECURITY_HEADERS)
        if secure:
            response.headers["Strict-Transport-Security"] = HSTS
        # Built files have their contents hashed into their names, so a browser
        # can keep them. Everything else must be fetched fresh.
        if request.url.path.startswith("/assets/") and response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response

    @app.exception_handler(StorageError)
    async def storage_failed(_request: Request, error: StorageError):
        return JSONResponse({"detail": str(error)}, status_code=503)

    @app.exception_handler(AccountError)
    async def account_refused(_request: Request, error: AccountError):
        return JSONResponse({"detail": str(error)}, status_code=error.status)

    def require_own_page(request: Request) -> None:
        """Stop other websites from sending requests as the signed-in player.

        Browsers only let another site add this header after asking permission,
        which this server never gives.
        """
        if request.headers.get("x-soul-link") != "1":
            raise HTTPException(403, "Missing request header.")
        sent_from = request.headers.get("origin")
        if sent_from and sent_from != origin:
            raise HTTPException(403, "Wrong origin.")

    def current_player(request: Request) -> Player:
        player = accounts.player(request.cookies.get(session_cookie))
        if not player:
            raise HTTPException(401, "Sign in first.")
        return player

    def own_tracker(request: Request, claimed: str | None = None) -> TrackerService:
        """The session decides whose game this is, never the request."""
        player = current_player(request)
        if not player.tracking_key:
            raise HTTPException(409, "Create or join a run first.")
        # `claimed` only catches a page left open from a different account or run.
        if claimed is not None and claimed != player.tracking_key:
            raise HTTPException(409, "Your account or run changed. Reload the page.")
        return trackers.get(player.tracking_key)

    # Leaves the database alone, so a database problem can't cause restarts.
    @app.get(HEALTH_PATH)
    def health():
        return {"ok": True}

    # Signing in ---------------------------------------------------------

    @app.get("/auth/discord/login")
    def login(request: Request):
        # Cookies belong to one host name, so sign-in must start on the same one
        # Discord sends the player back to.
        if request.headers.get("host") != address.netloc:
            return RedirectResponse(f"{origin}/auth/discord/login", 303)
        state = secrets.token_urlsafe(24)
        response = RedirectResponse(sign_in.authorize_url(redirect_uri, state), 303)
        response.set_cookie(STATE_COOKIE, state, max_age=STATE_SECONDS, path="/auth",
                            httponly=True, secure=secure, samesite="lax")
        return response

    @app.get(CALLBACK_PATH)
    def callback(request: Request, code: str = "", state: str = "", error: str = ""):
        expected = request.cookies.get(STATE_COOKIE, "")
        # The state proves this browser started the sign-in.
        if not expected or not secrets.compare_digest(state.encode(), expected.encode()):
            return _back_to_start("expired")
        if error or not code:
            return _back_to_start("cancelled")
        try:
            identity = sign_in.identify(code, redirect_uri)
        except SignInError as problem:
            print(problem)
            return _back_to_start("failed")
        previous = request.cookies.get(session_cookie)
        if previous:
            accounts.sign_out(previous)
        response = _back_to_start()
        response.set_cookie(session_cookie, accounts.sign_in(identity),
                            max_age=SESSION_SECONDS, path="/",
                            httponly=True, secure=secure, samesite="lax")
        return response

    def _back_to_start(problem: str = "") -> RedirectResponse:
        response = RedirectResponse(f"/?signin={problem}" if problem else "/", 303)
        response.delete_cookie(STATE_COOKIE, path="/auth")
        return response

    @app.post("/auth/logout")
    def logout(request: Request, response: Response):
        require_own_page(request)
        token = request.cookies.get(session_cookie)
        if token:
            accounts.sign_out(token)
        response.delete_cookie(session_cookie, path="/", secure=secure,
                               httponly=True, samesite="lax")
        return {}

    # Runs ---------------------------------------------------------------

    @app.get("/api/me")
    def me(request: Request):
        player = accounts.player(request.cookies.get(session_cookie))
        return accounts.describe(player) if player else {"user": None}

    @app.post("/api/runs")
    async def create_run(request: Request):
        name = await read_field(request, "name")
        require_own_page(request)
        player = await run_in_threadpool(current_player, request)
        await run_in_threadpool(accounts.create_run, player, name)
        return {}

    @app.post("/api/runs/join")
    async def join_run(request: Request):
        code = await read_field(request, "code")
        require_own_page(request)
        player = await run_in_threadpool(current_player, request)
        await run_in_threadpool(accounts.join_run, player, code)
        return {}

    @app.post("/api/runs/leave")
    def leave_run(request: Request):
        require_own_page(request)
        accounts.leave_run(current_player(request))
        return {}

    # The player's own game ----------------------------------------------

    @app.get("/api/state")
    def get_state(request: Request, since: str | None = None):
        return own_tracker(request).state(since)

    @app.post("/api/snapshot")
    async def post_snapshot(request: Request):
        # Read first (the size is capped). Replying with the body unread can reset
        # the connection before the sender sees why it was refused.
        body = await read_body(request)
        require_own_page(request)
        tracker = await run_in_threadpool(
            own_tracker, request, request.headers.get("x-player", ""))
        content_id, age = report_fields(request.headers)
        if request.headers.get("content-encoding") == "gzip":
            body = decompress(body)
        try:
            text = body.decode("utf-8")
            json.loads(text)
        except (UnicodeDecodeError, ValueError, RecursionError):
            raise HTTPException(400, "Snapshot is not valid JSON.") from None
        return await run_in_threadpool(tracker.upload, text, content_id, age)

    @app.post("/api/heartbeat")
    def post_heartbeat(request: Request):
        require_own_page(request)
        tracker = own_tracker(request, request.headers.get("x-player", ""))
        return tracker.heartbeat(*report_fields(request.headers))

    # Only the script and its instructions, so no sign-in is needed.
    kit = build_kit()

    @app.get(f"/download/{KIT_FILENAME}")
    def download_kit():
        return Response(kit, media_type="application/zip", headers={
            "Content-Disposition": f'attachment; filename="{KIT_FILENAME}"'})

    app.mount("/", StaticFiles(directory=web_dir, html=True), name="web")
    return app
