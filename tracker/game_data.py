"""Turns decoded Pokémon into the names and values shown on the dashboard."""

from __future__ import annotations

import json
from bisect import bisect_right
from pathlib import Path

from .pk4 import STATS, Pokemon

SHEDINJA = 292
DATA_FILE = Path(__file__).resolve().parent / "data" / "gen4.json"
# The experience curves by the number the baseline gives them, and by the name the game's own table gets in a pack's dex (tools/build_dex.py).
GROWTH_NUMBER = {"Slow": 1, "Medium Fast": 2, "Fast": 3, "Medium Slow": 4, "Erratic": 5, "Fluctuating": 6}


def _plain(name: str) -> str:
    return name.lower().replace("\u2019", "'")


class GameData:
    def __init__(self, path: Path = DATA_FILE) -> None:
        self._data = json.loads(path.read_text(encoding="utf-8"))

    def with_dex(self, dex: dict) -> GameData:
        """This data with what the game itself says in place of the baseline's (PokeAPI's, which is the vanilla game): a game's pack holds a `dex` read out of the ROM
        (tools/build_dex.py), so a hack's changed types, base HP, experience curves, moves and names are right here too. What the dex does not hold (the experience tables,
        places, natures, whether a move deals fixed damage) and any species or move it lacks stay as they were."""
        data = dict(self._data)
        species = dict(self._data["species"])
        hp = dict(self._data["base_hp"])
        for number, one in dex.get("species", {}).items():
            if number in species:
                # The baseline's spelling stays where the game only differs in capitals or the kind of apostrophe (Farfetch'd), so a pack built before that was read the same still agrees.
                name = species[number]["name"] if _plain(one["name"]) == _plain(species[number]["name"]) else one["name"]
                species[number] = {**species[number], "name": name, "types": one["types"],
                                   "growth": GROWTH_NUMBER.get(one.get("growth"), species[number]["growth"])}
                hp[number] = one["stats"][0]
        forms = dict(self._data["forms"])
        for number, entry in dex.get("forms", {}).items():
            for index, form in enumerate(entry["forms"], 1):
                forms[f"{number}:{index}"] = form["types"]
        names = dict(self._data["moves"])
        info = dict(self._data["move_info"])
        for number, (name, kind, category, power, accuracy, pp) in dex.get("moves", {}).items():
            names[number] = name
            fixed = (info.get(number) or (None, None, False))[2]
            info[number] = [kind, category, fixed, power, accuracy, pp]
        data.update(species=species, base_hp=hp, forms=forms, moves=names, move_info=info,
                    abilities={**self._data["abilities"], **dex.get("abilities", {})},
                    items={**self._data["items"], **dex.get("items", {})})
        found = GameData.__new__(GameData)
        found._data = data
        return found

    def _name(self, table: str, number: int, label: str) -> str:
        return self._data[table].get(str(number), f"{label} #{number}")

    def types(self, species: int, form: int) -> list[str]:
        return self._data["forms"].get(
            f"{species}:{form}", self._data["species"][str(species)]["types"]
        )

    def level_for(self, species: int, experience: int) -> int:
        growth = self._data["species"][str(species)]["growth"]
        # Entry N is the experience needed for level N + 1.
        return max(1, bisect_right(self._data["growth"][str(growth)], experience))

    def location(self, number: int) -> str:
        return self._name("locations", number, "Area")

    def move(self, number: int) -> dict:
        """A move's name, with its Generation 4 type and category if known."""
        type_name, category, fixed, power, accuracy, pp = self._data["move_info"].get(
            str(number), (None, None, False, None, None, None))
        return {"name": self._name("moves", number, "Move"), "type": type_name,
                "category": category, "fixed_damage": bool(fixed),
                "power": power, "accuracy": accuracy, "pp": pp}

    def full_hp(self, species: int, level: int, iv: int, ev: int) -> int:
        """Most HP this Pokémon can have, worked out as the game does.

        The PC doesn't store HP: a Pokémon taken out of it is at full health.
        """
        if species == SHEDINJA:
            return 1
        base = self._data["base_hp"][str(species)]
        return (2 * base + iv + ev // 4) * level // 100 + level + 10

    def describe(self, mon: Pokemon) -> dict:
        info = self._data["species"][str(mon.species)]
        natures = self._data["natures"]
        description = {
            "key": mon.key,
            "species_id": mon.species,
            "species": info["name"],
            "family": info["family"],
            "nickname": "Egg" if mon.is_egg else mon.nickname or info["name"],
            "is_egg": mon.is_egg,
            "is_shiny": mon.is_shiny,
            "friendship": None if mon.is_egg else mon.friendship,
            "gender": ["male", "female", "none", "none"][mon.gender],
            "form": mon.form,
            "types": self.types(mon.species, mon.form),
            "level": mon.party.level if mon.party else self.level_for(mon.species, mon.experience),
            "nature": natures[mon.nature],
            **nature_effect(mon.nature),
            "ivs": dict(zip(STATS, mon.ivs)),
            "evs": dict(zip(STATS, mon.evs)),
            "ability": self._name("abilities", mon.ability, "Ability"),
            "held_item": self._name("items", mon.held_item, "Item") if mon.held_item else None,
            "moves": [self._name("moves", move, "Move") for move in mon.moves],
            "move_details": [self.move(move) for move in mon.moves],
            "met_location_id": mon.met_location,
            "met_location": self.location(mon.met_location),
            "met_level": mon.met_level,
            "egg_location": self.location(mon.egg_location) if mon.egg_location else None,
            "original_trainer": mon.trainer_name,
            "hp": None,
            "max_hp": None,
            "status": None,
        }
        if not mon.is_egg:
            description["full_hp"] = self.full_hp(
                mon.species, description["level"], mon.ivs[0], mon.evs[0])
        if mon.party:
            description["hp"] = mon.party.hp
            description["max_hp"] = mon.party.max_hp
            description["status"] = status_name(mon.party.status)
        return description


def nature_effect(nature: int) -> dict:
    """The stats a nature raises and lowers, or None for neutral natures."""
    affected = STATS[1:]  # Natures never change HP.
    raised, lowered = divmod(nature, 5)
    if raised == lowered:
        return {"nature_raises": None, "nature_lowers": None}
    return {"nature_raises": affected[raised], "nature_lowers": affected[lowered]}


def status_name(status: int) -> str | None:
    if status & 0x07:
        return "Asleep"
    for bit, name in ((0x08, "Poisoned"), (0x10, "Burned"), (0x20, "Frozen"),
                      (0x40, "Paralyzed"), (0x80, "Badly poisoned")):
        if status & bit:
            return name
    return None
