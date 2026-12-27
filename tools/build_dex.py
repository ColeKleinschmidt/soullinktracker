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
import base64
import hashlib
import io
import json
import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from ability_words import NONCOMBAT  # noqa: E402
from nds_rom import Rom, archive  # noqa: E402
from nds_sprites import pokemon_front  # noqa: E402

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
# The first rows of the type table in the battle overlay (attacker, defender, how much: 5 is half, 0 none, 20 double): Normal against Rock and against Steel, then Fire against Fire.
TYPE_TABLE_START = bytes([0, 5, 5, 0, 8, 5, 10, 10, 5])
TYPE_MULTIPLIER = {0: 0, 5: 0.5, 20: 2}
# The friendship a Pokémon needs to evolve by it. The game keeps this number in its program, not in a table, so a hack
# that changes it has to be set from the hack's own documentation. Generation 4 is 220 (Generation 8 lowered it to 160).
FRIENDSHIP_TO_EVOLVE = 220


# Pokémon that have a form with a personal-data entry of its own. The game picks the entry by species and form
# (pokeplatinum, pokemon.c: Pokemon_GetFormNarcIndex): the entries after the Egg and the Bad Egg, which follow the last species.
# {species: (what its first form is called, [(what each other form is called, the number PokeAPI's picture of it has)])}.
FORMS = {
    386: ("Normal Forme", [("Attack Forme", 10001), ("Defense Forme", 10002), ("Speed Forme", 10003)]),
    413: ("Plant Cloak", [("Sandy Cloak", 10004), ("Trash Cloak", 10005)]),
    487: ("Altered Forme", [("Origin Forme", 10007)]),
    492: ("Land Forme", [("Sky Forme", 10006)]),
    479: ("Rotom", [("Heat Rotom", 10008), ("Wash Rotom", 10009), ("Frost Rotom", 10010), ("Fan Rotom", 10011), ("Mow Rotom", 10012)]),
}
# The move a Rotom form takes the place of one of its moves with (pokeplatinum, pokemon.c: Pokemon_SetRotomForm).
ROTOM_FORM_MOVES = {"Heat Rotom": 315, "Wash Rotom": 56, "Frost Rotom": 59, "Fan Rotom": 403, "Mow Rotom": 437}
# Where the game's shops are (pokeplatinum: generated/mart_specialties_id.txt, and the maps' scripts that open them), by area name.
# Every shop of the first list sells the common items; each of the second has a stock of its own, in the order of the game's table.
COMMON_SHOPS = ["Sandgem Town", "Jubilife City", "Oreburgh City", "Floaroma Town", "Eterna City", "Hearthome City", "Solaceon Town",
                "Pastoria City", "Celestic Town", "Canalave City", "Snowpoint City", "Sunyshore City", "Pokémon League", "Fight Area",
                "Survival Area"]
SPECIAL_SHOPS = [("Jubilife City", ""), ("Oreburgh City", ""), ("Floaroma Town", ""), ("Eterna City", ""), ("Eterna City", "Herb shop"),
                 ("Hearthome City", ""), ("Solaceon Town", ""), ("Pastoria City", ""), ("Veilstone City", "Department store, 1F right"),
                 ("Veilstone City", "Department store, 1F left"), ("Veilstone City", "Department store, 2F upper"),
                 ("Veilstone City", "Department store, 2F middle"), ("Veilstone City", "Department store, 3F upper"),
                 ("Veilstone City", "Department store, 3F lower"), ("Celestic Town", ""), ("Snowpoint City", ""), ("Canalave City", ""),
                 ("Sunyshore City", ""), ("Pokémon League", ""), ("Veilstone City", "Department store, basement")]
# The common stock grows with the badges: an item has a step from 1 to 6, and a shop sells it once the player has this many badges
# for that step (pokeplatinum, scrcmd_shop.c: ScrCmd_PokeMartCommon).
COMMON_STEP_BADGES = [0, 1, 3, 5, 7, 8]
# The pictures of Pokémon as they are in the vanilla game, to tell which a hack redrew (see own_sprites).
VANILLA_PICTURES = ROOT / "tools" / "data" / "vanilla_pokegra_platinum.json"


