"""Collects the encounters that aren't plain grass or water (gifts, statics, trades,
roamers, honey trees) for Platinum from PokeAPI, keyed by place name.

Only public game data is requested. Result: tools/data/special_platinum.json"""
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

API = "https://pokeapi.co/api/v2/"
DAILY = ("great-marsh-daily-slot-", "backlot-mentioned")
KEEP = {"gift", "gift-egg", "static", "npc-trade", "roaming-grass", "roaming-water", "honey-tree", "pokeflute"}


def get(url: str) -> dict:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "pokemon-data-fetch/1.0"}), timeout=30) as reply:
        return json.load(reply)


def english(names: list[dict], fallback: str) -> str:
    return next((n["name"] for n in names if n["language"]["name"] == "en"), fallback)


def main() -> None:
    region = get(API + "region/sinnoh")
    locations = [get(item["url"]) for item in region["locations"]]
    areas = [(english(loc["names"], loc["name"]), area["url"]) for loc in locations for area in loc["areas"]]

    def read(item: tuple[str, str]):
        place, url = item
        found = []
        for entry in get(url)["pokemon_encounters"]:
            for version in entry["version_details"]:
                if version["version"]["name"] != "platinum":
                    continue
                for detail in version["encounter_details"]:
                    conditions = [c["name"] for c in detail["condition_values"]]
                    if detail["method"]["name"] == "walk" and any(c.startswith(DAILY) for c in conditions):
                        # Great Marsh and Trophy Garden swap some grass slots every day.
                        found.append({"species": entry["pokemon"]["name"], "id": int(entry["pokemon"]["url"].rstrip("/").rsplit("/", 1)[1]),
                                      "method": "daily", "min": detail["min_level"], "max": detail["max_level"],
                                      "chance": detail["chance"], "conditions": [c for c in conditions if "national-dex" in c]})
                        continue
                    if detail["method"]["name"] in KEEP:
                        found.append({"species": entry["pokemon"]["name"], "id": int(entry["pokemon"]["url"].rstrip("/").rsplit("/", 1)[1]), "method": detail["method"]["name"],
                                      "min": detail["min_level"], "max": detail["max_level"],
                                      "chance": detail["chance"], "conditions": [c["name"] for c in detail["condition_values"]]})
        return place, found

    result: dict[str, list] = {}
    with ThreadPoolExecutor(8) as pool:
        for place, found in pool.map(read, areas):
            if found:
                result.setdefault(place, []).extend(found)
    out = Path(__file__).parent / "data" / "special_platinum.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    for place, found in sorted(result.items()):
        print(place, "|", ", ".join(sorted({f"{f['species']}({f['method']})" for f in found})))


if __name__ == "__main__":
    sys.exit(main())
