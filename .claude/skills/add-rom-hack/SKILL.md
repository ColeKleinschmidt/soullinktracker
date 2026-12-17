---
name: add-rom-hack
description: Add a Pokémon ROM hack (Renegade Platinum, Sacred Gold / Storm Silver, Blaze Black 2 / Volt White 2, randomizer seeds and others) to the soul link tracker on top of its already-supported base game, by extracting what the hack changed and proving it against the hack's own documentation. Use when the owner names a hack, sends a hack's ROM, or asks how a hack would be supported.
---

# Add a ROM hack

A hack is its base game with tables changed, sometimes with maps, species, moves or types added. The work is finding exactly what changed and making every screen use the hack's data. The base game must be fully supported first (the `add-game` skill); if it is not, do that first.

## What to ask for

1. The hack ROM and the matching vanilla ROM of the base game (same region). Only ever read; never copy, upload or commit them.
2. The hack's name and exact version (hacks change between versions).
3. The hack's documentation: changelog, Pokémon changes (stats, types, abilities, learnsets), move changes, type chart changes (Fairy), encounter tables, trainer documents (gym leader teams per difficulty), item locations, new evolution methods. This is the oracle; without it the extraction cannot be checked.
4. Whether the hack has difficulty modes, and which one the owner plays.

## The steps

### 1. Identify it

`rom_probe.py HACK info` and `rom_probe.py VANILLA info`. The game code is usually the base game's, so record the SHA-1 of both and note the hack version. The map pack fingerprint will tell them apart.

Choose the id: `renegade-platinum`, `sacred-gold`, `storm-silver`, `blaze-black-2`, `volt-white-2`. A randomizer seed is per seed: decide with the owner whether each seed is its own id or whether the app reads the data from each player's ROM at run start.

### 2. Find everything that changed (the diff)

Compare the two ROMs file by file:

```python
import sys; sys.path[:0] = ["tools", "."]
from nds_rom import Rom, archive
a, b = Rom(VANILLA), Rom(HACK)
for name in sorted(set(a.paths) | set(b.paths)):
    if name not in a.paths or name not in b.paths:
        print("only in one:", name); continue
    x, y = a.file(name), b.file(name)
    if x == y: continue
    if x[:4] == b"NARC" and y[:4] == b"NARC":
        xs, ys = archive(x), archive(y)
        changed = [i for i in range(max(len(xs), len(ys))) if i >= len(xs) or i >= len(ys) or xs[i] != ys[i]]
        print(f"{name}: {len(xs)} -> {len(ys)} files, {len(changed)} changed")
    else:
        print(f"{name}: changed ({len(x)} -> {len(y)} bytes)")
```

Also compare the main program and each overlay (`rom_probe.overlays`), since hacks often patch code tables (type chart, hidden items, starter choice). The list of changed files is the list of extractors that must read the hack instead of the baseline. Write it into `docs/games/<id>.md`.

Typical changes and where they land (Gen 4 names):

| Change | File(s) | Effect on the app |
|---|---|---|
| Base stats, types, abilities | `pl_personal.narc` | species types, Team Builder, wild held items |
| Learnsets | `wotbl.narc` | trainer Pokémon's default moves |
| Evolutions | `evo.narc` | families (the dupes rule) |
| Moves (power, type, accuracy, category) | `pl_waza_tbl.narc` | move details everywhere |
| Type chart, Fairy type | battle overlay | `chart` on the profile, type colours and icons |
| Wild encounters | `pl_enc_data.narc` | map pack (rebuild) |
| Trainers | `trdata.narc`, `trpoke.narc` | Trainers screen, level caps |
| Items on the map | scripts, the hidden item table, events | map pack items; run `tools/find_gift.py HACK --all` and `tools/find_gift.py BASE --all` and compare: a moved or new hand-over shows as a different place or giver |
| Shops and prizes | the main program's shop tables, the Game Corner's and Battle Frontier's prize tables | `dex.shops` (`read_shops`, `prize_shops`): a hack that changes a stock or a price is read; check the prize shops against the hack's documentation |
| Gifts and statics | zone scripts | specials (PokeAPI does not know hacks: extract or write by hand from the docs) |
| Text (names) | message banks | names of anything renamed |
| New species | personal count grows | `pk4.decode`'s species cap, sprites (PokeAPI has none for fakemon) |

