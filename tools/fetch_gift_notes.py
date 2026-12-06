#!/usr/bin/env python3
"""Writes tools/data/gift_notes.json: a line of text for each gift and egg Pokémon on the map ("The man in the house directly behind the
Pokémon Center will offer the player a Porygon that he found"), taken from the "Gift Pokémon" and egg sections of Bulbapedia's pages for the
places in Platinum.

    .venv/Scripts/python tools/fetch_gift_notes.py --database soullink_mock

Reads the newest map pack of the database to know which gifts there are and where, fetches each place's Bulbapedia page (cached under
tools/data/bulbapedia_cache, as for the item notes), and keeps a sentence only when it names the Pokémon and is not about the Diamond and
Pearl games alone. Nothing is guessed: a gift with no matching sentence has no note. The result is merged into the pack by
build_map_pack.py and tools/update_trainers.py (`special[].note`).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import fetch_item_notes as wiki  # noqa: E402
from tracker.config import setting  # noqa: E402
from tracker.storage import MongoStore  # noqa: E402

OUT = ROOT / "tools" / "data" / "gift_notes.json"
MAX_NOTE = 220

# Places whose Bulbapedia page has another name.
PAGES = {
    "Mining Museum": ["Oreburgh Mining Museum", "Oreburgh City"],
    "Route 201": ["Sinnoh Route 201", "Twinleaf Town", "Sandgem Town"],
}


def sections(text: str):
    """(heading, body) for each heading of the page, the body running to the next heading."""
    marks = list(re.finditer(r"^(={2,5})\s*([^=\n]+?)\s*\1\s*$", text, re.M))
    for i, mark in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        yield mark.group(2), text[mark.end():end]


def sentences(body: str) -> list[str]:
    body = re.sub(r"\{\|.*?\|\}", " ", body, flags=re.S)  # tables
    body = re.sub(r"\{\{catch/.*?\}\}", " ", body, flags=re.S | re.I)
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z{\[])", body.replace("\n", " "))
    return [part.strip() for part in parts if part.strip()]


def about_platinum(raw: str) -> bool:
    """Not a sentence about Diamond and Pearl alone."""
    if re.search(r"Platinum", raw):
        return True
    return not re.search(r"Diamond|Pearl|\{\{DP\}\}|BDSP|Brilliant|Shining", raw)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--database", default="soullink_mock")
    args = parser.parse_args()
    store = MongoStore(setting("MONGODB_URI"), args.database)
    pack = store.client[args.database]["map_packs"].find_one({"game": "platinum"}, sort=[("published", -1)])["pack"]
    store.close()

    notes: dict[str, str] = {}
    missing: list[str] = []
    for area in pack["areas"]:
        for special in area.get("special", []):
            if special["kind"] not in ("Gift", "Egg"):
                continue
            name = pack["species"][str(special["species"])][0]
            found = None
            pages = PAGES.get(area["name"]) or wiki.pages_for(area["name"])
            texts = [(page, wiki.fetch(page)) for page in pages]
            for _, text in texts:
                if not text or found:
                    continue
                # The Platinum row of the page's table of Pokémon often says it in a few words: |Egg|1|all={{tt|One|Gift from Riley after ...}}.
                for entry in re.finditer(r"\{\{catch/entry4\|\d+\|" + re.escape(name) + r"\|[^|]*\|[^|]*\|yes\|(?:Gift|Egg)\|[^|]*\|.*?\}\}\s*$", text, re.I | re.M):
                    tip = re.search(r"\{\{tt\|One\|([^}|]+)\}\}", entry.group(0))
                    if tip:
                        found = tip.group(1)
                        break
            for _, text in texts:
                if not text or found:
                    continue
                for heading, body in sections(text):
                    if not re.search(r"gift|egg|fossil|starter", heading, re.I):
                        continue
                    for sentence in sentences(body):
                        if re.search(rf"\b{re.escape(name)}\b", sentence, re.I) and about_platinum(sentence):
                            found = sentence
                            break
                    if found:
                        break
            for _, text in texts:
                if not text or found:
                    continue
                for _, body in sections(text):
                    for sentence in sentences(body):
                        if re.search(rf"\b{re.escape(name)}\b", sentence, re.I) and re.search(r"give|offer|present|gift|hand over|receive", sentence, re.I) and about_platinum(sentence):
                            found = sentence
                            break
                    if found:
                        break
            # Fossils are revived by the man at the Mining Museum's desk; the page says so once for all of them.
            if not found and any(c.startswith("item-") and c.endswith("fossil") or c == "item-old-amber" for c in special["conditions"]):
                for _, text in texts:
                    hit = re.search(r"[^.]*man at the front desk that will revive[^.]*\.", text or "")
                    if hit:
                        found = hit.group(0)
                        break
            if found:
                note = wiki.plain(found)
                note = re.sub(r"^In\s*,\s*", "", note)
                note = re.sub(r"^In (the )?(Platinum|Pokémon Platinum)( version)?,?\s+", "", note)
                note = note[:1].upper() + note[1:]
                notes[f"{area['id']}:{special['species']}"] = note[:MAX_NOTE].rstrip(" ,;")
                print(f"  {area['name']:18} {name:11} {notes[f'{area['id']}:{special['species']}']}")
            else:
                missing.append(f"{area['name']}: {name}")
    manual = ROOT / "tools" / "data" / "gift_notes_manual.json"
    if manual.exists():
        notes.update({k: v for k, v in json.loads(manual.read_text(encoding="utf-8")).items() if not k.startswith("_")})
    OUT.write_text(json.dumps(dict(sorted(notes.items())), indent=0, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\n{len(notes)} notes -> {OUT}\nNo note for: {', '.join(missing) or 'none'}")


if __name__ == "__main__":
    main()