def read_shops(rom: Rom, item_names: list[str]) -> dict:
    """The shops of the game: the common stock (each item with its step) and the stock of each special shop, as item numbers.
    Both are tables built into the main program, found by their shape: the common one is rows of (item, step) that start with
    the Poké Ball, and the special ones are lists of items ending in 0xFFFF that a run of pointers (a table of them) points at."""
    program = rom.program()
    ram = struct.unpack_from("<I", rom.data, 0x28)[0]
    ball = item_names.index("Poké Ball") if "Poké Ball" in item_names else 0
    count = len(item_names)
    common: list[list[int]] = []
    for at in range(0, len(program) - 8, 4):
        if struct.unpack_from("<HH", program, at) != (ball, 1):
            continue
        rows, cursor = [], at
        while cursor + 4 <= len(program):
            item, step = struct.unpack_from("<HH", program, cursor)
            if not (1 <= item < count and 1 <= step <= len(COMMON_STEP_BADGES)):
                break
            rows.append([item, step])
            cursor += 4
        if len(rows) >= 12:
            common = rows
            break

    def stock(offset: int) -> list[int] | None:
        items = []
        while offset + 2 <= len(program):
            value = struct.unpack_from("<H", program, offset)[0]
            if value == 0xFFFF:
                return items
            if not 1 <= value < count:
                return None
            items.append(value)
            offset += 2
        return None

    # The table of pointers to the special shops' stocks: the last run of valid pointers with at least as many as there are shops.
    best: list[list[int]] = []
    at = 0
    while at + 4 <= len(program):
        run: list[list[int]] = []
        cursor = at
        while cursor + 4 <= len(program):
            target = struct.unpack_from("<I", program, cursor)[0] - ram
            found = stock(target) if 0 <= target < len(program) and target % 2 == 0 else None
            if not found:
                break
            run.append(found)
            cursor += 4
        if len(run) >= len(SPECIAL_SHOPS):
            best = run
            at = cursor
        else:
            at += 4
    special = best[-len(SPECIAL_SHOPS):] if best else []
    if not common or len(special) != len(SPECIAL_SHOPS):
        return {}
    shops = [{"place": place, "label": label, "items": items} for (place, label), items in zip(SPECIAL_SHOPS, special)]
    shops += prize_shops(program, item_names)
    return {"common": common, "commonPlaces": COMMON_SHOPS, "stepBadges": COMMON_STEP_BADGES, "special": shops}


def prize_shops(program: bytes, item_names: list[str]) -> list[dict]:
    """The shops that sell for something other than money, found by their shape in the main program. Each is a stock like the others with a price for
    every item and the unit it is paid in (`unit`, `prices` in the order of `items`).

    The Game Corner's prizes (coins) are rows of (item, price): prices that are whole thousands or half thousands, from one to twenty thousand, never
    falling, with several TMs among the items (Platinum: 19 rows, from the Silk Scarf for 1,000 to TM68 for 20,000). The Battle Frontier's exchange
    (Battle Points) has a table of (item, price) rows that starts with the six vitamins at 1, and two stocks (lists of items ending in 0xFFFF), one of
    the vitamins, held items and the Rare Candy, one of TMs, whose items all have a row in the table."""
    count = len(item_names)
    is_tm = lambda item: re.fullmatch(r"TM\d+", item_names[item]) is not None
    shops: list[dict] = []
    # The Game Corner's prizes.
    best: list[tuple[int, int]] = []

    def keep(run: list[tuple[int, int]]) -> None:
        nonlocal best
        if len(run) > len(best) and len(run) >= 10 and sum(1 for one, _ in run if is_tm(one)) >= 5:
            best = run

    for start in range(2):  # the table may sit on either half of a 4-byte word
        at = start * 2
        run: list[tuple[int, int]] = []
        while at + 4 <= len(program):
            item, price = struct.unpack_from("<HH", program, at)
            if 1 <= item < count and 500 <= price <= 50000 and price % 500 == 0:
                if run and price < run[-1][1]:  # a fall in price: another table begins here
                    keep(run)
                    run = []
                run.append((item, price))
            else:
                keep(run)
                run = []
            at += 4
        keep(run)
    if best:
        shops.append({"place": "Veilstone City", "label": "Game Corner Prizes", "items": [item for item, _ in best],
                      "unit": "coins", "prices": [price for _, price in best]})
    # The Battle Frontier's exchange.
    vitamins = [item_names.index(name) for name in ("Protein", "Calcium", "Iron", "Zinc", "Carbos", "HP Up") if name in item_names]
    if len(vitamins) == 6:
        wanted = b"".join(struct.pack("<HH", item, 1) for item in vitamins)
        found = program.find(wanted)
        if found >= 0:
            rows: dict[int, int] = {}
            at = found
            while at + 4 <= len(program):
                item, price = struct.unpack_from("<HH", program, at)
                if not (1 <= item < count and 1 <= price <= 200):
                    break
                rows[item] = price
                at += 4
            stocks = []
            at = 0
            while at + 2 <= len(program):
                end = at
                while end + 2 <= len(program) and struct.unpack_from("<H", program, end)[0] in rows:
                    end += 2
                if end - at >= 20 and end + 2 <= len(program) and struct.unpack_from("<H", program, end)[0] == 0xFFFF:
                    stocks.append([struct.unpack_from("<H", program, k)[0] for k in range(at, end, 2)])
                at = max(end, at) + 2
            # The counter of items first, then the one of TMs.
            for items in sorted(stocks, key=lambda one: all(is_tm(item) for item in one)):
                kind = "TMs" if all(is_tm(item) for item in items) else "Items"
                shops.append({"place": "Battle Frontier", "label": f"Exchange Service Corner, {kind}", "items": items,
                              "unit": "BP", "prices": [rows[item] for item in items]})
    return shops