### 3. Data from the ROM, not PokeAPI (types change: Renegade Platinum's Luxray is Electric/Dark)

The Pokémon pages (see `TODO.md`, "Main next task") show each species' stats, types, abilities, learnsets, TMs and evolutions for the game, with the hack's changes from vanilla highlighted; that diff is exactly this step's output. **How it is built:** pass the vanilla game with `--vanilla` when building the hack's pack (`build_map_pack.py ROM --vanilla VANILLA_ROM`, or `update_trainers.py ROM --vanilla VANILLA_ROM --database ...`): `diff_dex()` in `tools/build_dex.py` compares the two dexes and the pack's `dex.changes` holds only what differs (per species: name, base stats, types, abilities, catch rate, exp, EV yield, held items, gender, growth, egg groups, friendship, egg cycles, evolutions, and the moves added or removed by level, TM or HM and breeding; per move: type, category, power, accuracy, PP). A Pokémon with changes (or one that learns a changed move) gets an **Updates** tab on its page; a vanilla game has none. **Redrawn Pokémon need no flag**: the build compares each front picture with `tools/data/vanilla_pokegra_platinum.json` and stores only the changed ones in `dex.ownSprites` (check the count it reports is the hack's own list, not hundreds: if every picture differs the hash file is for another region or layout). Forms, shops and the item pages are read from the hack the same way, so a hack's own shops and prices show. Check the diff against the hack's documentation, since the page will show it to players as fact.

PokeAPI describes vanilla games. For a hack, the game data file must be extracted from the hack's ROM (see `add-game` phase 4): run the extractor on vanilla first and require it to equal the baseline, then run it on the hack. Save the result as the hack's data (`tracker/data/<id>.json`, or the baseline plus an override file of only the changes), and make `GameData` load it for runs of that game.

### 4. Map pack

Build the hack's own pack (`build_map_pack.py HACK --publish`). Encounters, trainers and items come from the hack. If the hack did not change maps, the pictures are the same as the base game's and the map editor's edits could be copied from the base pack (decide with the owner). Specials: the PokeAPI file is wrong for a hack; extract gifts and statics from scripts or write `tools/data/special_<id>.json` from the hack's documentation, with a `"source"` note on each entry.

### 5. Trainers and difficulty

Hacks rebalance trainers heavily; key trainer teams are what players look up most. Check every gym leader, Elite Four member and champion against the hack's trainer document. If the hack has difficulty modes, they are usually separate trainer entries or a variable chosen in game; record which numbers belong to which mode and make the level cap follow the player's mode (ask the owner how they want it chosen).

### 6. Profile

`defineGame(base, { id, title, chart, ... })` in `web/src/preview/games.ts`: only what differs (title, logo null or the hack's logo with permission, the Fairy chart if added). Add a banner theme group if wanted.

### 7. Verify against the hack's documentation

Every number the screens show for at least: all key trainers, ten wild areas, the starters, ten changed species (types, abilities, stats), every changed move the docs list, the type chart. Record the checks in the notes file.

### 8. Playing together

The in-game features are off for a hack that changes the game's program, until it is checked: compare `tools/rom_probe.py HACK program` with the base game's, then follow the `add-multiplayer` skill.

## Common hack facts to check (do not assume)

- Fairy type added (Renegade Platinum, Sacred Gold / Storm Silver, Blaze Black 2 / Volt White 2 all add it in their recent versions): new type id, chart rows, some species retyped, Fairy moves.
- Physical/special split already exists in Gen 4 and 5; hacks may change individual moves' categories.
- Many hacks make every Pokémon obtainable, so wild tables change almost everywhere.
- Trade evolutions are usually replaced with level or item evolutions.
- Some hacks change the hidden item table, berry patches and gifts.
- Starter choices may change; update `STARTERS` for the hack's id.
