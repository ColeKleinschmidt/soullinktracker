"""What a run can be: its mode (how many play it, and so what it keeps) and its game (which of the DS games the site can read).

A mode is a way of playing a challenge. Two exist: a Nuzlocke on your own, and a Soul Link, which is a Nuzlocke for two. Another kind of challenge run is
one more entry in MODES (and the pages that draw it). A run made before modes existed has none stored, and is a Soul Link, which is all that could be made.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

GAMES_FILE = Path(__file__).resolve().parent / "data" / "games.json"

# `players` is how many may be in a run of that mode; a mode with one player has no partner, no invite and nothing that is linked.
MODES: dict[str, dict] = {
    "nuzlocke": {"title": "Nuzlocke", "players": 1},
    "soullink": {"title": "Soul Link", "players": 2},
}
DEFAULT_MODE = "soullink"
DEFAULT_GAME = "platinum"


def mode_of(run: dict) -> str:
    """A run's mode. A run with none stored (made before modes) is a Soul Link."""
    mode = run.get("mode")
    return mode if mode in MODES else DEFAULT_MODE


def max_players(run: dict) -> int:
    return MODES[mode_of(run)]["players"]


@lru_cache(maxsize=1)
def catalogue() -> dict:
    return json.loads(GAMES_FILE.read_text(encoding="utf-8"))


def playable_games() -> list[str]:
    """The ids of the games a run may be made on."""
    return [one["id"] for one in catalogue()["games"] if one["status"] == "playable"]