def png_of(picture) -> bytes:
    from PIL import Image

    out = io.BytesIO()
    Image.fromarray(picture).save(out, "PNG", optimize=True)
    return out.getvalue()


def own_sprites(rom: Rom, count: int) -> dict[str, str]:
    """The pictures of the Pokémon a hack redrew, as data addresses: {species number: "data:image/png;base64,..."}.
    The site draws Pokémon from PokeAPI's pictures of the vanilla game, which are wrong for a Pokémon whose picture the hack changed.
    A picture counts as changed when it is not the one in tools/data/vanilla_pokegra_platinum.json (a hash of each vanilla one);
    nothing is stored for the vanilla game itself."""
    path = "poketool/pokegra/pl_pokegra.narc"
    if path not in rom.paths or not VANILLA_PICTURES.exists():
        return {}
    files = archive(rom.file(path))
    vanilla = json.loads(VANILLA_PICTURES.read_text(encoding="utf-8"))
    found = {}
    for number in range(1, count + 1):
        picture = pokemon_front(files, number)
        if picture is None or hashlib.sha1(picture.tobytes()).hexdigest() == vanilla.get(str(number)):
            continue
        found[str(number)] = "data:image/png;base64," + base64.b64encode(png_of(picture)).decode()
    return found


def write_picture_hashes(rom: Rom) -> None:
    """Records a hash of each Pokémon's picture in this game, as the vanilla ones (run on the vanilla game only)."""
    files = archive(rom.file("poketool/pokegra/pl_pokegra.narc"))
    hashes = {str(n): hashlib.sha1(pokemon_front(files, n).tobytes()).hexdigest() for n in range(1, SPECIES + 1)}
    VANILLA_PICTURES.write_text(json.dumps(hashes, indent=0), encoding="utf-8")
    print(f"wrote {len(hashes)} picture hashes to {VANILLA_PICTURES}")


def game_types(lines: list[str] | None) -> list[str]:
    """The game's own names for its 18 types (a hack may rename one: Renegade Platinum's Fairy is the vanilla game's "???"), else the usual ones."""
    if lines and len(lines) == len(TYPES) and lines[0].strip().lower() == "normal":
        return [one.strip().title() if one.strip().isupper() and one.strip() != "???" else one.strip() for one in lines]
    return TYPES


def read_forms(personal: list[bytes], learnsets: list[bytes], names: list[str], moves: dict, types: list[str]) -> dict:
    """The forms that have an entry of their own, as {species number: {"base": name of the first form, "forms": [...]}}.
    A form's own entry says its stats, types, abilities and which moves and TMs it learns; the rest it shares with its species."""
    first = SPECIES + 3  # after the Egg and the Bad Egg
    found: dict[str, dict] = {}
    entry = first
    for species, (base, others) in FORMS.items():
        forms = []
        for name, art in others:
            if entry >= len(personal):
                break
            data = personal[entry]
            learned = []
            for at in range(0, len(learnsets[entry]) - 1, 2):
                value = struct.unpack_from("<H", learnsets[entry], at)[0]
                if value == 0xFFFF:
                    break
                learned.append([value >> 9, value & 0x1FF])
            bits = int.from_bytes(data[28:44], "little")
            form = {
                "name": name, "art": art, "stats": list(data[0:6]),
                "types": [types[data[6]]] if data[6] == data[7] else [types[data[6]], types[data[7]]],
                "abilities": list(dict.fromkeys(a for a in (data[22], data[23]) if a)),
                "learns": learned, "machines": [index + 1 for index in range(100) if bits >> index & 1],
            }
            if name in ROTOM_FORM_MOVES and str(ROTOM_FORM_MOVES[name]) in moves:
                form["formMove"] = ROTOM_FORM_MOVES[name]
            forms.append(form)
            entry += 1
        if forms:
            found[str(species)] = {"base": base, "forms": forms}
    return found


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


