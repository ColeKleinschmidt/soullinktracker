#!/usr/bin/env python3
"""Check that the links in a Markdown file still open.

    .venv/Scripts/python -X utf8 tools/check_links.py .claude/skills/add-game/reference/13-sources.md

Prints the status of each link. 200 is fine. 403 usually means the site refuses scripts but opens in
a browser (The Spriters Resource, RomHacking.net). 404 means the link is gone: fix or remove it.
"""

from __future__ import annotations

import concurrent.futures
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; reference-link-check)"}


def check(url: str) -> tuple[str, object]:
    for method in ("HEAD", "GET"):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS, method=method), timeout=25) as reply:
                return url, reply.status
        except urllib.error.HTTPError as error:
            if method == "HEAD" and error.code in (400, 403, 405, 501):
                continue
            return url, error.code
        except Exception as error:  # a timeout or a refused connection
            if method == "GET":
                return url, type(error).__name__
    return url, "?"


def links(text: str) -> list[str]:
    """Every http(s) link: Markdown links (their address may hold balanced parentheses, as Bulbapedia titles do)
    and bare addresses. Templates such as <owner> are skipped."""
    found = []
    for start in (m.start() for m in re.finditer(r"https?://", text)):
        depth, end = 0, start
        while end < len(text):
            char = text[end]
            if char.isspace() or char in "`\"'<>[]":
                break
            if char == "(":
                depth += 1
            elif char == ")":
                if depth == 0:
                    break
                depth -= 1
            end += 1
        url = text[start:end].rstrip(".,;:")
        if text[end:end + 1] not in ("<", "{") and "{" not in url:
            found.append(url)
    return found


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    text = Path(sys.argv[1]).read_text(encoding="utf-8")
    urls = sorted(set(links(text)))
    with concurrent.futures.ThreadPoolExecutor(12) as pool:
        results = list(pool.map(check, urls))
    for url, status in sorted(results, key=lambda r: (str(r[1]) == "200", str(r[1]), r[0])):
        print(status, url)
    bad = [u for u, s in results if s not in (200, 403)]
    print(f"\n{len(results)} links, {len(bad)} that do not open.")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
