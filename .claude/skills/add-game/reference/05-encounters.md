# Phase 5: wild and special encounters

Goal: for every area, the app lists every Pokémon a player can meet there, by method and time, with levels and odds; plus every gift, static, trade, egg and roamer, attached to the place it is obtained. Soul link rules depend on this: it decides what "the encounter for this area" is.

## Wild encounters in Platinum: `encounter_table()` in `tools/build_map_pack.py`

One file per table in `fielddata/encountdata/pl_enc_data.narc`, 424 bytes = 106 little-endian u32 words. Map headers point to it (field 8; 0xFFFF means none).

| Words | Meaning |
|---|---|
| 0 | Grass encounter rate (0 = no grass table) |
| 1 to 24 | 12 grass slots as (level, species) pairs |
| 25, 26 | Swarm species (replace slots 0 and 1) |
| 27, 28 | Day species (replace slots 2 and 3) |
| 29, 30 | Night species (replace slots 2 and 3) |
| 31 to 34 | Poké Radar species (slots 4, 5, 10, 11) |
| 35 to 50 | Dual-slot (GBA cartridge) replacements, not used by the app |
| 51 | Surf rate, then 5 slots of (max level << 8 | min level, species) |
| 73, 84, 95 | Old Rod, Good Rod, Super Rod rates, each followed by 5 slots |

Slot odds (`LAND_ODDS`, `WATER_ODDS`, `ROD_ODDS`): grass 20, 20, 10, 10, 10, 10, 5, 5, 4, 4, 1, 1; surf and Old Rod 60, 30, 5, 4, 1; Good and Super Rod 40, 40, 15, 4, 1. `rows()` merges slots by species and adds their odds.

The pack stores, per area, a list of tables (one per map of the area, so a cave's floors stay separate): `{grass: {rate, morning, day, night, swarm, radar}, surf, oldRod, goodRod, superRod}`, each a list of `[species, min, max, chance]`. Identical tables are stored once. `web/src/preview/mapPack.ts` (`AreaTable`) is the shape the screens read; `Encounters.tsx` shows it with method and time filters.

## Expected changes for other games

- **Diamond/Pearl**: same 424-byte layout, files `d_enc_data.narc` and `p_enc_data.narc` (one per version).
- **HeartGold/SoulSilver**: different layout. Grass slots have separate species for morning, day and night for all 12 slots, plus rock smash, Headbutt trees (a separate data set keyed by tree), Bug-Catching Contest, Safari Zone (by area and placed objects), swarms by day, and radio-dependent slots (Hoenn and Sinnoh sound). Expect a new `encounter_table` for that family and new keys in `AreaTable` (for example `rockSmash`, `headbutt`), each with a label and icon in `Encounters.tsx`.
- **Black/White and Black 2/White 2**: seasons (some areas change per season), grass, dark grass, rustling grass, surfing, rippling water, fishing, rippling fishing, dust clouds, shadows on bridges, hidden grottoes (B2W2). Expect a table per season and new method keys.

For every new method: add it to the pack's table shape, to `AreaTable` in `mapPack.ts`, and to `Wild` in `Encounters.tsx` (filter chip, icon, heading). Keep the "Grass & Caves" style grouping so screens stay one line of filters.

## Checking encounters

For at least ten areas covering every method and time (a route with day/night differences, a cave with floors, a surfing route, each rod, a swarm, a radar area), compare the app's list against Bulbapedia or Serebii, species by species, including level ranges and percentages. Write the areas you checked into the notes file.

## Special encounters: `tools/fetch_special_encounters.py`

Gifts, statics, trades, roamers, honey trees and daily slots are not in the wild tables. Today they come from PokeAPI's encounter data, filtered to version `platinum` and region `sinnoh`, written to `tools/data/special_platinum.json` (place name to list of `{species, id, method, min, max, chance, conditions}`). Methods kept: `gift`, `gift-egg`, `static`, `npc-trade`, `roaming-grass`, `roaming-water`, `honey-tree`, `pokeflute`, plus the daily-slot conditions (`great-marsh-daily-slot-`, `backlot-mentioned`).

The map builder attaches them to areas by place name (`kinds`: Gift, Egg, Static, Trade, Honey tree, Daily), merges duplicates per species, puts roamers in the pack's `roaming` list (`[species, low, high, conditions]`: what makes it start roaming, as the special encounters' conditions; Mesprit: after Team Galactic is beaten on Mt. Coronet; a pack built before they were kept has the first three only), and moves fossil revivals to the Mining Museum.

For a new game:

1. Generalise the script to take the version and region (`--version heartgold --region johto` and Kanto for HeartGold/SoulSilver).
2. Write `tools/data/special_<id>.json` and point the builder at the game's file.
3. Check the place names match the game's own area names; where PokeAPI uses a different name, add a mapping rather than renaming areas.
4. Check against Bulbapedia's list of in-game gifts and static encounters for the game. PokeAPI misses some (event-only, story statics); add them to the JSON by hand with a `"source"` note.
5. Wording for conditions lives in `CONDITIONS` in `Encounters.tsx`; add the new game's condition names there.

## Starters and other "given" Pokémon

- The starter is a gift at the place it is given, on the same route as wild catches. `STARTERS` in `web/src/preview/AreaPlate.tsx` (Platinum: 387, 390, 393) gives it its own plate. Add the game's starters (HeartGold/SoulSilver: 152, 155, 158; Black/White: 495, 498, 501).
- Gifts, statics, eggs and trades do not count as the area's wild encounter: `isSpecialCatch` in `mapPack.ts` and `same_place_pairs(..., given)` in `tracker/links.py` (fed by `RunViews._given` from the pack's `special` lists) keep them apart. This works for any game whose pack lists its specials, so the special list must be complete.

## Gate

- Ten or more sampled areas match the oracle for every method and time.
- Every gift, static, trade, egg and roamer in the oracle's list appears in the pack, at the right place.
- The game's starters are in `STARTERS`.

## What a trade Pokémon holds

A trade's Pokémon holds a fixed item, not what its kind may hold in the wild. Platinum: `fielddata/pokemon_trade/fld_trade.narc`, one entry per trade, 20 little-endian 32-bit numbers: the species is the first, the held item the sixteenth, the species it asks for the twentieth (Abra holds an Oran Berry, Chatot a Leppa Berry, Haunter an Everstone, Magikarp a Lum Berry). The builder puts it on the trade's special row as `held`; `tools/update_trainers.py` patches it into a published pack. Gifts (`ScrCmd_GivePokemon` takes the held item as an argument in each script) are not extracted yet. For another game find its trade table (the decompilation's NPC trade structure) and prove an item by comparing with a wiki.

## How to get a gift or an egg

Each gift and egg row carries a `note` saying how to get it. `tools/fetch_gift_notes.py --database soullink_mock` takes it from Bulbapedia's page for the place (the Platinum row's tooltip in the table of Pokémon, then the Gift Pokémon sections, then any sentence on the page that says it is given), and `tools/data/gift_notes_manual.json` holds the few the wiki does not put in a sentence (the starters, Eevee, the fossils). The builder and `tools/update_trainers.py` put them in the pack. For another game, run the tool and read what it found before trusting it.
