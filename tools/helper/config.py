"""What the helper remembers between runs: the site's address and its own token (kept in the player's own profile folder, never in the program)."""

from __future__ import annotations

import json
import os
from pathlib import Path

DEFAULT_SERVER = "https://thesoullinktracker.com"


def config_path() -> Path:
    override = os.environ.get("SOULLINK_HELPER_CONFIG")
    if override:
        return Path(override)
    base = os.environ.get("APPDATA")
    return (Path(base) if base else Path.home() / ".config") / "SoulLinkTracker" / "helper.json"


def load(path: Path | None = None) -> dict:
    """{"server", "token", "player", "run"} as saved, or {} if this helper has not been paired."""
    try:
        data = json.loads((path or config_path()).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) and isinstance(data.get("token"), str) and isinstance(data.get("server"), str) else {}


def save(settings: dict, path: Path | None = None) -> Path:
    target = path or config_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(settings, indent=2), encoding="utf-8")
    temporary.replace(target)
    return target


def forget(path: Path | None = None) -> bool:
    try:
        (path or config_path()).unlink()
        return True
    except OSError:
        return False
