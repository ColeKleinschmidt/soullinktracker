# Phase 4: game data (species, moves, abilities, items, type chart, locations)

Goal: every name and number the screens show comes from data that is right for this game. For vanilla games that is the PokeAPI baseline; for hacks it must be extracted from the ROM, because hacks change stats, types, moves and the type chart.

## The data file today: `tracker/data/gen4.json`

Built by `tools/build_data.py` from PokeAPI's CSV files, committed, read by `tracker/game_data.py` (`GameData`) and by the map builder. Keys:

| Key | Shape | Example |
|---|---|---|
| `species` | `{number: {name, types, growth, family}}` | `"387": {"name": "Turtwig", "types": ["Grass"], "growth": 4, "family": 203}` |
| `forms` | `{"species:form": types}` for forms whose types differ | `"413:1": ["Bug", "Ground"]` |
| `base_hp` | `{number: base HP as of Gen 4}` | used for full HP in boxes |
| `growth` | `{curve: [experience needed for each level]}` | 6 curves |
| `moves` | `{number: name}` | `"33": "Tackle"` |
| `move_info` | `{number: [type, category, fixed damage, power, accuracy, PP]}` as of Gen 4 | `["Normal", "physical", false, 35, 95, 35]` |
| `abilities`, `items`, `natures` | names by number (natures as a list) | |
| `locations` | `{number: place name}`, 0 is "Mystery Zone" | Platinum's met-location list |
| `source` | attribution | |

`build_data.py` undoes later changes so the values are Gen 4's: it applies `pokemon_types_past` (no Fairy), `move_changelog` entries from after version group 10, Gen 4 base HP. `family` is PokeAPI's evolution chain id (used for the dupes rule).

## For a new vanilla game

- **Same generation** (Diamond/Pearl, HeartGold/SoulSilver): the species, moves and abilities are the same as Platinum's. What differs: **locations** (each game has its own met-location list; HeartGold/SoulSilver's includes Johto and Kanto), and a few items. Extract the location list from the game's own text bank (phase 1) rather than PokeAPI, because its order is the number the Pokémon records, and that order is per game. Store per-game location lists; do not overwrite Platinum's.
- **New generation** (Gen 5): a new baseline file, `tracker/data/gen5.json`, built by a generalised `build_data.py --generation 5` (version groups 11 and 12 are Black/White and Black 2/White 2 in PokeAPI). Gen 5 stores move category per move (already in PokeAPI), has 649 species, 164 abilities, its own items. Never edit `gen4.json` for this.

## Extracting from the ROM (needed for every hack, and as the oracle check)

Write one extractor per family that outputs exactly the baseline's shape. Gen 4 sources (Platinum names; verify layouts against the decompilation's structs):

| Data | File | Layout (Gen 4, expected; check `include/struct_defs` in the decomp) |
|---|---|---|
| Species stats | `poketool/personal/pl_personal.narc` | One file per species. Bytes 0 to 5 base stats (HP, Atk, Def, Spe, SpA, SpD), 6 and 7 types, 8 catch rate, 9 base experience, 10 and 11 EV yield, 12 and 14 held items (u16), 16 gender ratio, 17 egg cycles, 18 base friendship, 19 growth curve, 20 and 21 egg groups, 22 and 23 abilities, then TM compatibility bits. The map builder already reads bytes 12/14 (held items) and 22/23 (abilities). |
| Learnsets | `poketool/personal/wotbl.narc` | u16 entries: move = value & 0x1FF, level = value >> 9, ending 0xFFFF (`learned_moves` in the map builder). |
| Evolutions | `poketool/personal/evo.narc` | Rows of method, parameter, target. Families come from following them. |
| Moves | `poketool/waza/pl_waza_tbl.narc` | One file per move: effect, category, power, type, accuracy, PP, effect chance, target, priority, flags. |
| Items | `itemtool/itemdata/pl_item_data.narc` + item names bank | |
| Names | message banks (phase 1) | species, moves, abilities, items, locations |
| Type chart | A battle overlay (Platinum: overlay 16 at 0x33b94) | 3-byte rows (attacking type, defending type, multiplier: 0, 5 or 20 for ×0, ×0.5, ×2), 108 rows, then `FE FE 00` and the Foresight rows (Normal and Fighting into Ghost), ending at 0xFF; 111 rows in all. Gen 4 type numbers: Normal 0, Fighting 1, Flying 2, Poison 3, Ground 4, Rock 5, Bug 6, Ghost 7, Steel 8, ??? 9, Fire 10, Water 11, Grass 12, Electric 13, Psychic 14, Ice 15, Dragon 16, Dark 17. Find it by its first rows, which every vanilla Gen 3/4 chart shares: `rom_probe.py ROM find 0005050008050a0a05 --where all` (a `table` scan is too noisy here, because rows of zeros fit). A hack that adds Fairy adds a type number and rows. |

### The oracle check (do this before trusting an extractor)

