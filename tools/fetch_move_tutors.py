#!/usr/bin/env python3
"""Writes tools/data/move_tutors_platinum.json: the moves each of Platinum's three Shard move tutors teaches, and the Shards it costs.

    .venv/Scripts/python tools/fetch_move_tutors.py

The list is the pret/pokeplatinum decompilation's res/pokemon/move_tutors.json (the table the game's own overlay holds: each move, its cost in red, blue,
yellow and green Shards, and the tutor who teaches it). The map pack builder puts each tutor's moves on the person that stands where the game's scripts
put that tutor (tools/map_people.py). The file is public and fetched once; the request carries only a plain client name.
"""

from __future__ import annotations

import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
URL = "https://raw.githubusercontent.com/pret/pokeplatinum/main/res/pokemon/move_tutors.json"
OUT = ROOT / "tools" / "data" / "move_tutors_platinum.json"
PLACES = {"TUTOR_LOCATION_ROUTE_212": "Route 212", "TUTOR_LOCATION_SURVIVAL_AREA": "Survival Area", "TUTOR_LOCATION_SNOWPOINT_CITY": "Snowpoint City"}


def main() -> int:
    request = urllib.request.Request(URL, headers={"User-Agent": "soullink-tracker-data/1.0"})
    with urllib.request.urlopen(request, timeout=60) as reply:
        rows = json.loads(reply.read().decode("utf-8"))
    found: dict[str, list] = {place: [] for place in PLACES.values()}
    for row in rows:
        place = PLACES.get(row["location"])
        if place is None:
            print(f"A tutor place this tool does not know: {row['location']}", file=sys.stderr)
            return 1
        found[place].append([row["move"].removeprefix("MOVE_"), row["redCost"], row["blueCost"], row["yellowCost"], row["greenCost"]])
    about = "Each Shard tutor's moves: [the game's name for the move, red, blue, yellow and green Shards]. Written by tools/fetch_move_tutors.py."
    # One move to a line, so the file reads (and differs) the way the table does.
    body = ",\n".join(f" {json.dumps(place)}: [\n" + ",\n".join(f"  {json.dumps(move)}" for move in moves) + "\n ]" for place, moves in found.items())
    OUT.write_text(f'{{\n "_about": {json.dumps(about)},\n{body}\n}}\n', encoding="utf-8", newline="\r\n")
    print(f"{sum(len(moves) for moves in found.values())} moves of {len(found)} tutors written to {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
