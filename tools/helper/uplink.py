"""Talking to the site: pairing, and the uploads (what the page's background worker does today, from lib/sync.ts and lib/position.ts).

Uploads carry the helper's token (`Authorization: Bearer`) instead of a browser's cookie and page headers; the bodies and the other headers are the page's, so
the server's snapshot code is the same for both.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from dataclasses import dataclass
from typing import Callable

from . import __version__

REQUEST_TIMEOUT_SECONDS = 15
# As in web/src/lib/sync.ts.
MIN_UPLOAD_GAP_SECONDS = 1.0
HEARTBEAT_SECONDS = 5.0
FRESH_SECONDS = 15.0
# What a heartbeat says before any game has been read: an id no snapshot has, and an age far past what the server accepts as a live game.
NOTHING_READ_ID = "none"
NOTHING_READ_AGE_SECONDS = 3600.0
# As in web/src/lib/position.ts: the most positions waiting to be sent; the oldest are dropped (a newer one says more).
POSITION_BACKLOG = 8


class UplinkError(Exception):
    """The server said no, or could not be reached. `status` is 0 when it could not be reached."""

    def __init__(self, message: str, status: int = 0) -> None:
        super().__init__(message)
        self.status = status


class Unpaired(UplinkError):
    """The server does not know this helper's token (removed in Settings, or the player left the run)."""


def normalise(server: str) -> str:
    server = server.strip().rstrip("/")
    if not server.startswith(("http://", "https://")):
        raise ValueError("The address of the site must start with https:// (or http:// for a test copy on this computer).")
    return server


def _post(url: str, body: bytes, headers: dict[str, str], timeout: float = REQUEST_TIMEOUT_SECONDS) -> dict:
    request = urllib.request.Request(url, data=body, headers={"User-Agent": f"SoulLinkHelper/{__version__}", **headers}, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as error:
        try:
            detail = json.loads(error.read()).get("detail") or ""
        except (ValueError, AttributeError):
            detail = ""
        message = detail if isinstance(detail, str) and detail else f"The site refused it ({error.code})."
        raise (Unpaired if error.code == 401 else UplinkError)(message, error.code) from None
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise UplinkError("Cannot reach the site. Retrying.") from None


def pair(server: str, code: str, name: str) -> dict:
    """Trades the code the site showed for this helper's token: {"token", "player", "run"}. Nothing else is needed to upload."""
    body = json.dumps({"code": code, "name": name}).encode()
    return _post(normalise(server) + "/api/helper/pair", body, {"Content-Type": "application/json"})


class Uplink:
    def __init__(self, server: str, token: str, post: Callable[..., dict] = _post) -> None:
        self.server = normalise(server)
        self._token = token
        self._post = post

    def _headers(self, **extra: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._token}", **extra}

    def snapshot(self, text: str, content_id: str, age: float) -> dict:
        headers = self._headers(**{"Content-Type": "application/json", "Content-Encoding": "gzip", "X-Content-Id": content_id, "X-Snapshot-Age": f"{age:.1f}"})
        return self._post(self.server + "/api/snapshot", gzip.compress(text.encode()), headers)

    def heartbeat(self, content_id: str, age: float) -> dict:
        return self._post(self.server + "/api/heartbeat", b"", self._headers(**{"X-Content-Id": content_id, "X-Snapshot-Age": f"{age:.1f}"}))

    def position(self, text: str, age: float) -> dict:
        return self._post(self.server + "/api/position", text.encode(), self._headers(**{"Content-Type": "application/json", "X-Position-Age": f"{age:.3f}"}), 5)

    def me(self) -> dict:
        request = urllib.request.Request(self.server + "/api/helper/me", headers={"User-Agent": f"SoulLinkHelper/{__version__}", **self._headers()})
        try:
            with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                return json.loads(response.read())
        except urllib.error.HTTPError as error:
            raise (Unpaired if error.code == 401 else UplinkError)(f"The site refused it ({error.code}).", error.code) from None
        except (urllib.error.URLError, OSError, ValueError):
            raise UplinkError("Cannot reach the site. Retrying.") from None


def content_id(text: str) -> str:
    """A short name for what a snapshot says, ignoring its sequence number (which changes every second), as the page does."""
    content = json.loads(text)
    content.pop("sequence", None)
    return hashlib.sha256(json.dumps(content, separators=(",", ":")).encode()).hexdigest()


@dataclass
class Latest:
    text: str
    id: str
    read_at: float


class Sync:
    """Decides what to send and when, as web/src/lib/sync.ts does: a snapshot when it changed, else a small heartbeat every few seconds."""

    def __init__(self, uplink: Uplink, clock: Callable[[], float] = time.monotonic) -> None:
        self.uplink = uplink
        self._clock = clock
        self.latest: Latest | None = None
        self.acknowledged: str | None = None
        self.last_upload_at = -float("inf")
        self.last_contact_at = -float("inf")
        self.problem: str | None = None

    def observe(self, text: str) -> None:
        """A reading of the game just taken."""
        self.latest = Latest(text, content_id(text), self._clock())

    def _request(self, send: Callable[[], dict]) -> dict | None:
        self.last_contact_at = self._clock()
        try:
            reply = send()
        except Unpaired:
            raise
        except UplinkError as error:
            self.problem = str(error)
            return None
        self.problem = None
        return reply

    def tick(self) -> None:
        now = self._clock()
        if not self.latest:
            # Nothing read yet (DeSmuME is not open, or no game is found): still tell the site the helper is running, and that it has no game to read, so the
            # page says "can't read your game" and not "lost contact with the helper".
            if now - self.last_contact_at >= HEARTBEAT_SECONDS:
                self._request(lambda: self.uplink.heartbeat(NOTHING_READ_ID, NOTHING_READ_AGE_SECONDS))
            return
        current = self.latest
        age = max(0.0, now - current.read_at)
        if age <= FRESH_SECONDS and current.id != self.acknowledged and now - self.last_upload_at >= MIN_UPLOAD_GAP_SECONDS:
            self.last_upload_at = now
            reply = self._request(lambda: self.uplink.snapshot(current.text, current.id, age))
            if reply and reply.get("accepted"):
                self.acknowledged = current.id
        elif now - self.last_contact_at >= HEARTBEAT_SECONDS:
            reply = self._request(lambda: self.uplink.heartbeat(current.id, age))
            # For example, the server restarted and no longer has our data.
            if reply and reply.get("resend"):
                self.acknowledged = None


class PositionSender:
    """Sends positions from a thread of its own, so a slow request never holds up the reading. Each goes with how long ago it was read."""

    def __init__(self, uplink: Uplink, clock: Callable[[], float] = time.monotonic) -> None:
        self.uplink = uplink
        self._clock = clock
        self._queue: deque[tuple[str, float]] = deque(maxlen=POSITION_BACKLOG)
        self._wake = threading.Event()
        self._stop = False
        self.unpaired = False
        self._thread = threading.Thread(target=self._run, name="positions", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop = True
        self._wake.set()

    def add(self, text: str) -> None:
        self._queue.append((text, self._clock()))
        self._wake.set()

    def flush(self) -> None:
        """Sends everything waiting (the thread's work, also called directly in tests)."""
        while self._queue:
            text, read_at = self._queue.popleft()
            try:
                self.uplink.position(text, max(0.0, self._clock() - read_at))
            except Unpaired:
                self.unpaired = True
            except UplinkError:
                pass  # the next position replaces this one

    def _run(self) -> None:
        while not self._stop:
            self._wake.wait(1.0)
            self._wake.clear()
            self.flush()
