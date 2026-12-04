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

## What the data is for: the Pokémon pages (the owner's plan)

The extracted data feeds a Pokémon page for every species of the game, shown when a Pokémon is clicked (party, PC, trainer teams, encounter lists) and in a searchable Pokémon tab: types, abilities, base stats, level-up moves with levels, TMs and HMs it can learn, evolutions, where it can be caught, and, for a hack, what changed from vanilla. **It is meant to replace every outside wiki**, so a game is not finished until this data is extracted from the ROM per game (types, stats, learnsets and the TM and HM lists included), kept alongside a vanilla copy, and everything that shows a type or a stat reads it. Never read types, stats or moves from `gen4.json` for a hack: a hack's Luxray can be Electric/Dark. Details and order of work: `TODO.md`, "Main next task".

## Gate

- Vanilla extraction equals the baseline exactly (or each difference is explained in the notes).
- Locations: every met-location number a real save produces has the right name.
- The type chart in the profile matches the extracted one.
