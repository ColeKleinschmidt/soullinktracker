#!/usr/bin/env python3
"""Rebuild tracker/data/gen4.json from PokeAPI's public CSV files.

The generated file is committed, so you only need to run this to refresh it.

    py tools/build_data.py                  # download from GitHub
    py tools/build_data.py --csv-dir DIR    # use CSV files already on disk
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import urllib.request
from pathlib import Path

BASE_URL = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/"
OUTPUT = Path(__file__).resolve().parent.parent / "tracker" / "data" / "gen4.json"
ENGLISH = "9"
GEN = 4
MAX_SPECIES = 493
MAX_MOVE = 467
MAX_ABILITY = 123


def load(name: str, csv_dir: Path | None) -> list[dict[str, str]]:
    if csv_dir:
        text = (csv_dir / f"{name}.csv").read_text(encoding="utf-8")
    else:
        with urllib.request.urlopen(f"{BASE_URL}{name}.csv", timeout=30) as response:
            text = response.read().decode("utf-8")
    return list(csv.DictReader(io.StringIO(text)))


# Moves whose damage doesn't depend on type strengths, apart from immunity.
FIXED_DAMAGE = {
    "sonic-boom", "dragon-rage", "seismic-toss", "night-shade", "psywave", "super-fang",
    "counter", "mirror-coat", "metal-burst", "bide", "endeavor",
    "guillotine", "horn-drill", "fissure", "sheer-cold",
}
CATEGORIES = {"1": "status", "2": "physical", "3": "special"}


def gen4_moves(moves: list[dict], changes: list[dict], type_names: dict[int, str]) -> dict:
    """Each move as [type, category, fixed damage, power, accuracy, PP], as it
    was in Generation 4. Moves without a set power or accuracy have none."""
    # A change row holds the value from before that version group. Groups 8 to
    # 10 are the Generation 4 games, so the first later change tells us theirs.
    older: dict[tuple[str, str], str] = {}
    for row in sorted(changes, key=lambda r: int(r["changed_in_version_group_id"])):
        if int(row["changed_in_version_group_id"]) > 10:
            for field in ("type_id", "power", "accuracy", "pp"):
                if row[field]:
                    older.setdefault((row["move_id"], field), row[field])

    def then(r: dict, field: str) -> str:
        return older.get((r["id"], field), r[field])

    def number(r: dict, field: str) -> int | None:
        return int(then(r, field)) if then(r, field) else None

    return {
        int(r["id"]): [
            type_names[int(then(r, "type_id"))],
            CATEGORIES[r["damage_class_id"]],
            r["identifier"] in FIXED_DAMAGE,
            number(r, "power") if CATEGORIES[r["damage_class_id"]] != "status" else None,
            number(r, "accuracy"),
            number(r, "pp"),
        ]
        for r in moves
        if int(r["id"]) <= MAX_MOVE
    }

HP_STAT = "1"


def gen4_base_hp(stats: list[dict], past: list[dict]) -> dict[int, int]:
    """Each species' base HP as it was in Generation 4."""
    hp = {int(r["pokemon_id"]): int(r["base_stat"]) for r in stats if r["stat_id"] == HP_STAT}
    # A past value applies up to and including its generation, so the earliest
    # one that still covers Generation 4 wins.
    for r in sorted(past, key=lambda r: int(r["generation_id"]), reverse=True):
        if r["stat_id"] == HP_STAT and int(r["generation_id"]) >= GEN:
            hp[int(r["pokemon_id"])] = int(r["base_stat"])
    return {number: value for number, value in hp.items() if number <= MAX_SPECIES}


