#!/usr/bin/env python3
"""What each ability does, in numbers, as it worked in Generation 4, and what the Platinum game itself says about it:
tracker/data/gen4_abilities.json, {ability number: {"effect": ..., "game": ...}}.

    .venv/Scripts/python -X utf8 tools/fetch_ability_text.py

The game's own ability text is vague ("Powers up Grass-type moves in a pinch"). Players of hard ROM hacks
want the numbers (1.5x damage at 1/3 HP or less), so the Pokémon pages show PokeAPI's short effects, using its
change log for abilities that worked differently before Generation 5 (version groups after 10 are Generation 5 on).
A hack that changes an ability keeps the game's own text as well; this file only describes the vanilla ability.
`game` is Platinum's own text, so build_dex.py can tell when a hack has reworded an ability (only then is the game's text
worth showing beside the numbers).
"""

from __future__ import annotations

import csv
import io
import json
import re
import urllib.request
from pathlib import Path

BASE = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/"
OUT = Path(__file__).resolve().parent.parent / "tracker" / "data" / "gen4_abilities.json"
HEADERS = {"User-Agent": "pokemon-data-fetch/1.0"}
ENGLISH = "9"
PLATINUM = "9"  # the version group number


def rows(name: str) -> list[dict[str, str]]:
    with urllib.request.urlopen(urllib.request.Request(BASE + name + ".csv", headers=HEADERS), timeout=30) as reply:
        return list(csv.DictReader(io.StringIO(reply.read().decode("utf-8"))))


def brief(text: str, limit: int = 140) -> str:
    """The first sentence, and the next ones while the whole stays short. PokeAPI's long entries run to a paragraph of
    corner cases (Synchronize in the overworld, Color Change in Colosseum) that a player picking a Pokémon doesn't need."""
    kept = ""
    for sentence in re.split(r"(?<=[.!?])\s+(?=[A-Z])", text):
        if kept and len(kept) + len(sentence) + 1 > limit:
            break
        kept = f"{kept} {sentence}".strip()
    return kept


def main() -> None:
    now = {r["ability_id"]: " ".join(r["short_effect"].split()) for r in rows("ability_prose") if r["local_language_id"] == ENGLISH}
    # A change log row says what an ability did *before* the version group it names.
    older = {r["ability_changelog_id"]: " ".join(r["effect"].split()) for r in rows("ability_changelog_prose") if r["local_language_id"] == ENGLISH}
    then: dict[str, tuple[int, str]] = {}
    for r in rows("ability_changelog"):
        group = int(r["changed_in_version_group_id"])
        if group > 10 and r["id"] in older and (r["ability_id"] not in then or group < then[r["ability_id"]][0]):
            then[r["ability_id"]] = (group, older[r["id"]])
    game = {r["ability_id"]: " ".join(r["flavor_text"].split()) for r in rows("ability_flavor_text")
            if r["language_id"] == ENGLISH and r["version_group_id"] == PLATINUM}
    result = {number: {"effect": brief(then[number][1] if number in then else text), "game": game.get(number, "")}
              for number, text in now.items() if int(number) <= 123}
    OUT.write_text(json.dumps(result, indent=1, ensure_ascii=False, sort_keys=True), encoding="utf-8")
    print(f"{len(result)} abilities, {len(then)} of them as they were in Generation 4 -> {OUT}")


if __name__ == "__main__":
    main()