def type_chart(rom: Rom, types: list[str]) -> dict:
    """How each attacking type does against each defending type, from the battle overlay: {"types": the game's types in its own order (the placeholder "???" left out),
    "effects": [[attacker, defender, 0 | 0.5 | 2], ...] for every matchup that is not 1}. The table is rows of three bytes that end with 0xFF; a 0xFE row halfway marks the
    matchups Foresight ignores (the Ghost immunities), which count as ever when nothing ignores them. Empty when the table is not found, or does not know one of the game's
    types (a hack's new type, whose matchups are kept somewhere else: Renegade Platinum's Fairy), so a page keeps its own chart rather than call that type neutral."""
    from rom_probe import overlays

    for _, (_, blob) in sorted(overlays(rom).items()):
        at = blob.find(TYPE_TABLE_START)
        if at < 0:
            continue
        effects: list[list] = []
        while at + 3 <= len(blob) and blob[at] != 0xFF:
            attacker, defender, how = blob[at:at + 3]
            at += 3
            if attacker == 0xFE:
                continue
            if attacker >= len(types) or defender >= len(types) or how not in TYPE_MULTIPLIER:
                effects = []
                break
            effects.append([types[attacker], types[defender], TYPE_MULTIPLIER[how]])
        known = {one for row in effects for one in row[:2]}
        if len(effects) > 50 and all(one in known for one in types if one != "???"):
            return {"types": [one for one in types if one != "???"], "effects": effects}
    return {}


def read_dex(rom: Rom, machines: list[int]) -> dict:
    """The dex of a Generation 4 game. `machines` is the move each TM then HM teaches (see machine_moves)."""
    names, at = banks_like(rom, {"species": (490, 620, "Bulbasaur"), "moves": (460, 480, "Pound"),
                             "abilities": (120, 130, "Stench"), "items": (400, 600, "Master Ball"), "types": (18, 18, "Fighting")})
    types = game_types(names.get("types"))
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
    straight = lambda text: text.lower().replace("\u2019", "'")  # noqa: E731  (the baseline's apostrophe is the curly one)
    spelled = {straight(one["name"]): one["name"] for one in json.loads(
        (ROOT / "tracker" / "data" / "gen4.json").read_text(encoding="utf-8"))["species"].values()}
    names["species"] = [spelled.get(straight(line), line.title()) if line.isupper() else line for line in names["species"]]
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
        moves[str(number)] = [names["moves"][number], types[kind], CATEGORIES[category], power if power > 1 else None,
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
    chart = type_chart(rom, types)
    species = {}
    used_abilities: set[int] = set()
    for number in range(1, SPECIES + 1):
        data = personal[number]
        stats = list(data[0:6])
        kinds = [types[data[6]]] if data[6] == data[7] else [types[data[6]], types[data[7]]]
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
            "name": names["species"][number], "stats": stats, "types": kinds, "abilities": abilities,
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
    shops = read_shops(rom, names["items"])
    return {
        # Forms with an entry of their own (Deoxys, Wormadam, Giratina, Shaymin, Rotom), the shops, and the pictures of Pokémon a hack redrew.
        "forms": read_forms(personal, learnsets, names["species"], moves, types), **({"shops": shops} if shops else {}),
        "ownSprites": own_sprites(rom, SPECIES),
        "species": species, "moves": moves, "machines": machines, "evolveFriendship": FRIENDSHIP_TO_EVOLVE,
        "abilities": {str(a): names["abilities"][a] for a in sorted(used_abilities) if a < len(names["abilities"])},
        "abilityEffect": effect_of,
        # What an ability does outside battle (Static, Synchronize, Compound Eyes...), read from the game's code (tools/ability_words.py).
        "abilityField": {str(a): NONCOMBAT[a] for a in sorted(used_abilities) if a in NONCOMBAT},
        # Groups of moves an ability names (one-hit KO, draining: the ability's text links to them), and what Pickup finds.
        "groups": groups, **({"pickup": pickup} if pickup else {}),
        # How the types match up, from the game's own table (a hack may change it).
        **({"typeChart": chart} if chart else {}),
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
    parser.add_argument("--write-picture-hashes", action="store_true", help="record this (vanilla) game's pictures as the ones a hack is compared with")
    args = parser.parse_args()
    from build_map_pack import machine_moves

    rom = Rom(args.rom)
    if args.write_picture_hashes:
        write_picture_hashes(rom)
        return
    dex = read_dex(rom, machine_moves(rom.program(), 467))
    import json

    print(f"{len(dex['species'])} species, {len(dex['moves'])} moves, {len(dex['machines'])} machines, "
          f"{len(json.dumps(dex)) / 1024:.0f} KB; {sum(len(v['forms']) for v in dex['forms'].values())} forms, "
          f"{len(dex.get('shops', {}).get('special', []))} special shops, {len(dex['ownSprites'])} redrawn pictures")
    if args.check:
        sys.exit(1 if check(dex) else 0)


if __name__ == "__main__":
    main()
