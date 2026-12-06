#!/usr/bin/env python3
"""Writes tools/data/item_notes.json: a line of text for items that need one ("Obtained from Professor Rowan after leaving his
Research Lab"), taken from Bulbapedia's item lists for Platinum, for the map's items (ground, hidden and handed over).

    .venv/Scripts/python tools/fetch_item_notes.py --database soullink_mock

It reads the newest map pack of the database to know which items exist where, fetches each area's Bulbapedia page (cached under
tools/data/bulbapedia_cache, which is not committed), and keeps a note only when the match is certain: the page lists exactly one
such item and the pack has exactly one such item in that area (or, for an item someone hands over, only one page in the whole
wiki lists it). Notes are never guessed. The result is merged into the pack by build_map_pack.py (`pack.itemNotes`) and by
tools/update_trainers.py.

Bulbapedia is the project's oracle for items (docs/games/platinum.md); each page is fetched once with a plain client name.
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

from tracker.config import setting  # noqa: E402
from tracker.storage import MongoStore  # noqa: E402

CACHE = ROOT / "tools" / "data" / "bulbapedia_cache"
OUT = ROOT / "tools" / "data" / "item_notes.json"
API = "https://bulbapedia.bulbagarden.net/w/api.php"
CLIENT = "soullink-tracker-data/1.0"
MAX_NOTE = 150

# Areas whose page has another name.
PAGES = {
    "Mt. Coronet": ["Mt. Coronet"], "Trainers' School": ["Jubilife City"], "Cycle Shop": ["Cycle Shop", "Eterna City"],
    "Veilstone Store": ["Veilstone City"], "Game Corner": ["Veilstone City"], "Contest Hall": ["Hearthome City"],
    "Flower Shop": ["Floaroma Town"], "T.G. Eterna Bldg": ["Eterna City"], "Pokémon Mansion": ["Pokémon Mansion"],
    "Valor Lakefront": ["Valor Lakefront"], "Grand Lake": ["Sinnoh Route 213", "Lake Valor"],
}


def pages_for(area: str) -> list[str]:
    if area in PAGES:
        return PAGES[area]
    if re.fullmatch(r"Route \d+", area):
        return ["Sinnoh " + area]
    return [area]


def fetch(page: str) -> str | None:
    CACHE.mkdir(parents=True, exist_ok=True)
    file = CACHE / (re.sub(r"[^A-Za-z0-9]+", "_", page) + ".txt")
    if file.exists():
        return file.read_text(encoding="utf-8") or None
    url = f"{API}?action=parse&page={urllib.parse.quote(page.replace(' ', '_'))}&prop=wikitext&format=json&formatversion=2&redirects=1"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": CLIENT}), timeout=40) as reply:
            data = json.load(reply)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        return None
    time.sleep(0.4)
    text = data.get("parse", {}).get("wikitext") or ""
    file.write_text(text, encoding="utf-8")
    return text or None


def squash(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def split_top(text: str, bar: str = "|") -> list[str]:
    """Splits on the bar, but not inside {{ }} or [[ ]]."""
    parts, depth, current, i = [], 0, "", 0
    while i < len(text):
        two = text[i:i + 2]
        if two in ("{{", "[["):
            depth += 1
            current += two
            i += 2
        elif two in ("}}", "]]"):
            depth -= 1
            current += two
            i += 2
        elif text[i] == bar and depth == 0:
            parts.append(current)
            current = ""
            i += 1
        else:
            current += text[i]
            i += 1
    parts.append(current)
    return parts


def templates(text: str, name: str):
    """Each {{name|...}} in the text, as its inner text (nested templates kept)."""
    for found in re.finditer(r"\{\{\s*" + name + r"\s*\|", text, re.I):
        depth, i = 0, found.start()
        while i < len(text):
            two = text[i:i + 2]
            if two == "{{":
                depth += 1
                i += 2
            elif two == "}}":
                depth -= 1
                i += 2
                if depth == 0:
                    yield text[found.end():i - 2]
                    break
            else:
                i += 1


DROP_TEMPLATES = re.compile(r"^(sup|color|colorlink|gameabbrev|game|g|gt|dp|pt|hgss|bdsp|d|p|tt|small|nowrap)\b", re.I)
NAME_TEMPLATES = re.compile(r"^(tc|ga|a|m|i|pkmn|pokemon|type|t|ability|move|item|rt|ci|tcmini|ct|stat|st|cat|obp)$", re.I)


def template_text(match: re.Match) -> str:
    """A template as plain words: its first parameter for names ({{tc|Clown}}, {{ga|Dawn}}), TM and HM numbers, money."""
    parts = [one.strip() for one in match.group(0)[2:-2].split("|")]
    name = parts[0].lower()
    if name in ("tm", "hm") and len(parts) > 2:
        return f"{name.upper()}{int(parts[1]):02d} ({parts[2]})" if parts[1].isdigit() else ""
    if name == "pdollar":
        return "$"
    if DROP_TEMPLATES.match(name) and name != "p":
        return ""
    if (NAME_TEMPLATES.match(name) or name == "p") and len(parts) > 1 and re.fullmatch(r"[^=]+", parts[1]):
        return parts[1]
    return ""


def plain(text: str) -> str:
    text = re.sub(r"<ref[^>]*>.*?</ref>|<ref[^>]*/>|<!--.*?-->", "", text, flags=re.S)
    text = re.sub(r"<br\s*/?>", " ", text, flags=re.I)
    for _ in range(4):  # templates, innermost first
        text = re.sub(r"\{\{[^{}]*\}\}", template_text, text)
    text = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", text)
    text = text.replace("'''", "").replace("''", "")
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\s+([,.;)])", r"\1", text).replace("( ", "(").replace("()", "").strip(" .;,")
    return text


def item_name(display: str, icon: str) -> str | None:
    tm = re.search(r"\{\{\s*(TM|HM)\s*\|\s*0*(\d+)", display, re.I)
    if tm:
        return f"{tm.group(1).upper()}{int(tm.group(2)):02d}"
    cleaned = re.sub(r"\{\{[^{}]*\}\}", "", display)
    cleaned = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", cleaned)
    cleaned = re.sub(r"[×x]\s*\d+\s*$", "", cleaned).strip()
    if cleaned:
        return cleaned
    return icon if icon and icon.lower() != "none" else None


def parse_page(text: str) -> list[tuple[str, str]]:
    """[(item name, note)] for the Platinum rows of the page's Items section."""
    section = re.search(r"^==\s*Items\s*==\s*$(.*?)(?=^==[^=])", text, re.S | re.M)
    if not section:
        return []
    rows = []
    for inner in templates(section.group(1), "itemlist"):
        parts = split_top(inner)
        positional = [p for p in parts if "=" not in p.split("{{")[0].split("[[")[0]]
        named = {p.split("=", 1)[0].strip().lower(): p.split("=", 1)[1].strip() for p in parts if "=" in p.split("{{")[0].split("[[")[0]}
        if named.get("pt", "").lower() != "yes":
            continue
        icon = positional[0].strip() if positional else ""
        note = plain(positional[1]) if len(positional) > 1 else ""
        name = item_name(named.get("display", ""), icon)
        if name and note:
            rows.append((name, note[:MAX_NOTE].rstrip(" ,;")))
    return rows


