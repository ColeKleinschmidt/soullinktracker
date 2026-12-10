#!/usr/bin/env python3
"""Writes tools/data/item_ways.json: how to get the items the game's own data says nothing about (fossils, the rarer berries, mulch, the Safari Ball...), taken
from Bulbapedia's item pages for Platinum.

    .venv/Scripts/python -X utf8 tools/fetch_item_ways.py --database soullink_mock        every item with no source in that database's newest pack
    .venv/Scripts/python -X utf8 tools/fetch_item_ways.py --items "Root Fossil,Soul Dew"   just these

An item the pack gives no source for (nothing lying, sold, held by a wild Pokémon, traded for, evolving with it, or in `noSource`) has an item page that used to say
"Nothing in this game's data says where this item can be had". Bulbapedia's item pages have a table of where each game gives the item out; the row for Diamond,
Pearl and Platinum (or Platinum alone) is read, its wiki markup cleaned, and the item is put in one of two lists:

  `ways`        a place the game gives it out ("Underground (after obtaining the National Pokédex)", "Route 208 (Berry Master's house)");
  `unavailable` the row says only trade, an event or nothing (a Pokémon traded from another game can bring it; a giveaway ended): the builder turns it into a
                `noSource` note, so the page says it cannot be had in a normal run.

The text is Bulbapedia's own, cleaned, and is reviewed by eye: what it gets wrong or does not say is written by hand in tools/data/item_sources_<game>.json (`ways`
and `noSource` there win over this file). Pages are cached under tools/data/bulbapedia_cache (not committed); each is fetched once with a plain client name.
build_map_pack.py merges both into the pack (`pack.itemWays`, `pack.noSource`) and tools/update_trainers.py writes them to a database.

For another game, change GAME_ROWS (the games' tags in Bulbapedia's tables) and the name of the output.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

CACHE = ROOT / "tools" / "data" / "bulbapedia_cache"
OUT = ROOT / "tools" / "data" / "item_ways.json"
CLIENT = "soullink-tracker-data/1.0"
GAME = "platinum"
# The games' tags in Bulbapedia's availability tables that cover Platinum.
GAME_ROWS = {"DPPt", "Pt", "PtHGSS", "DPPtHGSS"}
# Items whose name is a disambiguation page.
PAGES = {"Black Belt": "Black Belt (item)", "Storage Key": "Storage Key (Sinnoh)"}
# Words that mean nobody hands it out in the game itself (a number is a price or a catch rate, "1.5×").
NOT_A_PLACE = re.compile(r"^(trade|event|n/a|none|—|-|[\d.]+×?)(\s*\((dp|d/p|pt|dppt) only\))?$", re.I)
# A place that is only in Diamond and Pearl is not Platinum's.
DP_ONLY = re.compile(r"\((dp|d/p|diamond and pearl) only\)", re.I)
# Item-evolution methods of the dex (see evolutionPill in web/src/preview/Pokedex.tsx).
ITEM_EVOLUTIONS = {6, 7, 16, 17, 18, 19}


def fetch(title: str) -> str:
    CACHE.mkdir(parents=True, exist_ok=True)
    file = CACHE / ("item_" + re.sub(r"[^A-Za-z0-9]+", "_", title) + ".txt")
    if file.exists() and file.stat().st_size > 100:
        return file.read_text(encoding="utf-8")
    url = "https://bulbapedia.bulbagarden.net/w/index.php?title=" + urllib.parse.quote(title.replace(" ", "_")) + "&action=raw"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": CLIENT}), timeout=40) as reply:
            text = reply.read().decode("utf-8")
    except (urllib.error.URLError, TimeoutError):
        return ""
    time.sleep(0.4)
    file.write_text(text, encoding="utf-8")
    return text


def clean(text: str) -> str:
    """Wiki markup to plain words: {{rt|208|Sinnoh}} is Route 208, [[a|b]] is b, <br> is a semicolon."""
    t = re.sub(r"\{\{rt\|(\d+)\|[^}]*\}\}", r"Route \1", text)
    t = re.sub(r"\{\{sup/4\|Pt\}\}", ", Platinum only", t)
    t = re.sub(r"\{\{sup/4\|([^}]*)\}\}", r" (\1 only)", t)
    t = re.sub(r"\{\{sup/\d\|([^}]*)\}\}", "", t)
    t = re.sub(r"\{\{DL\|[^|}]*\|[^|}]*\|([^}]*)\}\}", r"\1", t)
    t = re.sub(r"\{\{m\|([^}]*)\}\}", r"\1", t)
    t = re.sub(r"\{\{[^{}]*\}\}", "", t)
    t = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", t)
    t = re.sub(r"''+", "", t)
    t = re.sub(r"<br\s*/?>", "; ", t)
    t = re.sub(r"<[^>]+>", "", t)
    return re.sub(r"\s+", " ", t).replace(" ,", ",").strip(" ;")


def rows_of(wikitext: str) -> list[list[str]]:
    """The cells of every row of the availability table that covers this game (the game's tag first column is left out); language lines ("fr=...") are dropped."""
    found = []
    # Only the table of where the item is given out ("ItemAvailability"), not the one before it (where a fossil is brought back to life).
    wikitext = wikitext[max(wikitext.find("ItemAvailability"), 0):]
    for chunk in re.split(r"\n\|-+\s*\n", wikitext):
        lines = chunk.strip().split("\n")
        if not lines or not lines[0].lstrip().startswith("|"):
            continue
        tag = re.search(r"\{\{gameabbrev4\|([^}|]+)\}\}", lines[0])
        if not tag or tag.group(1) not in GAME_ROWS:
            continue
        raw = [line.lstrip()[1:].strip() for line in lines[1:] if line.lstrip().startswith("|") and not line.lstrip().startswith("|}")]
        # A cell in italics is a way round (a Pokémon traded or sent through Pal Park that holds it), not a place the game gives it out: marked with "~".
        cells = [("~" if cell.startswith("''") and cell.endswith("''") else "") + clean(cell) for cell in raw]
        cells = [c for c in cells if c.strip("~") and not re.match(r"^~?[a-z]{2}=", c)]
        if cells:
            found.append(cells)
    return found


def ways_of(name: str) -> tuple[str, str]:
    """(kind, text): `ways` with where it is given out, `unavailable` with what Bulbapedia says instead (trade, event, nothing)."""
    wikitext = fetch(PAGES.get(name, name))
    parts: list[str] = []
    for cells in rows_of(wikitext):
        for cell in cells:
            for piece in re.split(r";\s*", cell):
                if piece and piece not in parts and not DP_ONLY.search(piece):
                    parts.append(piece)
    places = [p for p in parts if not p.startswith("~") and not NOT_A_PLACE.match(p) and "pal park" not in p.lower()]
    if places:
        return "ways", "; ".join(places)
    return "unavailable", sentence([p.lstrip("~") for p in parts])


def sentence(parts: list[str]) -> str:
    """Why an item cannot be had in Platinum itself, from what is left of its row (only trade, an event, a transfer, or nothing)."""
    words = " ".join(parts).lower()
    event, trade, pal_park = "event" in words, "trade" in words, "pal park" in words
    if event and trade:
        return "Platinum never gives it out: it came from event giveaways that are over, and a Pokémon traded from another game can hold it (Bulbapedia)."
    if event:
        return "An event item: it came from a giveaway that is over (Bulbapedia)."
    if trade or pal_park:
        return "Platinum never gives it out: it can only come from another game, on a Pokémon that is traded or sent through Pal Park holding it (Bulbapedia)."
    return "Bulbapedia lists no way to get it in Platinum."


def newest_pack(database: str) -> dict:
    from tracker.config import setting
    from tracker.storage import MongoStore

    store = MongoStore(setting("MONGODB_URI"), database)
    pack = (store.client[database]["map_packs"].find_one({"game": GAME}, sort=[("published", -1)]) or {}).get("pack", {})
    store.close()
    return pack


def without_source(pack: dict) -> list[str]:
    """The names of the items whose page would say "Nothing in this game's data says where this item can be had" (the checks of ItemSheet.tsx)."""
    dex = pack["dex"]
    sold = {item for item, _ in dex["shops"]["common"]}
    for one in dex["shops"]["special"]:
        sold.update(one["items"])
    lying = {row[3] for row in pack["items"]}
    held = {item for one in dex["species"].values() for item in one["items"] if item}
    traded = {s["held"] for a in pack["areas"] for s in (a.get("special") or []) if s.get("kind") == "Trade" and s.get("held")}
    evolving = {param for one in dex["species"].values() for method, param, _ in one["evolves"] if method in ITEM_EVOLUTIONS}
    no_source = {int(k) for k in pack.get("noSource", {})}
    known = sold | lying | held | traded | evolving | no_source
    # TMs and HMs have a page of their own about the move; the numbers are Generation IV's (328 to 427).
    return [name for number, name in sorted((int(k), v) for k, v in dex["items"].items()) if not 328 <= number <= 427 and number not in known and name]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--database", help="a database whose newest pack says which items have no source")
    parser.add_argument("--items", help="item names, separated by commas, instead of asking a database")
    args = parser.parse_args()
    if args.items:
        names = [one.strip() for one in args.items.split(",") if one.strip()]
    elif args.database:
        names = without_source(newest_pack(args.database))
    else:
        raise SystemExit("Name a database (--database) or some items (--items).")
    ways: dict[str, str] = {}
    unavailable: dict[str, str] = {}
    for name in names:
        kind, text = ways_of(name)
        (ways if kind == "ways" else unavailable)[name] = text
        print(f"{name}: {kind}: {text}")
    OUT.write_text(json.dumps({"ways": ways, "unavailable": unavailable}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(ways)} with a way, {len(unavailable)} that cannot be had; written to {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