def build(csv_dir: Path | None) -> dict:
    def rows(name: str) -> list[dict[str, str]]:
        return load(name, csv_dir)

    def english(name: str, key: str) -> dict[int, str]:
        return {
            int(r[key]): r["name"]
            for r in rows(name)
            if r["local_language_id"] == ENGLISH
        }

    type_names = {int(r["id"]): r["identifier"].title() for r in rows("types")}

    def types_by_pokemon(source: list[dict[str, str]]) -> dict[int, list[str]]:
        slots: dict[int, dict[int, str]] = {}
        for r in source:
            slots.setdefault(int(r["pokemon_id"]), {})[int(r["slot"])] = type_names[
                int(r["type_id"])
            ]
        return {key: [v[s] for s in sorted(v)] for key, v in slots.items()}

    current_types = types_by_pokemon(rows("pokemon_types"))

    # A "past types" row applies up to and including its generation. For Gen 4,
    # use the earliest entry that still covers Gen 4.
    past: dict[int, dict[int, list[dict[str, str]]]] = {}
    for r in rows("pokemon_types_past"):
        generation = int(r["generation_id"])
        if generation >= GEN:
            past.setdefault(int(r["pokemon_id"]), {}).setdefault(generation, []).append(r)
    for pokemon_id, by_generation in past.items():
        entries = by_generation[min(by_generation)]
        current_types[pokemon_id] = types_by_pokemon(entries)[pokemon_id]

    species_names = english("pokemon_species_names", "pokemon_species_id")
    species = {}
    for r in rows("pokemon_species"):
        number = int(r["id"])
        if number <= MAX_SPECIES:
            species[number] = {
                "name": species_names[number],
                "types": current_types[number],
                "growth": int(r["growth_rate_id"]),
                "family": int(r["evolution_chain_id"]),
            }

    # Alternate forms whose Gen 4 types differ from the base form.
    # Keys are "species:form index" as stored by the game.
    form_ids = {
        "413:1": 10004,  # Wormadam Sandy
        "413:2": 10005,  # Wormadam Trash
        "492:1": 10006,  # Shaymin Sky
        **{f"479:{i}": 10007 + i for i in range(1, 6)},  # Rotom appliances
    }
    forms = {key: current_types[pokemon_id] for key, pokemon_id in form_ids.items()}

    growth: dict[int, list[int]] = {}
    for r in sorted(rows("experience"), key=lambda r: int(r["level"])):
        growth.setdefault(int(r["growth_rate_id"]), []).append(int(r["experience"]))

    location_names = english("location_names", "location_id")
    locations = {
        int(r["game_index"]): location_names[int(r["location_id"])]
        for r in rows("location_game_indices")
        if r["generation_id"] == str(GEN) and int(r["location_id"]) in location_names
    }
    locations.setdefault(0, "Mystery Zone")
    # A name in capitals before an 's ("ROTOM's Room") is written with a capital first, as the map pack does (tools/map_rooms.tidy_place).
    from map_rooms import tidy_place

    locations = {number: tidy_place(name) for number, name in locations.items()}

    item_names = english("item_names", "item_id")
    items = {
        int(r["game_index"]): item_names[int(r["item_id"])]
        for r in rows("item_game_indices")
        if r["generation_id"] == str(GEN) and int(r["item_id"]) in item_names
    }

    moves = {k: v for k, v in english("move_names", "move_id").items() if k <= MAX_MOVE}
    move_info = gen4_moves(rows("moves"), rows("move_changelog"), type_names)
    abilities = {
        k: v for k, v in english("ability_names", "ability_id").items() if k <= MAX_ABILITY
    }

    # The game numbers natures by PID % 25, which is PokeAPI's game_index.
    nature_names = english("nature_names", "nature_id")
    natures = [
        nature_names[int(r["id"])]
        for r in sorted(rows("natures"), key=lambda r: int(r["game_index"]))
    ]

    assert len(species) == MAX_SPECIES
    assert len(natures) == 25
    assert all(len(table) == 100 for table in growth.values())

    return {
        "source": "PokeAPI (https://github.com/PokeAPI/pokeapi)",
        "species": species,
        "forms": forms,
        "growth": growth,
        "locations": locations,
        "items": items,
        "moves": moves,
        "move_info": move_info,
        "base_hp": gen4_base_hp(rows("pokemon_stats"), rows("pokemon_stats_past")),
        "abilities": abilities,
        "natures": natures,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv-dir", type=Path, help="read CSV files from this folder")
    args = parser.parse_args()
    data = build(args.csv_dir)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True),
        encoding="utf-8",
    )
    print(f"Wrote {OUTPUT} ({OUTPUT.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
