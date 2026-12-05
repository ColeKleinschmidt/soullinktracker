#!/usr/bin/env python3
"""Read every Pokémon's stats, types, abilities, moves, evolutions and TM and HM list out of a game file.

    .venv/Scripts/python -X utf8 tools/build_dex.py "D:/Roms/game.nds"            # print a summary
    .venv/Scripts/python -X utf8 tools/build_dex.py "D:/Roms/game.nds" --check    # compare with the vanilla baseline

The result is the pack's `dex`: what the website's Pokémon pages show, from the game itself, so a ROM hack's
changed stats, types, moves and evolutions are what players see. Layouts are for Generation 4 (Platinum);
`.claude/skills/add-game/reference/04-game-data.md` says where each file lives and what to expect of the others.
"""

from __future__ import annotations

import argparse
import json
import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from ability_words import NONCOMBAT  # noqa: E402
from nds_rom import Rom, archive  # noqa: E402

TYPES = ["Normal", "Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel", "???",
         "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"]
EGG_GROUPS = ["", "Monster", "Water 1", "Bug", "Flying", "Field", "Fairy", "Grass", "Human-Like", "Water 3",
              "Mineral", "Amorphous", "Water 2", "Ditto", "Dragon", "Undiscovered"]
GROWTH = ["Medium Fast", "Erratic", "Fluctuating", "Medium Slow", "Fast", "Slow"]
CATEGORIES = ["physical", "special", "status"]
STATS = ["hp", "attack", "defense", "speed", "sp_attack", "sp_defense"]
SPECIES = 493
# Generation 4's legendary and mythical Pokémon, by national number. The game does not mark them, and a hack keeps the
# numbers. Another generation's list goes in the same way (see reference/04-game-data.md).
LEGENDARY = {144, 145, 146, 150, 243, 244, 245, 249, 250, 377, 378, 379, 380, 381, 382, 383, 384,
             480, 481, 482, 483, 484, 485, 486, 487, 488}
MYTHICAL = {151, 251, 385, 386, 489, 490, 491, 492, 493}
# The pseudo-legendary Pokémon of Generation 4: the fully evolved Pokémon of the three-stage lines whose stats total 600.
PSEUDO = {149, 248, 373, 376, 445}
# Groups of moves an ability names (Sturdy: one-hit KO moves; Liquid Ooze: draining moves). Each group is the moves whose battle effect
# is the same as one of these moves' (by vanilla move number: Guillotine; Absorb, Dream Eater, Leech Seed), so the game's own move table
# says which they are and a hack's new moves with the same effect are listed too.
MOVE_GROUPS = {"ohko": [12], "drain": [71, 138, 73]}
# Pickup's chances, as the running totals of its nine common items (30, 10, 10...); they sit in the battle overlay.
PICKUP_TOTALS = bytes([30, 40, 50, 60, 70, 80, 90, 94, 98])
# The friendship a Pokémon needs to evolve by it. The game keeps this number in its program, not in a table, so a hack
# that changes it has to be set from the hack's own documentation. Generation 4 is 220 (Generation 8 lowered it to 160).
FRIENDSHIP_TO_EVOLVE = 220


def banks_like(rom: Rom, wanted: dict[str, tuple[int, int, str]]) -> tuple[dict[str, list[str]], dict[str, int]]:
    """Message banks found by what is in them: {name: (fewest lines, most lines, a word it holds)}.
    Returns their lines, and each one's number in the archive."""
    from build_map_pack import text_bank

    found: dict[str, list[str]] = {}
    at: dict[str, int] = {}
    for number, blob in enumerate(archive(rom.file("msgdata/pl_msg.narc"))):
        if len(blob) < 4:
            continue
        count = struct.unpack_from("<H", blob)[0]
        for name, (low, high, word) in wanted.items():
            if name not in found and low <= count <= high:
                lines = text_bank(blob)
                if any(line.lower() == word.lower() for line in lines):
                    found[name] = lines
                    at[name] = number
    return found, at


def egg_moves(rom: Rom, species_count: int, move_count: int) -> dict[int, list[int]]:
    """The moves a Pokémon can pass on by breeding. They are a list in an overlay: the number 20000 + a species, then
    its moves, then the next species, ..., ending in 0xFFFF. Found as the longest run of rising species markers."""
    from rom_probe import overlays

    pool = {"arm9": rom.program(), **{f"overlay {n}": blob for n, (_, blob) in overlays(rom).items()}}
    best: tuple[int, list[int], int] = (0, [], 0)
    for name, data in pool.items():
        values = struct.unpack_from(f"<{len(data) // 2}H", data, 0)
        run: list[int] = []
        for at, value in enumerate(values):
            if not 20000 < value <= 20000 + species_count:
                continue
            if run and value > values[run[-1]] and at - run[-1] < 40:
                run.append(at)
            else:
                run = [at]
            if len(run) > len(best[1]):
                best = (0, list(run), 0)
                best_values = values
    if len(best[1]) < 40:
        return {}
    found: dict[int, list[int]] = {}
    current = 0
    for value in best_values[best[1][0]:]:
        if value == 0xFFFF:
            break
        if 20000 < value <= 20000 + species_count:
            current = value - 20000
            found[current] = []
        elif current and 0 < value <= move_count:
            found[current].append(value)
        else:
            break
    return found


