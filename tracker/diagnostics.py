"""Keeps the raw bytes of slots that failed to decode, on this computer only."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

LOG_FILE = Path(__file__).resolve().parent.parent / "runtime" / "unreadable.jsonl"
MAX_LOG_BYTES = 200_000


def log_failures(failures: list[dict], path: Path = LOG_FILE) -> None:
    """Append failures. Never raises: diagnostics must not stop tracking."""
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists() and path.stat().st_size >= MAX_LOG_BYTES:
            return
        stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
        with path.open("a", encoding="utf-8") as log:
            for failure in failures:
                log.write(json.dumps({"time": stamp, **failure}) + "\n")
    except OSError:
        pass