GIFT = re.compile(r"\b(obtain|given|give|gives|receive|reward|trade|exchange|show|shown|upon|from (a|an|the|her|his|[A-Z]))", re.I)
GIFT_START = re.compile(r"^(obtained|given|received|from|show|trade|reward)", re.I)


def fits(note: str, how: int) -> bool:
    """A handed-over item takes a note about someone giving it; one lying about takes a note about where it lies. The wiki also
    lists a different copy of the same item elsewhere in the town (the Hearthome shard trader's Escape Rope is not the one lying
    at the crossing), and the two must not be mixed up."""
    return bool(GIFT.search(note)) if how == 2 else not GIFT_START.match(note)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--database", default="soullink_mock")
    args = parser.parse_args()
    store = MongoStore(setting("MONGODB_URI"), args.database)
    pack = store.client[args.database]["map_packs"].find_one({"game": "platinum"}, sort=[("published", -1)])["pack"]
    store.close()
    area_name = {a["id"]: a["name"] for a in pack["areas"]}
    names = pack["itemNames"]
    rows = [r for r in pack["items"] if r[3] and not re.fullmatch(r"\?+", names.get(str(r[3]), "?"))]

    # Every page that an item's area could be listed on.
    wanted = sorted({p for r in rows for p in pages_for(area_name.get(r[0], ""))} - {""})
    listed: dict[str, list[tuple[str, str]]] = {}
    for number, page in enumerate(wanted, 1):
        text = fetch(page)
        listed[page] = parse_page(text) if text else []
        print(f"  {number:3}/{len(wanted)} {page}: {len(listed[page])} Platinum rows", flush=True)
    everywhere: dict[str, list[tuple[str, str]]] = {}
    for page, found in listed.items():
        for name, note in found:
            everywhere.setdefault(squash(name), []).append((page, note))

    notes: dict[str, str] = {}
    by_area: dict[tuple[int, int], int] = {}
    for r in rows:
        by_area[(r[0], r[3])] = by_area.get((r[0], r[3]), 0) + 1
    given = got_given = 0
    for area, x, y, item, count, how, *_ in rows:
        name = names[str(item)]
        key = f"{area}:{item}:{'-' if x is None else x}:{'-' if y is None else y}"
        if how != 2:
            continue  # only what someone hands over has a description; the others are found by where they lie
        given += 1
        mine = [note for page in pages_for(area_name.get(area, "")) for n, note in listed.get(page, []) if squash(n) == squash(name) and fits(note, how)]
        if len(mine) == 1 and by_area[(area, item)] == 1:
            notes[key] = mine[0]
        elif how == 2 and not mine and len([w for w in everywhere.get(squash(name), []) if fits(w[1], how)]) == 1 and by_area[(area, item)] == 1:
            notes[key] = [w for w in everywhere[squash(name)] if fits(w[1], how)][0][1]
        if key in notes:
            got_given += 1
    OUT.write_text(json.dumps(dict(sorted(notes.items())), indent=0, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\n{len(notes)} notes for {len(rows)} items ({got_given} of {given} handed-over items) -> {OUT}")


if __name__ == "__main__":
    main()
