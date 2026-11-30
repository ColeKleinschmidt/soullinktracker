"""The web app: serves the dashboard and receives snapshots.

There is no sign-in yet, so it must only be run on 127.0.0.1.
"""

from __future__ import annotations

import json
import zlib
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .service import TrackerService
from .storage import StorageError

WEB_DIR = Path(__file__).resolve().parent / "web"
LOCAL_HOSTS = ["127.0.0.1", "localhost"]

# A real snapshot is about 150 KB.
MAX_SENT_BYTES = 256 * 1024
MAX_SNAPSHOT_BYTES = 256 * 1024

SECURITY_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; img-src 'self' https://raw.githubusercontent.com; "
        "frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    ),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}


def require_own_page(request: Request) -> None:
    """Stop other websites from sending data to this server.

    Browsers only let another site add this header after asking permission,
    which this server never gives.
    """
    if request.headers.get("x-soul-link") != "1":
        raise HTTPException(403, "Missing request header.")
    origin = request.headers.get("origin")
    if origin and origin != f"{request.url.scheme}://{request.headers.get('host')}":
        raise HTTPException(403, "Wrong origin.")


async def read_body(request: Request) -> bytes:
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_SENT_BYTES:
            raise HTTPException(413, "Upload is too large.")
    return bytes(body)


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


def create_app(service: TrackerService, allowed_hosts: list[str] | None = None) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    # Rejecting other host names stops DNS rebinding attacks.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts or LOCAL_HOSTS)

    @app.middleware("http")
    async def add_security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.update(SECURITY_HEADERS)
        return response

    @app.exception_handler(StorageError)
    async def storage_failed(_request: Request, error: StorageError):
        return JSONResponse({"detail": str(error)}, status_code=503)

    @app.get("/api/state")
    def get_state():
        return service.state()

    @app.post("/api/snapshot")
    async def post_snapshot(request: Request):
        # Read first (the size is capped). Replying with the body unread can reset
        # the connection before the sender sees why it was refused.
        body = await read_body(request)
        require_own_page(request)
        content_id, age = report_fields(request.headers)
        if request.headers.get("content-encoding") == "gzip":
            body = decompress(body)
        try:
            text = body.decode("utf-8")
            json.loads(text)
        except (UnicodeDecodeError, ValueError, RecursionError):
            raise HTTPException(400, "Snapshot is not valid JSON.") from None
        return await run_in_threadpool(service.upload, text, content_id, age)

    @app.post("/api/heartbeat")
    def post_heartbeat(request: Request):
        require_own_page(request)
        return service.heartbeat(*report_fields(request.headers))

    app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
    return app
