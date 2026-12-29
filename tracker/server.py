"""The web app: signs players in, serves the dashboard and receives snapshots."""

from __future__ import annotations

import asyncio
import json
import re
import secrets
import time
import zlib
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urlsplit

from fastapi import Body, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.encoders import jsonable_encoder
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .accounts import SESSION_SECONDS, AccountError, Accounts, Player
from .config import HelperDownload
from .discord import DiscordSignIn, SignInError
from .helper_hash import HelperHash, fetch_text
from .kit import FILENAME as KIT_FILENAME, build_kit
from .links import Links
from .rooms import IDLE_SECONDS, PONG, Rate, RoomHub, parse_message, position_message, welcome_message
from .runview import RunViews, add_run_routes
from .battles import BattleDesk
from .trades import TradeDesk
from .service import TrackerService, Trackers, parse_position
from .storage import StorageError

# Created by `npm run build` in the web folder.
WEB_DIR = Path(__file__).resolve().parent.parent / "web" / "dist"
LOCAL_HOSTS = ["127.0.0.1", "localhost"]
CALLBACK_PATH = "/auth/discord/callback"
HELPER_PATH = "/download/SoulLinkHelperSetup.exe"
HEALTH_PATH = "/healthz"
# The pages about the site: what it is, what it keeps, the terms, the credits (web/src/site/LegalPages.tsx).
LEGAL_PATHS = ("/about", "/privacy", "/terms", "/credits")
# The run anyone can look at before signing in (see tools/publish_example.py).
EXAMPLE_RUN = "examplerun000000000000001"
# The same for a Nuzlocke on one's own. The two are told apart by the mode asked for.
EXAMPLE_SOLO_RUN = "examplerun000000000000002"
EXAMPLE_SECONDS = 30
# Tells browsers to keep using https for a year.
HSTS = "max-age=31536000"
STATE_COOKIE = "soul_link_oauth_state"
# What Discord says when sign-in without its screen (prompt "none") needs the screen.
NEEDS_SCREEN = ("consent_required", "interaction_required", "login_required")
STATE_SECONDS = 10 * 60

# A real snapshot is about 150 KB.
MAX_SENT_BYTES = 256 * 1024
MAX_SNAPSHOT_BYTES = 256 * 1024
MAX_FORM_BYTES = 1024

# A player's copy of a game's own save, so a second computer can continue it: a DeSmuME save is 512 KB and a footer, and gzips to 4 to 7 KB in the saves measured, so these are generous.
MAX_GAME_SAVE_PACKED = 128 * 1024
MAX_GAME_SAVE_BYTES = 1024 * 1024
MIN_GAME_SAVE_BYTES = 1024
MAX_GAME_SAVES = 20
GAME_FILE_ID = re.compile(r"^[0-9a-f]{40}$")
GAME_CODE = re.compile(r"^[A-Z0-9]{4}$")

# What a player may see of their partner's game. The status messages and read
# errors are about the partner's own setup, so they are left out.
PARTNER_FIELDS = ("status", "revision", "trainer", "pokemon")

SECURITY_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; "
        # The browser emulator is WebAssembly, and its JIT makes more of it as the game runs: both need this, and nothing else may evaluate code.
        "script-src 'self' 'wasm-unsafe-eval'; "
        "img-src 'self' data: https://raw.githubusercontent.com https://cdn.discordapp.com; "
        "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    ),
    # The page asks for none of these; a script that got in could not ask either (the sound goes out through the page's own audio, which no permission covers).
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}

# The service worker (web/public/sw.js) keeps the sprites from GitHub, so it may fetch them: a worker's rules are the ones its own file is sent with (the page's are not widened).
WORKER_PATH = "/sw.js"
WORKER_CSP = "default-src 'self'; connect-src 'self' https://raw.githubusercontent.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"