Run the extractor on the **vanilla** ROM and compare its output with the PokeAPI baseline, field by field. Every mismatch is an extractor bug until proven otherwise (there are a handful of real data differences between versions; record each one in the notes with the reason). Only after the vanilla ROM matches exactly do you run it on a hack.

## Type chart in the web app

`web/src/preview/battle.ts` has `GEN4_CHART` (`TYPES` and a hand-written `CHART`), used by the Team Builder and battle views through the game profile (`chart` in `games.ts`). Gen 5 uses the same 17 types and matchups as Gen 4. A hack with Fairy needs a new chart (and a Fairy colour and type icon, `typeColors.ts`, `summary.tsx` `TYPE_ART`), built from the extracted chart and set on the hack's profile, not by editing `GEN4_CHART`.

## Reading it: `tools/build_dex.py` (Platinum, done)

`read_dex(rom, machines)` returns the pack's `dex`; `build_dex.py ROM --check` compares it with the vanilla baseline. Layouts as verified on Platinum (all in `poketool/`):

- **`personal/pl_personal.narc`**, 44 bytes per species (entry n is species n; entries after 493 are forms): 0 to 5 base stats HP, Atk, Def, Spe, SpA, SpD; 6 and 7 types (Gen 4 numbers, 9 is ???); 8 catch rate; 9 base exp; 10 and 11 a u16 of EV yields (2 bits each in the same order); 12 and 14 held items (u16 each); 16 gender (0 male only, 254 female only, 255 none, else female chance (n + 1) / 256); 17 egg cycles; 18 friendship; 19 growth (0 Medium Fast, 1 Erratic, 2 Fluctuating, 3 Medium Slow, 4 Fast, 5 Slow); 20 and 21 egg groups (1 Monster, 2 Water 1, 3 Bug, 4 Flying, 5 Field, 6 Fairy, 7 Grass, 8 Human-Like, 9 Water 3, 10 Mineral, 11 Amorphous, 12 Water 2, 13 Ditto, 14 Dragon, 15 Undiscovered); 22 and 23 abilities; 28 to 43 a 128-bit field, bit i is TM i + 1 for 92 TMs, then 8 HMs.
- **`personal/wotbl.narc`**: per species u16 entries, move = value & 0x1FF, level = value >> 9, ending 0xFFFF.
- **`personal/evo.narc`**: per species seven 6-byte entries (method u16, parameter u16, target u16). Methods verified on Platinum: 1 friendship, 2 friendship by day, 3 friendship at night, 4 level, 5 trade, 6 trade holding an item, 7 use an item, 8 to 10 level with Attack above, equal to, below Defense, 11 and 12 Silcoon and Cascoon (personality), 13 Ninjask, 14 Shedinja, 15 beauty, 16 and 17 use an item on a male or female, 18 and 19 level holding an item by day or night, 20 level knowing a move, 21 level with a species in the party, 22 and 23 level as a male or female, 24 to 26 near a magnetic field, the Moss Rock, the Ice Rock.
- **`waza/pl_waza_tbl.narc`**, 16 bytes per move (entry n is move n): 2 category (**0 physical, 1 special, 2 status** in Gen 4), 3 power (**1 means it varies**: Return, Flail, Grass Knot), 4 type, 5 accuracy, 6 PP.
- **Egg moves**: a list in an overlay (Platinum: overlay 5 at 0x29222, 198 species, 1,711 moves): the number 20000 + a species, then that species' moves, then the next species, ending in 0xFFFF. `egg_moves()` in `build_dex.py` finds it as the longest run of rising species markers. Egg moves are listed under the *first stage* of each line (Bulbasaur, not Venusaur), so the page of an evolved Pokémon shows its line's list.
- **Ability text**: the game's own text (the message bank two after the ability names; one between is the names in capitals) is vague, so `tools/fetch_ability_text.py` writes `tracker/data/gen4_abilities.json` (PokeAPI's short effects, using its change log for abilities that worked differently before Generation 5, **cut to the first sentence or two** by `brief()`: the change log's entries are paragraphs of corner cases, which the owner called comically long). The same file keeps Platinum's own English text for each ability (`game`, from PokeAPI's flavour text), so the dex only stores the game's words (`abilityText`) for an ability a hack reworded. Gen 4's personal data lists a single-ability Pokémon's ability in both slots, so the dex lists each ability once. **Evolution by friendship** needs the friendship number (220 in Generation 4), which the game keeps in its program rather than a table: `build_dex.py` writes `FRIENDSHIP_TO_EVOLVE` as `dex.evolveFriendship`, and a hack that changes it must be set by hand from its documentation. **Legendary and Mythical**: the game has no flag for them, so `build_dex.py` has the Generation 4 lists by national number (`LEGENDARY`, `MYTHICAL`) and writes `rarity` on those species; another generation adds its own numbers. The dex stores both (`abilityEffect` for the vanilla numbers, `abilityText` for the game's words). A hack's changed or new ability has only the game's text until someone writes its numbers: check the hack's documentation.
- **Ability wording** is `tools/ability_words.py` (one short line per Generation 4 ability, numbers marked `{+..}` / `{-..}`, weather as "sun"/"rain", "one-hit KO" hyphenated); `fetch_ability_text.py` uses it over PokeAPI's text, and `fetch_ability_text.py --words-only` re-applies it to `gen4_abilities.json` without downloading. A hack's new abilities (no entry) keep PokeAPI-style text tidied by `tidy()`, or the game's own words.
- **What Pickup and Honey Gather find (`dex.pickup`)** is read from the battle overlay (overlay 16 in Platinum EU). **Found by shape**: the running totals `30 40 50 60 70 80 90 94 98` (Pickup's nine common-item chances, as bytes); **Honey Gather's ten chances `5 10 … 50`** follow them after three padding bytes; the 18-item common list lies `0x43C` bytes before, the 11-item rare list `0x518` before (u16 item numbers, checked to be real items with few repeats). Pickup picks a common item from the nine starting at `level bracket` ((level-1)//10) with chances 30,10,10,10,10,10,10,4,4 and a rare one from the two at the bracket with 1% each (the game's 10% chance of finding anything is in code and is in the ability text). **Platinum's common list differs from Diamond and Pearl's** (Dusk, Shiny and Dawn Stones instead of Sun, Moon and the Heart Scale), which is why it must be read from the game. `dex.groups` holds groups of moves an ability names, each **every move whose battle effect number equals that of a reference move** (`MOVE_GROUPS` in `build_dex.py`, by vanilla move number): `ohko` (Guillotine: effect 38, so Horn Drill, Fissure and Sheer Cold) and `drain` (Absorb, Dream Eater and Leech Seed: effects 3, 8 and 84, so Mega Drain, Giga Drain, Leech Life and Drain Punch too). A hack's new moves with the same effect are included. `dex.itemInfo[id] = [description, price]` (descriptions: the item message bank before the names; price: the first u16 of `pl_item_data.narc`) and `dex.moveInfo[id] = [description, priority, effect chance, contact]` (descriptions: the move message bank before the names; waza bytes 10, 7 and 11 bit 0) feed the Items and Moves tabs. `dex.items` holds every real item.
- **What abilities do outside battle** (`dex.abilityField`) is `NONCOMBAT` in `tools/ability_words.py`, written from the decompilation (`src/overlay006/wild_encounters.c`: `ModifyEncounterRateWithFieldParams`, `GetWildMonLevel`, `GetNatureForWildMon`, `TryGetSlotForTypeMatchAbility`, `FirstMonAbilityPreventsEncounter`; `src/pokemon.c`: `Pokemon_GiveHeldItem`; `src/overlay005/daycare.c`: `Party_GetEggCyclesToSubtract`). It is the vanilla game's: a hack that changes the code is not noticed, so check the hack's notes. Another generation's list goes in the same way.
- **Pseudo-legendary** Pokémon (`PSEUDO`: 149, 248, 373, 376, 445 in Generation 4) get `rarity: "pseudo"` like the legendary and mythical lists; another generation's list goes in the same way.
- **Spelling**: the game runs words together ("SolarBeam", "GrassWhistle", "Compoundeyes"). `build_dex.py` uses the baseline's spelling where its name matches ignoring spaces and capitals, and otherwise puts a space before each inner capital (a hack's own new move gets "Solar Beam"-style spacing, though names like "Compoundeyes" cannot be guessed).
- **Names** are in message banks found by content, and Pokémon names are stored in capitals (keep the baseline's spelling where it knows the name: Mr. Mime, Farfetch'd).
- **TM and HM moves**: `machine_moves()` in `build_map_pack.py` (see `07-items.md`).

**Oracle result (Platinum):** all 493 names, types and base HP equal the baseline. The 12 move differences are the baseline's mistakes, not ours: PokeAPI's Gen 4 reconstruction has the wrong PP for Recover, Softboiled, Rest, Milk Drink, Slack Off and Roost (the game says 10), Mind Reader (5), power for Luster Purge (70) and Punishment and Hidden Power (variable), the name Curse's type (`???`), and Farfetch'd's apostrophe. Always check a difference against the game and Bulbapedia before blaming the extractor.

## What the data is for: the Pokémon pages (the owner's plan)

The extracted data feeds a Pokémon page for every species of the game, shown when a Pokémon is clicked (party, PC, trainer teams, encounter lists) and in a searchable Pokémon tab: types, abilities, base stats, level-up moves with levels, TMs and HMs it can learn, evolutions, where it can be caught, and, for a hack, what changed from vanilla. **It is meant to replace every outside wiki**, so a game is not finished until this data is extracted from the ROM per game (types, stats, learnsets and the TM and HM lists included), kept alongside a vanilla copy, and everything that shows a type or a stat reads it. Never read types, stats or moves from `gen4.json` for a hack: a hack's Luxray can be Electric/Dark. Details and order of work: `TODO.md`, "Main next task".

## Gate

- Vanilla extraction equals the baseline exactly (or each difference is explained in the notes).
- Locations: every met-location number a real save produces has the right name.
- The type chart in the profile matches the extracted one.