def pickup_tables(rom: Rom, item_count: int) -> dict:
    """What Pickup and Honey Gather find, from the battle overlay: {"common": 18 items, "rare": 11 items, "chances": the
    percentages of the 9 common items then the 2 rare ones, "honey": Honey Gather's chance for each ten levels}.

    The chances are found by their running totals (30, 40, 50 ... 98); Honey Gather's ten numbers (5, 10 ... 50) follow them
    after three bytes of padding, and the two item lists lie a fixed distance before (the common one 0x43C, the rare one
    0x518). Empty when they are not there, which a page takes to mean it has nothing to show."""
    from rom_probe import overlays

    for _, (_, blob) in sorted(overlays(rom).items()):
        at = blob.find(PICKUP_TOTALS)
        if at < 0 or at < 0x518:
            continue
        honey = list(blob[at + 12:at + 22])
        common = list(struct.unpack_from("<18H", blob, at - 0x43C))
        rare = list(struct.unpack_from("<11H", blob, at - 0x518))
        if honey != sorted(honey) or not all(0 < value < item_count for value in common + rare) or len(set(common)) < 15 or len(set(rare)) < 9:
            continue
        totals = list(PICKUP_TOTALS)
        chances = [totals[0]] + [b - a for a, b in zip(totals, totals[1:])] + [(100 - totals[-1]) // 2] * 2
        return {"common": common, "rare": rare, "chances": chances, "honey": honey}
    return {}


def read_dex(rom: Rom, machines: list[int]) -> dict:
    """The dex of a Generation 4 game. `machines` is the move each TM then HM teaches (see machine_moves)."""
    names, at = banks_like(rom, {"species": (490, 620, "Bulbasaur"), "moves": (460, 480, "Pound"),
                             "abilities": (120, 130, "Stench"), "items": (400, 600, "Master Ball")})
    # What each ability does, in the bank two after the names (the one between is the names in capitals).
    banks = archive(rom.file("msgdata/pl_msg.narc"))
    from build_map_pack import text_bank

    described = text_bank(banks[at["abilities"] + 2]) if at["abilities"] + 2 < len(banks) else []
    if len(described) != len(names["abilities"]):
        described = []
    # What each vanilla ability does in numbers (tools/fetch_ability_text.py); the game's own text is vague.
    effects_file = ROOT / "tracker" / "data" / "gen4_abilities.json"
    effects = json.loads(effects_file.read_text(encoding="utf-8")) if effects_file.exists() else {}
    flat = lambda text: "".join(ch for ch in text.lower() if ch.isalnum())  # noqa: E731
    personal = archive(rom.file("poketool/personal/pl_personal.narc"))
    learnsets = archive(rom.file("poketool/personal/wotbl.narc"))
    evolutions = archive(rom.file("poketool/personal/evo.narc"))
    moves_data = archive(rom.file("poketool/waza/pl_waza_tbl.narc"))

    # The game writes Pokémon names in capitals. Names the baseline knows keep its spelling (Mr. Mime, Farfetch'd);
    # others, such as a hack's new ones, are capitalised.
    spelled = {one["name"].lower(): one["name"] for one in json.loads(
        (ROOT / "tracker" / "data" / "gen4.json").read_text(encoding="utf-8"))["species"].values()}
    names["species"] = [spelled.get(line.lower(), line.title()) if line.isupper() else line for line in names["species"]]
    # The game runs some names together (SolarBeam, GrassWhistle, Compoundeyes). Where the baseline has the same name
    # with its proper spacing, that is used; a name only the game has gets a space before each inner capital.
    baseline = json.loads((ROOT / "tracker" / "data" / "gen4.json").read_text(encoding="utf-8"))
    squash = lambda text: "".join(ch for ch in text.lower() if ch.isalnum())  # noqa: E731
    for kind in ("moves", "abilities", "items"):
        known = baseline[kind]
        names[kind] = [known[str(i)] if known.get(str(i)) and squash(known[str(i)]) == squash(line)
                       else re.sub(r"(?<=[a-z])(?=[A-Z])", " ", line) for i, line in enumerate(names[kind])]

    moves = {}
    for number, blob in enumerate(moves_data):
        if number == 0 or number >= len(names["moves"]):
            continue
        category, power, kind, accuracy, pp = blob[2], blob[3], blob[4], blob[5], blob[6]
        # A power of 1 marks a move whose damage depends on something else (Return, Flail, Grass Knot).
        moves[str(number)] = [names["moves"][number], TYPES[kind], CATEGORIES[category], power if power > 1 else None,
                              accuracy or None, pp]

    eggs = egg_moves(rom, SPECIES, len(moves))
    say = lambda text: " ".join(text.replace("�", " ").replace("￾", " ").split())  # noqa: E731  (the game's line breaks)
    item_text = text_bank(banks[at["items"] - 1]) if at["items"] >= 1 else []
    item_data = archive(rom.file("itemtool/itemdata/pl_item_data.narc")) if "itemtool/itemdata/pl_item_data.narc" in rom.paths else []
    item_info = {str(i): [say(item_text[i]) if len(item_text) == len(names["items"]) else "", struct.unpack_from("<H", item_data[i], 0)[0] if i < len(item_data) else 0]
                 for i, name in enumerate(names["items"]) if i and name.strip() and set(name) != {"?"}}
    move_text = text_bank(banks[at["moves"] - 1]) if at["moves"] >= 1 else []
    move_info = {}
    for number, blob in enumerate(moves_data):
        if number and str(number) in moves:
            priority = blob[10] - 256 if blob[10] > 127 else blob[10]
            move_info[str(number)] = [say(move_text[number]) if len(move_text) == len(names["moves"]) else "", priority, blob[7], blob[11] & 1]
    effect_of_move = {number: struct.unpack_from("<H", blob, 0)[0] for number, blob in enumerate(moves_data) if number and str(number) in moves}
    groups = {name: [number for number, effect in effect_of_move.items() if effect in {effect_of_move.get(ref) for ref in refs}]
              for name, refs in MOVE_GROUPS.items()}
    pickup = pickup_tables(rom, len(names["items"]))
    species = {}
    used_abilities: set[int] = set()
    for number in range(1, SPECIES + 1):
        data = personal[number]
        stats = list(data[0:6])
        types = [TYPES[data[6]]] if data[6] == data[7] else [TYPES[data[6]], TYPES[data[7]]]
        yields = struct.unpack_from("<H", data, 10)[0]
        items = [struct.unpack_from("<H", data, 12)[0], struct.unpack_from("<H", data, 14)[0]]
        # A Pokémon with one ability has it in both slots (Gallade: Steadfast and Steadfast): listed once.
        abilities = list(dict.fromkeys(a for a in (data[22], data[23]) if a))
        used_abilities.update(abilities)
        # Which TMs and HMs it can learn: a bit each, 92 TMs and then 8 HMs.
        bits = int.from_bytes(data[28:44], "little")
        teaches = [index + 1 for index in range(100) if bits >> index & 1]
        learned = []
        data_l = learnsets[number]
        for at in range(0, len(data_l) - 1, 2):
            value = struct.unpack_from("<H", data_l, at)[0]
            if value == 0xFFFF:
                break
            learned.append([value >> 9, value & 0x1FF])
        evolves = []
        data_e = evolutions[number]
        for at in range(0, 42, 6):
            method, param, target = struct.unpack_from("<HHH", data_e, at)
            if method and target:
                evolves.append([method, param, target])
        species[str(number)] = {
            "name": names["species"][number], "stats": stats, "types": types, "abilities": abilities,
            "catch": data[8], "exp": data[9], "yield": [yields >> (2 * i) & 3 for i in range(6)],
            "items": items, "gender": data[16], "cycles": data[17], "friendship": data[18],
            "growth": GROWTH[data[19]] if data[19] < len(GROWTH) else str(data[19]),
            "eggs": [EGG_GROUPS[g] for g in (data[20], data[21]) if g and g < len(EGG_GROUPS)] if data[20] != data[21]
            else [EGG_GROUPS[data[20]]],
            "learns": learned, "machines": teaches, "evolves": evolves, "egg": eggs.get(number, []),
        }
        if number in LEGENDARY or number in MYTHICAL or number in PSEUDO:
            species[str(number)]["rarity"] = "legendary" if number in LEGENDARY else "mythical" if number in MYTHICAL else "pseudo"
    effect_of = {str(a): effects[str(a)]["effect"] for a in sorted(used_abilities) if str(a) in effects}
    if pickup and pickup["honey"] and "118" in effect_of:
        # Honey Gather's chance rises with the level, in ten steps.
        effect_of["118"] = f"May pick up Honey after a battle: {{+{pickup['honey'][0]}%}} at Lv 1–10, up to {{+{pickup['honey'][-1]}%}} at Lv 91–100."
    return {
        "species": species, "moves": moves, "machines": machines, "evolveFriendship": FRIENDSHIP_TO_EVOLVE,
        "abilities": {str(a): names["abilities"][a] for a in sorted(used_abilities) if a < len(names["abilities"])},
        "abilityEffect": effect_of,
        # What an ability does outside battle (Static, Synchronize, Compound Eyes...), read from the game's code (tools/ability_words.py).
        "abilityField": {str(a): NONCOMBAT[a] for a in sorted(used_abilities) if a in NONCOMBAT},
        # Groups of moves an ability names (one-hit KO, draining: the ability's text links to them), and what Pickup finds.
        "groups": groups, **({"pickup": pickup} if pickup else {}),
        # The game's own words, only where they add something: an ability a hack reworded, or one with no numbers here.
        "abilityText": {str(a): text for a in sorted(used_abilities) if a < len(described)
                        for text in [" ".join(described[a].replace("�", " ").split())]
                        if str(a) not in effects or flat(text) != flat(effects[str(a)]["game"])},
        # Every real item (the game's unused numbers are named "???"), with what it says and costs, for the Items tab.
        "items": {str(i): name for i, name in enumerate(names["items"]) if i and name.strip() and set(name) != {"?"}},
        "itemInfo": item_info,
        # Each move's own words, its priority, the chance of its extra effect and whether it makes contact, for the Moves tab.
        "moveInfo": move_info,
    }


def diff_dex(vanilla: dict, hack: dict) -> dict:
    """What a hack changed against the vanilla game, for the Pokémon pages' Updates tab:
    {"species": {number: {field: [old, new]}}, "moves": {number: [old, new]}}, with nothing for what is the same.
    The lists of moves a Pokémon learns (by level, by TM or HM, by breeding) say what was added and what was taken away."""
    changes: dict = {"species": {}, "moves": {}}
    for number, new in hack["species"].items():
        old = vanilla["species"].get(number)
        if not old:
            continue
        found: dict = {}
        for field in ("name", "stats", "types", "abilities", "catch", "exp", "yield", "items", "gender", "cycles",
                      "friendship", "growth", "eggs", "evolves"):
            if old.get(field) != new.get(field):
                found[field] = [old.get(field), new.get(field)]
        for field in ("learns", "machines", "egg"):
            before, after = old.get(field, []), new.get(field, [])
            as_key = lambda one: tuple(one) if isinstance(one, list) else one  # noqa: E731
            added = [one for one in after if as_key(one) not in {as_key(x) for x in before}]
            removed = [one for one in before if as_key(one) not in {as_key(x) for x in after}]
            if added or removed:
                found[field] = {"added": added, "removed": removed}
        if found:
            changes["species"][number] = found
    for number, new in hack["moves"].items():
        old = vanilla["moves"].get(number)
        if old and old != new:
            changes["moves"][number] = [old, new]
    return changes if changes["species"] or changes["moves"] else {}


def check(dex: dict) -> int:
    """Compare with the vanilla baseline (PokeAPI, as it was in Generation 4). Returns how many things differ."""
    import json

    baseline = json.loads((ROOT / "tracker" / "data" / "gen4.json").read_text(encoding="utf-8"))
    wrong: list[str] = []
    for number, one in dex["species"].items():
        base = baseline["species"][number]
        if one["name"] != base["name"]:
            wrong.append(f"name {number}: {one['name']} vs {base['name']}")
        if one["types"] != base["types"]:
            wrong.append(f"types {one['name']}: {one['types']} vs {base['types']}")
        if one["stats"][0] != baseline["base_hp"][number]:
            wrong.append(f"HP {one['name']}: {one['stats'][0]} vs {baseline['base_hp'][number]}")
    for number, move in dex["moves"].items():
        base = baseline["move_info"].get(number)
        if not base:
            continue
        kind, category, _, power, accuracy, pp = base
        ours = (move[1], move[2], move[3], move[4], move[5])
        if ours != (kind, category, power, accuracy, pp) and category != "status":
            wrong.append(f"move {number} {move[0]}: {ours} vs {(kind, category, power, accuracy, pp)}")
        elif ours[0] != kind or ours[4] != pp:
            wrong.append(f"move {number} {move[0]}: {ours} vs {(kind, category, power, accuracy, pp)}")
    for line in wrong[:40]:
        print("  differs:", line)
    print(f"{len(wrong)} differences from the vanilla baseline")
    return len(wrong)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("rom")
    parser.add_argument("--check", action="store_true", help="compare with tracker/data/gen4.json")
    args = parser.parse_args()
    from build_map_pack import machine_moves

    rom = Rom(args.rom)
    dex = read_dex(rom, machine_moves(rom.program(), 467))
    import json

    print(f"{len(dex['species'])} species, {len(dex['moves'])} moves, {len(dex['machines'])} machines, "
          f"{len(json.dumps(dex)) / 1024:.0f} KB")
    if args.check:
        sys.exit(1 if check(dex) else 0)


if __name__ == "__main__":
    main()