class HostCheck(TrustedHostMiddleware):
    """Refuses other host names, except for the health check and the site's other names.

    A host's health checker may not use the site's public name. That address only
    says the server is running, so any name may ask.

    The site's other names (`aliases`: it was renamed, say) are not served: they send the
    person on to the same path at the public address (`origin`), and nothing else. The
    address is the one in the settings and the path is only ever put after it, so a
    request cannot choose where it is sent.
    """

    def __init__(self, app, allowed_hosts, aliases: tuple[str, ...] = (), origin: str = "") -> None:
        super().__init__(app, allowed_hosts=allowed_hosts)
        self.aliases = frozenset(aliases)
        self.origin = origin

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "http" and scope["path"] == HEALTH_PATH:
            await self.app(scope, receive, send)
        elif scope["type"] == "http" and self.aliases and self.named(scope) in self.aliases:
            target = self.origin + quote(scope["path"], safe="/:@!$&'()*+,;=~-._")
            if scope.get("query_string"):
                target += "?" + scope["query_string"].decode("latin-1")
            # 308 and not 301, so that a client that follows it keeps its method (browsers, curl, requests do; Python's urllib, which the helper uses, refuses to follow one on a POST, so a helper is paired again at the new address); kept for a day, so that a change of mind is not stuck in browsers for ever.
            await RedirectResponse(target, 308, headers={"Cache-Control": "public, max-age=86400"})(scope, receive, send)
        else:
            await super().__call__(scope, receive, send)

    @staticmethod
    def named(scope) -> str:
        """The host name a request was sent to, without its port."""
        for name, value in scope.get("headers", []):
            if name == b"host":
                return value.decode("latin-1").split(":")[0].strip().lower()
        return ""


async def read_body(request: Request, limit: int = MAX_SENT_BYTES) -> bytes:
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > limit:
            raise HTTPException(413, "Upload is too large.")
    return bytes(body)


async def read_fields(request: Request, *names: str, optional: tuple[str, ...] = ()) -> list[str | None]:
    """The text fields a request must have, then the ones it may have (None when left out). A field of another kind is an error either way."""
    body = await read_body(request, MAX_FORM_BYTES)
    try:
        data = json.loads(body)
    except (ValueError, RecursionError):
        data = None
    values: list[str | None] = []
    for name in (*names, *optional):
        value = data.get(name) if isinstance(data, dict) else None
        if value is None and name in optional:
            values.append(None)
            continue
        if not isinstance(value, str):
            raise HTTPException(400, f"Missing '{name}'.")
        values.append(value)
    return values


def decompress(body: bytes, limit: int = MAX_SNAPSHOT_BYTES, what: str = "Snapshot") -> bytes:
    """Gunzip without letting a tiny upload expand into a huge one."""
    inflater = zlib.decompressobj(wbits=31)
    try:
        result = inflater.decompress(body, limit + 1)
    except zlib.error:
        raise HTTPException(400, "Upload is not valid gzip.") from None
    if len(result) > limit:
        raise HTTPException(413, f"{what} is too large.")
    if not inflater.eof:
        raise HTTPException(400, "Upload is incomplete.")
    return result


