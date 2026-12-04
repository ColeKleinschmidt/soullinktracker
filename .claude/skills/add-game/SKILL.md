---
name: add-game
description: Add a Pokémon game or ROM hack to the soul link tracker (reader, data, encounters, map pack, items, trainers, profile). Use when starting a new game or hack, or when one piece of a game's ROM data has to be found.
---

# Add a game or ROM hack

The process and its rules live in `docs/ADDING_A_GAME.md`. Read it first; this skill is the working order and the tricks that paid off on Platinum.

## Working order

1. **Identify and fingerprint.** `python tools/rom_probe.py <rom> info` gives the game code, revision and overlays. A hack shares its base game's code, so tell them apart by fingerprint.
2. **Start from the decompilation, not from the ROM.** For Gen 4/5 games, pret has decompilations (pokeplatinum, pokeheartgold, pokediamond). They name every struct and table. Read the struct (for example `include/data/field/hidden_items.h`) before searching, then find the table by its shape.
3. **Find tables by shape.** Describe one row and let the tool find it:
   - `rom_probe.py <rom> table "H:1-467 B:1-9 B:0-2 H:0 H" --min 100 --where arm9` found Platinum's hidden item table in under a second.
   - `rom_probe.py <rom> find 28000480 --where overlays` finds a byte pattern in the program or overlays (script commands, literals).
   - `rom_probe.py <rom> scripts 7b00` says which script files hold a command.
4. **Check against an oracle.** Counts and first entries must match the decompilation, a wiki, or the vanilla ROM. Write the check into the build so a hack's diff is trusted.
5. **Wire it into the pack.** `tools/build_map_pack.py` builds the map pack (areas, encounters, trainers, items); `tools/update_trainers.py` patches an existing pack in a database without redrawing pictures.
6. **Profile and tests.** Add the game to `web/src/preview/games.ts`, a mock run in `tools/seed_mock_run.py`, then update `docs/games/<id>.md` and `TODO.md`.

## What Platinum taught us (same for every game)

- Items lying on the ground are map objects (picture 87) whose script number picks a tiny script that sets item and count. Hidden items are map events of type 2 whose script number picks a row of a built-in table. Berry patches are objects (picture 100) whose number picks a row of a berry table. Items people hand over are `SetVar` pairs in a zone's own script file (the file number is in the map header).
- A zone's own scripts are numbered from 10000; the index into the zone's script table is the number minus 10000.
- Overlays and the main program may be compressed; `rom_probe.py` unpacks them. Scans that only read raw files miss tables in code.
- Do not guess a table's layout from one scan. If a scan finds nothing, relax one assumption at a time (row size, which field is the key, whether zero rows are allowed).
- The live reader must never drive the emulator's frame loop. Register a per-frame callback that returns at once, and spread any big read over many frames.

## Before calling a game done

Run the checklist at the bottom of `docs/ADDING_A_GAME.md`, and look at the result in the app: every area, every filter, with the real pictures. Pictures come from PokeAPI's sprite repository; check every item and Pokémon name that the ROM produces has a picture (names can be written as one word, such as TinyMushroom).
