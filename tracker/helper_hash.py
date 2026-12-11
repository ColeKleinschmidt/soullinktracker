"""The helper program's hash for the Connect screen to show, so the owner does not copy it by hand.

The helper's installer is a 22 MB file kept on a release page (HELPER_URL). `tools/helper/build.py` writes its SHA-256 to a small file beside it,
`SoulLinkHelperSetup.exe.sha256`, and the owner attaches both to the release; the site reads that small file (never the installer) and passes the hash on. A hash typed into HELPER_SHA256 is used instead, if set:
it comes from a different place than the release, so it also catches a release that was tampered with.
"""

from __future__ import annotations

import http.client
import re
import threading
import time
import urllib.error
import urllib.request
from typing import Callable
from urllib.parse import urlsplit, urlunsplit

from .config import HelperDownload

FOUND_SECONDS = 600  # a rebuilt file at the same address shows its new hash within this long
MISSED_SECONDS = 60  # when the small file could not be read, try again after this long
HASH = re.compile(r"(?<![0-9a-fA-F])[0-9a-fA-F]{64}(?![0-9a-fA-F])")


def hash_file_url(url: str) -> str:
    """The small file beside the helper: the same address with .sha256 on the end."""
    parts = urlsplit(url)
    return urlunsplit(parts._replace(path=parts.path + ".sha256", query="", fragment=""))


def parse_hash(text: str) -> str:
    """The first SHA-256 in the text (a bare hash, or `sha256sum`'s `hash *name`), in lower case; empty if there is none."""
    found = HASH.search(text)
    return found.group(0).lower() if found else ""


class _HttpsOnly(urllib.request.HTTPRedirectHandler):
    """Release pages hand files on to another address; it must still be https."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urlsplit(newurl).scheme != "https":
            raise urllib.error.HTTPError(newurl, code, "redirected away from https", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_text(url: str, timeout: float = 5) -> str | None:
    """The first 2 KB of the file at an https address, or None if it could not be read."""
    opener = urllib.request.build_opener(_HttpsOnly)
    try:
        with opener.open(urllib.request.Request(url, headers={"User-Agent": "soullink-tracker"}), timeout=timeout) as reply:
            return reply.read(2048).decode("ascii", "ignore")
    except (OSError, ValueError, http.client.HTTPException):
        return None


class HelperHash:
    """What the site says the helper's hash is: HELPER_SHA256 if it was set, else read from the small file beside the download, remembered for a while."""

    def __init__(self, download: HelperDownload | None, fetch: Callable[[str], str | None] = fetch_text,
                 clock: Callable[[], float] = time.monotonic):
        self.download = download
        self.fetch = fetch
        self.clock = clock
        self.lock = threading.Lock()
        self.value = ""
        self.refresh_at = 0.0

    def get(self) -> str:
        if not self.download:
            return ""
        if self.download.sha256:
            return self.download.sha256
        with self.lock:  # a burst of page loads makes one request, not many
            now = self.clock()
            if now >= self.refresh_at:
                text = self.fetch(hash_file_url(self.download.url))
                if text is None:
                    self.refresh_at = now + MISSED_SECONDS  # keeps what it last knew
                else:
                    self.value = parse_hash(text)
                    self.refresh_at = now + FOUND_SECONDS
            return self.value