def client_source(request: Request) -> str:
    """Where a request came from, for limiting guesses at a pairing code. Behind the host's proxy the real address is the last one it added to
    X-Forwarded-For (anything before it was written by the sender); with no proxy it is the connection's own."""
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
    return forwarded or (request.client.host if request.client else "unknown")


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
               public_url: str, web_dir: Path = WEB_DIR, admin_ids: tuple[str, ...] = (),
               helper_download: HelperDownload | None = None, helper_fetch=fetch_text, site: dict | None = None,
               aliases: tuple[str, ...] = ()) -> FastAPI:
    """`public_url` is the address players use, such as https://example.com. `admin_ids` are the
    Discord user numbers allowed to edit the map. `helper_download` says where the helper program is;
    `helper_fetch` reads the small file with its hash beside it (the tests' stand-in). `site` is what the policy pages say about the site, from the host's settings:
    `contact` (where to write about data or a takedown), `source` (where the code is) and `version` (which commit is running). `aliases` are the site's other host names, which only send people on to `public_url`."""
    address = urlsplit(public_url)
    origin = f"{address.scheme}://{address.netloc}"
    secure = address.scheme == "https"
    redirect_uri = origin + CALLBACK_PATH
    # The prefix makes browsers refuse the cookie unless it is secure and ours.
    session_cookie = "__Host-soul_link_session" if secure else "soul_link_session"

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    links = Links(accounts.store, trackers)
    # Rejecting other host names stops DNS rebinding attacks.
    hosts = LOCAL_HOSTS if address.hostname in LOCAL_HOSTS else [address.hostname]
    app.add_middleware(HostCheck, allowed_hosts=hosts, aliases=aliases, origin=origin)
    app.add_middleware(GZipMiddleware, minimum_size=1000)

    @app.middleware("http")
    async def add_security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.update(SECURITY_HEADERS)
        if request.url.path == WORKER_PATH:
            response.headers["Content-Security-Policy"] = WORKER_CSP
        if secure:
            response.headers["Strict-Transport-Security"] = HSTS
        # Built files have their contents hashed into their names, and a map's pictures
        # never change, so a browser can keep them. Everything else must be fetched fresh.
        if response.status_code == 200 and (request.url.path.startswith("/assets/")
                                            or request.url.path == "/api/map-picture"):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif request.url.path == "/api/map" and response.status_code in (200, 304):
            # The map is the same for everyone and changes when the owner publishes or edits it: a browser keeps it but asks, with the tag, before using it.
            response.headers["Cache-Control"] = "no-cache"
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

    admins = {f"discord:{one}" for one in admin_ids}

    def require_admin(request: Request) -> None:
        player = accounts.player(request.cookies.get(session_cookie))
        if not player:
            raise HTTPException(401, "Sign in first.")
        if player.user["_id"] not in admins:
            raise HTTPException(403, "Only an administrator can do that.")

    def current_player(request: Request, run: str | None = None) -> Player:
        """The signed-in player, looking at the run named by `?run=` (or by `run`) if they are in it, else at their newest."""
        player = accounts.player(request.cookies.get(session_cookie), run if run is not None else request.query_params.get("run"))
        if not player:
            raise HTTPException(401, "Sign in first.")
        return player

    def named_run(request: Request) -> Player:
        """For what changes or removes a whole run: a player in several must say which one, so nothing is ever done to the wrong one."""
        player = current_player(request)
        if len(player.runs) > 1 and "run" not in request.query_params:
            raise HTTPException(400, "Say which run.")
        return player

    def own_tracker(request: Request, claimed: str | None = None) -> TrackerService:
        """The session decides whose game this is, never the request."""
        # The run a page uploads for is the one in the key it sends ("run/player"); it only counts if the player is in it.
        player = current_player(request, claimed.partition("/")[0] if claimed else None)
        if not player.tracking_key:
            raise HTTPException(409, "Create or join a run first.")
        # `claimed` only catches a page left open from a different account or run.
        if claimed is not None and claimed != player.tracking_key:
            raise HTTPException(409, "Your account or run changed. Reload the page.")
        return trackers.get(player.tracking_key, (player.run or {}).get("game"))

    def helper_player(request: Request) -> Player | None:
        """The player a paired helper uploads for, when the request carries its token (`Authorization: Bearer`), else None (a browser's cookie).
        A token is not a cookie: a page on another website cannot make the browser add it, so it needs none of the page checks."""
        header = request.headers.get("authorization", "")
        if not header:
            return None
        scheme, _, token = header.partition(" ")
        player = accounts.device_player(token.strip()) if scheme.lower() == "bearer" and token.strip() else None
        if not player or not player.tracking_key:
            raise HTTPException(401, "This helper is not paired (any more). Pair it again from the site.")
        return player

    def upload_target(request: Request) -> tuple[TrackerService, str]:
        """Whose game an upload is for, and who is sending it: a helper's token decides both (it is tied to one player and run), else the
        session and the run in the page's key. A page says it is reading its own emulator (not a folder the Lua script writes) with `X-Reader: emulator`."""
        player = helper_player(request)
        if player:
            return trackers.get(player.tracking_key, (player.run or {}).get("game")), "helper"
        require_own_page(request)
        reader = "emulator" if request.headers.get("x-reader") == "emulator" else "page"
        return own_tracker(request, request.headers.get("x-player", "")), reader

    # Leaves the database alone, so a database problem can't cause restarts.
    @app.get(HEALTH_PATH)
    def health():
        return {"ok": True}

    # Signing in ---------------------------------------------------------

    def _to_discord(prompt: str) -> RedirectResponse:
        state = secrets.token_urlsafe(24)
        response = RedirectResponse(sign_in.authorize_url(redirect_uri, state, prompt), 303)
        response.set_cookie(STATE_COOKIE, state, max_age=STATE_SECONDS, path="/auth",
                            httponly=True, secure=secure, samesite="lax")
        return response

    @app.get("/auth/discord/login")
    def login(request: Request, switch: str = ""):
        # Cookies belong to one host name, so sign-in must start on the same one
        # Discord sends the player back to.
        if request.headers.get("host") != address.netloc:
            return RedirectResponse(f"{origin}/auth/discord/login" + ("?switch=1" if switch else ""), 303)
        # Someone who already approved this site goes straight through ("none"); "switch" always shows Discord's screen,
        # which is where another account is chosen.
        return _to_discord("consent" if switch else "none")

    @app.get(CALLBACK_PATH)
    def callback(request: Request, code: str = "", state: str = "", error: str = ""):
        expected = request.cookies.get(STATE_COOKIE, "")
        # The state proves this browser started the sign-in.
        if not expected or not secrets.compare_digest(state.encode(), expected.encode()):
            # Usually a second visit to this address (the back button, a double click). Someone
            # who is already signed in has nothing to be told.
            if accounts.player(request.cookies.get(session_cookie)):
                return _back_to_start()
            return _back_to_start("expired")
        # Someone who has never approved the site can't be let through without Discord's screen: show it, rather than an error.
        if error in NEEDS_SCREEN:
            return _to_discord("consent")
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

    # Their own data: delete everything, or take a copy (the privacy page promises both) ---------------

    def account_player(request: Request) -> Player:
        player = accounts.player(request.cookies.get(session_cookie))
        if not player:
            raise HTTPException(401, "Sign in first.")
        return player

    @app.post("/api/account/delete")
    async def delete_account(request: Request, response: Response):
        body = await read_body(request, MAX_FORM_BYTES)
        require_own_page(request)
        try:
            sure = json.loads(body).get("confirm") is True
        except (ValueError, RecursionError, AttributeError):
            sure = False
        if not sure:
            raise HTTPException(400, "Say that you are sure.")
        await run_in_threadpool(lambda: accounts.delete_account(account_player(request)))
        response.delete_cookie(session_cookie, path="/", secure=secure, httponly=True, samesite="lax")
        return {}

    @app.get("/api/account/export")
    def export_account(request: Request):
        data = accounts.export_account(account_player(request))
        return JSONResponse(jsonable_encoder(data), headers={"Content-Disposition": 'attachment; filename="soul-link-tracker-my-data.json"'})

    # What the policy pages say about the site itself: not private, and nothing to sign in for.
    @app.get("/api/site")
    def site_info():
        return {"contact": (site or {}).get("contact") or None, "source": (site or {}).get("source") or None, "version": (site or {}).get("version") or None}

    # The policy pages have addresses of their own (a developer portal asks for them), served by the page that draws them, signed in or not.
    index_page = web_dir / "index.html"

    def legal_page():
        return FileResponse(index_page, media_type="text/html")

    for path in LEGAL_PATHS:
        app.get(path, include_in_schema=False)(legal_page)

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
    def me(request: Request, response: Response):
        token = request.cookies.get(session_cookie)
        player = accounts.player(token, request.query_params.get("run"))
        # A sign-in that was just made longer is made longer in the browser too.
        if player and accounts.take_extended(token):
            response.set_cookie(session_cookie, token, max_age=SESSION_SECONDS, path="/",
                                httponly=True, secure=secure, samesite="lax")
        return {**accounts.describe(player), "admin": player.user["_id"] in admins} if player else {"user": None}

    @app.post("/api/runs")
    async def create_run(request: Request):
        name, mode, game = await read_fields(request, "name", optional=("mode", "game"))
        require_own_page(request)
        player = await run_in_threadpool(current_player, request)
        return {"id": await run_in_threadpool(accounts.create_run, player, name, mode, game)}

    @app.post("/api/runs/peek")
    async def peek_invite(request: Request):
        """What an invite link is for (the run's name, who is in it), so the page can ask before joining."""
        [code] = await read_fields(request, "code")
        require_own_page(request)
        player = await run_in_threadpool(current_player, request)
        return await run_in_threadpool(accounts.peek_invite, player, code)

    @app.post("/api/runs/join")
    async def join_run(request: Request):
        [code] = await read_fields(request, "code")
        require_own_page(request)
        player = await run_in_threadpool(current_player, request)
        return {"id": await run_in_threadpool(accounts.join_run, player, code)}

    @app.post("/api/runs/leave")
    def leave_run(request: Request):
        require_own_page(request)
        accounts.leave_run(named_run(request))
        return {}

    @app.post("/api/runs/rename")
    def rename_run(request: Request, body: dict = Body()):
        require_own_page(request)
        if not isinstance(body.get("name"), str):
            raise HTTPException(400, "Missing 'name'.")
        accounts.rename_run(named_run(request), body["name"])
        return {}

    @app.post("/api/runs/delete")
    def delete_run(request: Request):
        require_own_page(request)
        accounts.delete_run(named_run(request))
        return {}

    # The player's own game ----------------------------------------------

    @app.get("/api/state")
    def get_state(request: Request, since: str | None = None):
        return own_tracker(request).state(since)

    # The partner's game, read only ---------------------------------------

    @app.get("/api/partner/position")
    def get_partner_position(request: Request):
        """Where the partner is, a few dozen bytes, asked for about once a second while the map is open."""
        player = current_player(request)
        if not player.run or not player.partner_key:
            return JSONResponse({"location": None}, headers={"Cache-Control": "no-store"})
        tracker = trackers.get(player.partner_key)
        location, age = tracker.locate()
        # `recent`: the last few steps with their ages, [age, map, x, z, facing] oldest first, so the page loses none when a poll comes late.
        recent = [[age_of, step["map"], step["x"], step["z"], step["facing"]] for step, age_of in tracker.trail()]
        return JSONResponse({"location": location, "age": None if age is None else round(age, 3), "recent": recent}, headers={"Cache-Control": "no-store"})

    @app.get("/api/partner/state")
    def get_partner_state(request: Request, since: str | None = None):
        # The session alone decides who the partner is; nothing can be asked for.
        player = current_player(request)
        if not player.run:
            raise HTTPException(409, "Create or join a run first.")
        if not player.partner_key:
            raise HTTPException(404, "No partner has joined your run yet.")
        state = trackers.get(player.partner_key).state(since)
        return {name: state[name] for name in PARTNER_FIELDS if name in state}

    # The live room: the players of a run who have a game open in the browser --------------------

    hub = RoomHub()
    # Trading between the two players of a run goes over the same line (tracker/trades.py). Whether a run allows it is one of its rules, on until the players turn it off.
    desk = TradeDesk(hub.tell, lambda run: bool(views.rule(run, "partnerTrades")) if views else True, hub.online)
    # So does battling (tracker/battles.py), on until the players turn it off, as trading is.
    battle_desk = BattleDesk(hub.tell, lambda run: bool(views.rule(run, "partnerBattles")) if views else True, hub.online)

    @app.websocket("/api/ws")
    async def room_socket(socket: WebSocket):
        """One page's live connection while it plays (see rooms.py). `?key=` is the player key the page uploads for; the sign-in decides whose it is, and a page left open from
        another account or run is refused. Positions go to the partner at once; a ping every so often keeps the line (and the player's presence) alive."""
        # The browser puts the page's own address in Origin and a script on another website cannot change it, so another site cannot open this as the signed-in player.
        if socket.headers.get("origin") != origin:
            await socket.close(code=1008)
            return
        key = socket.query_params.get("key", "")
        player = await run_in_threadpool(accounts.player, socket.cookies.get(session_cookie), key.partition("/")[0] or None)
        if not player or not player.tracking_key or player.tracking_key != key:
            await socket.close(code=1008)
            return
        await socket.accept()
        partner = player.partner_key
        mine = trackers.get(player.tracking_key)
        position, age = trackers.get(partner).locate() if partner else (None, None)
        await hub.join(player.tracking_key, partner, socket)
        try:
            await socket.send_text(welcome_message(hub.online(partner), position if age is not None else None))
            rate = Rate()
            while True:
                text = await asyncio.wait_for(socket.receive_text(), IDLE_SECONDS)
                message = parse_message(text) if rate.allow() else None
                if message is None:
                    continue
                if message["t"] == "ping":
                    await socket.send_text(PONG)
                    if partner:
                        # A challenge nobody answered, or a battle that went quiet, is called off (the pings of the pages that are left are the clock).
                        await battle_desk.expire(player.run["_id"])
                    continue
                if message["t"] == "look":
                    # A look at the partner's party goes straight on to them; the server keeps nothing of it.
                    if partner:
                        await hub.tell(partner, json.dumps(message, separators=(",", ":")))
                    continue
                if message["t"] == "trade":
                    if partner:
                        await desk.handle(player.run["_id"], player.tracking_key, partner, {player.tracking_key: mine, partner: trackers.get(partner)}, message)
                    continue
                if message["t"] == "battle":
                    if partner:
                        await battle_desk.handle(player.run["_id"], player.tracking_key, partner, {player.tracking_key: mine, partner: trackers.get(partner)}, message)
                    continue
                here = {name: message[name] for name in ("map", "x", "z", "facing")}
                # The same position the page used to post: the map and the status read it too.
                mine.set_position(here, 0.0, "emulator")
                await hub.tell(partner, position_message({**here, **{name: message.get(name) for name in ("state", "hid", "hy", "fx", "fz", "ms", "f")}}))
        except (WebSocketDisconnect, asyncio.TimeoutError, RuntimeError):
            pass
        finally:
            await hub.leave(player.tracking_key, partner, socket)
            if partner and not hub.online(player.tracking_key):
                await desk.left(player.run["_id"], player.tracking_key, partner)
                await battle_desk.left(player.run["_id"], player.tracking_key, partner)

    # Links, which either partner may change ------------------------------

    def run_member(request: Request) -> Player:
        player = current_player(request)
        if not player.run:
            raise HTTPException(409, "Create or join a run first.")
        return player

    @app.get("/api/links")
    def get_links(request: Request):
        return {"links": links.list(run_member(request))}

    @app.post("/api/links")
    async def create_link(request: Request):
        mine, theirs = await read_fields(request, "mine", "theirs")
        require_own_page(request)
        player = await run_in_threadpool(run_member, request)
        await run_in_threadpool(links.create, player, mine, theirs)
        return {}

    @app.post("/api/links/remove")
    async def remove_link(request: Request):
        [link_id] = await read_fields(request, "id")
        require_own_page(request)
        player = await run_in_threadpool(run_member, request)
        await run_in_threadpool(links.remove, player, link_id)
        return {}

    # The run screens: rules, fallen pairs, missed areas and the shared map ------

    views = RunViews(accounts.store, accounts, trackers) if hasattr(accounts.store, "extras") else None
    if views:
        add_run_routes(app, views, "/api", run_member, require_own_page, require_admin)
        shown: dict[str, dict] = {}

        @app.get("/api/example")
        def example(mode: str = "soullink"):
            """A made-up run for visitors who haven't signed in: a Soul Link, or (`?mode=nuzlocke`) a Nuzlocke on one's own. It is only ever read. A page that asks for none gets the
            Soul Link one, as before modes. If the one asked for has not been published (the example is copied in by hand, tools/publish_example.py), the other is shown rather than nothing."""
            order = [EXAMPLE_SOLO_RUN, EXAMPLE_RUN] if mode == "nuzlocke" else [EXAMPLE_RUN, EXAMPLE_SOLO_RUN]
            for run_id in order:
                kept = shown.get(run_id)
                if kept and time.monotonic() - kept["at"] <= EXAMPLE_SECONDS:
                    return kept["data"]
                run = accounts.store.run_by_id(run_id)
                user = accounts.store.user(run["members"][0]) if run else None
                if run and user:
                    shown[run_id] = {"at": time.monotonic(), "data": views.read(Player(user, run), write=False)}
                    return shown[run_id]["data"]
            raise HTTPException(404, "The example run isn't set up yet.")

    # The helper: a program on the player's computer that reads the game from outside DeSmuME (tools/helper) --------
    # The player asks for a code on the site; the helper trades it for a token of its own and uploads with that instead of a cookie.

    @app.post("/api/helper/code")
    def helper_code(request: Request):
        require_own_page(request)
        return accounts.start_pairing(named_run(request))

    @app.post("/api/helper/pair")
    async def helper_pair(request: Request):
        # No one is signed in here: the code is the proof, and the limit on tries is by where they come from.
        code, name = await read_fields(request, "code", "name")
        return await run_in_threadpool(accounts.pair, code, name, client_source(request))

    @app.get("/api/helper/devices")
    def helper_devices(request: Request):
        return {"devices": accounts.devices(current_player(request))}

    @app.post("/api/helper/revoke")
    async def helper_revoke(request: Request):
        [device_id] = await read_fields(request, "id")
        require_own_page(request)
        player = await run_in_threadpool(current_player, request)
        await run_in_threadpool(accounts.revoke_device, player, device_id)
        return {}

    @app.get("/api/helper/me")
    def helper_me(request: Request):
        """Who a helper is uploading for, so it can say so (and so it learns at once if it has been removed)."""
        player = helper_player(request)
        if not player:
            raise HTTPException(401, "Pair this helper first.")
        others = [(accounts.store.user(member) or {}).get("name", "Player") for member in player.run["members"] if member != player.user["_id"]]
        return {"player": player.user["name"], "run": player.run["name"], "partner": others[0] if others else None}

    # Uploads, only ever to the player's own game -------------------------

    @app.post("/api/snapshot")
    async def post_snapshot(request: Request):
        # Read first (the size is capped). Replying with the body unread can reset
        # the connection before the sender sees why it was refused.
        body = await read_body(request)
        tracker, source = await run_in_threadpool(upload_target, request)
        content_id, age = report_fields(request.headers)
        if request.headers.get("content-encoding") == "gzip":
            body = decompress(body)
        try:
            text = body.decode("utf-8")
            json.loads(text)
        except (UnicodeDecodeError, ValueError, RecursionError):
            raise HTTPException(400, "Snapshot is not valid JSON.") from None
        return await run_in_threadpool(tracker.upload, text, content_id, age, source)

    @app.post("/api/position")
    async def post_position(request: Request):
        """The reader's small position file, forwarded by the page: {map, x, z, facing}. Kept in memory only."""
        body = await read_body(request, 256)
        tracker, source = upload_target(request)
        try:
            position = parse_position(json.loads(body))
        except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
            raise HTTPException(400, "Not a position.") from None
        # How long ago the game wrote it, which only the page that forwards it can know (from the file's own time).
        try:
            age = float(request.headers.get("x-position-age", "0"))
        except ValueError:
            age = 0.0
        tracker.set_position(position, age if age == age else 0.0, source)
        return {"ok": True}

    @app.post("/api/heartbeat")
    def post_heartbeat(request: Request):
        tracker, source = upload_target(request)
        return tracker.heartbeat(*report_fields(request.headers), source)

    helper_hash = HelperHash(helper_download, helper_fetch)

    @app.get("/api/helper/download")
    def helper_download_info():
        """Whether the helper can be downloaded yet, and what to check it against (HELPER_SHA256, or the small file beside the download). No sign-in is needed, as for the script's kit."""
        if not helper_download:
            return {"available": False}
        return {"available": True, "link": HELPER_PATH, "version": helper_download.version, "sha256": helper_hash.get()}

    @app.get(HELPER_PATH)
    def helper_download_file():
        if not helper_download:
            raise HTTPException(404, "The helper isn't published yet.")
        return RedirectResponse(helper_download.url, 302)

    # A player's own copy of a game's save ----------------------------------
    # So a second computer can continue the game (the page keeps it up to date, see web/src/emulator/cloud.ts). Only ever the signed-in player's own, by the browser's session: a helper's
    # token does not reach these. The save is kept gzipped, as it came, and sent back the same with `Content-Encoding: gzip`, which the browser undoes by itself.

    def save_owner(request: Request) -> str:
        player = accounts.player(request.cookies.get(session_cookie))
        if not player:
            raise HTTPException(401, "Sign in first.")
        return player.user["_id"]

    def game_file(rom: str) -> str:
        if not GAME_FILE_ID.match(rom):
            raise HTTPException(400, "Not a game.")
        return rom

    @app.get("/api/game-saves/{rom}")
    def get_game_save(rom: str, request: Request):
        found = accounts.store.game_save(save_owner(request), game_file(rom))
        if not found:
            raise HTTPException(404, "No save is kept for this game.")
        return Response(bytes(found["data"]), media_type="application/octet-stream", headers={
            "Content-Encoding": "gzip", "X-Modified": str(found["modified"]), "X-Browser": found["browser"]})

    @app.put("/api/game-saves/{rom}")
    async def put_game_save(rom: str, request: Request):
        # Read first (the size is capped), as for a snapshot.
        body = await read_body(request, MAX_GAME_SAVE_PACKED)
        require_own_page(request)
        user = await run_in_threadpool(save_owner, request)
        rom = game_file(rom)
        title, code, browser = (request.headers.get(name, "") for name in ("x-title", "x-code", "x-browser"))
        try:
            modified = int(request.headers.get("x-modified", ""))
        except ValueError:
            modified = 0
        # `modified` is the page's own clock in milliseconds (when the game's save was read): only checked to be a time.
        if not (0 < modified < (time.time() + 86400) * 1000 and GAME_CODE.match(code) and 1 <= len(browser) <= 64 and len(title) <= 40
                and title.isascii() and title.isprintable() and browser.isascii() and browser.isprintable()):
            raise HTTPException(400, "Missing save details.")
        raw = decompress(body, MAX_GAME_SAVE_BYTES, "Save")
        if len(raw) < MIN_GAME_SAVE_BYTES:
            raise HTTPException(400, "That does not look like a game's save.")
        kept = await run_in_threadpool(accounts.store.game_saves_for, user)
        if len(kept) >= MAX_GAME_SAVES and not any(one["rom"] == rom for one in kept):
            raise HTTPException(409, f"Your account keeps saves for {MAX_GAME_SAVES} games already. Delete one first.")
        await run_in_threadpool(accounts.store.put_game_save, {
            "_id": f"{user}:{rom}", "user_id": user, "rom": rom, "title": title, "code": code, "modified": modified, "size": len(raw),
            "browser": browser, "updated_at": datetime.now(timezone.utc), "data": body})
        return {}

    @app.delete("/api/game-saves/{rom}")
    def delete_game_save(rom: str, request: Request):
        require_own_page(request)
        accounts.store.delete_game_save(save_owner(request), game_file(rom))
        return {}

    # Only the script and its instructions, so no sign-in is needed.
    kit = build_kit()

    @app.get(f"/download/{KIT_FILENAME}")
    def download_kit():
        return Response(kit, media_type="application/zip", headers={
            "Content-Disposition": f'attachment; filename="{KIT_FILENAME}"'})

    app.mount("/", StaticFiles(directory=web_dir, html=True), name="web")
    return app
