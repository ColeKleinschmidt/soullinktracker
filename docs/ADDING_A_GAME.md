# Adding a game (or a ROM hack)

The goal of this app is to be the one place a soul link player looks while playing: their party and boxes, their partner's, the encounter map, the rules, the type chart and the move data. If a player has to tab out to a wiki, we have a gap. This page is the process for closing that gap for each new game, so every game is done the same way and what we learn is written down.

Platinum is the worked example. Everything below says where Platinum does it today.

Three Claude Code skills turn this page into a working playbook: [add-game](../.claude/skills/add-game/SKILL.md) (the phases, with a reference file for each), [find-rom-data](../.claude/skills/find-rom-data/SKILL.md) (finding and proving one table or structure) and [add-rom-hack](../.claude/skills/add-rom-hack/SKILL.md). [docs/games/platinum.md](games/platinum.md) is the filled-in notes file for Platinum.

## Rules that hold for every game

1. **Read the player's game in place.** Never upload or copy a ROM. Anything built from a ROM is derived data (names, tables, pictures), built once per game version, and shared.
2. **Region must never matter.** Find things by their structure, not by a fixed address or a US-only string. Test with at least one non-US copy before calling a game done.
3. **The ROM is the source of truth, a database is only the baseline.** PokeAPI and the wikis describe vanilla. A hack changes things, so the pipeline must read the ROM and compare it with the baseline, not trust the baseline.
4. **Every extractor needs an oracle.** Run it on the vanilla ROM and check it against independent data. If it disagrees, the extractor is wrong, not the data. This is how you know a hack's diff is real.
5. **The tracker must not lag the emulator.** The live reader is the one part that runs next to the game. Never poll near every frame. Anything heavy happens in the map or data pipeline, offline.
6. **Screens never assume a game.** They ask the run's profile ([games.ts](../web/src/preview/games.ts)). If a screen needs a fact that is not on the profile, add it to the profile.

## What a game needs

Each item is a separate piece of work with its own check. Do them in this order, because each depends on the one before.

| # | Piece | Platinum today | Done when |
|---|-------|----------------|-----------|
| 1 | **Identify** the game and version | `CPUE` check in [soullink_reader.lua](../lua/soullink_reader.lua) and [platinum.py](../tracker/platinum.py); fingerprint in the map pack | The tracker names the game from the ROM header or RAM, and a hack that shares a game code is told apart by fingerprint |
| 2 | **Live reader**: find the save in RAM | A base pointer plus fixed offsets for trainer, party, PC | Party, PC and trainer read correctly from a real save in DeSmuME, in a non-US copy too |
| 3 | **Pokémon decoder** | [pk4.py](../tracker/pk4.py) | Every species, move, ability, item, nature, gender, shiny and friendship value matches the game's own summary screen |
| 4 | **Game data**: species, moves, abilities, items, type chart | [gen4.json](../tracker/data/gen4.json), built by [build_data.py](../tools/build_data.py) | Extracted from the ROM and equal to the baseline for the vanilla game |
| 5 | **Encounter tables** | `encounter_table()` in [build_map_pack.py](../tools/build_map_pack.py) | Matches a wiki for several areas, at every time or season, and every method |
| 6 | **Special encounters**: gifts, statics, trades, daily and event spawns | [special_platinum.json](../tools/data/special_platinum.json), [fetch_special_encounters.py](../tools/fetch_special_encounters.py) | Every one-off Pokémon a player can get is listed against the place they get it |
| 7 | **Map pack**: names, areas, pictures | [build_map_pack.py](../tools/build_map_pack.py) | Areas are named and placed, nothing blank or wrong at the edges, encounters attach to the right area |
| 7b | **Items on the map**: ground, hidden, berry patches, gifts | `read_items()` in [build_map_pack.py](../tools/build_map_pack.py) | Every item a player can pick up is listed with its area (and its spot, outdoors), and counts match the decompilation |
| 8 | **Profile** in the web app | `platinum` in [games.ts](../web/src/preview/games.ts) | Type chart, PC size, sprites, level caps and rules come from the profile (the game's name and colour in the top bar come from its entry in `tracker/data/games.json`) |
| 9 | **Example and tests** | [seed_mock_run.py](../tools/seed_mock_run.py) | A mock run for the game opens in the preview and the Python and web tests pass |

## Process for each piece

Work in the same loop every time. It keeps the knowledge from living only in someone's head.

1. **Write down what you expect** before opening the ROM, in the game's notes file (see below). Expectations come from the previous game, the community research (pret decompilations, Project Pokémon, Bulbapedia, PokeAPI) and the data format docs.
2. **Find it by structure.** [rom_probe.py](../tools/rom_probe.py) does this from the command line (`table` describes one row and finds every place where that row repeats, `find` searches bytes, `scripts` finds script commands). Read the decompilation's struct first when there is one. Look for tables by their shape: a row size that repeats, a field that must stay under a known count, a string table with a known number of entries. [build_map_pack.py](../tools/build_map_pack.py) finds the map table with `map_headers()` by checking that every row's index fields stay in range. Do the same for new tables. This is what keeps regions from mattering.
3. **Check against an oracle.** Run the extractor on the vanilla ROM and compare with an independent source. Write the comparison as a test that you can run again on a hack.
4. **Record what you found** in the notes file: where it lives, the layout, the oddities, and what you could not verify.
5. **Only then** wire it into the pipeline and the app.

## The notes file for each game

Create `docs/games/<game-id>.md` for every game and keep it up to date as you go. It is the knowledge record. Use this template.

```
# <Game name>

- Game id: (the id stored on a run)
- Game codes / regions seen: (and which copies you tested)
- Generation and engine family: (what it shares with another game)
- Based on: (the vanilla game, for a hack)

## Reader
Where the save lives in RAM, how it is found, offsets, sizes, what moves between regions.

## Pokémon format
Party and box sizes, encryption, block order, what differs from the previous game.

## Data tables
Where species, moves, abilities, items and the type chart live in the ROM and their layout.

## Encounters
File layout, slot counts and odds, time of day or seasons, special methods.

## Specials
Gifts, statics, trades, daily spawns and how we list them.

## Map
How maps, matrices, areas and models are stored. What needed special drawing.

## Known gaps
What is unverified or not done, in plain words.
```

Do not write a fact into the notes file as true until it has been checked. Mark guesses as guesses.

## Per piece: what to do, and what to look out for

### 1 and 2. Identify the game and read the save
- Read the game code from the ROM header copy in RAM. Several regions share a layout but not an address, so find the save by following the game's own pointer, not by a fixed address, and validate it (for example the checksum or a sane trainer block) before trusting it.
- A hack usually keeps the base game's code. Tell them apart by fingerprint, never by the code alone. Renegade Platinum shares vanilla's code.
- Each game gets its own reader script and its own snapshot layout, picked by game code. The snapshot carries a format number so the server can reject one it does not understand.
- Test for lag in DeSmuME with the reader running, and test in a non-US copy.
- **The table `tools/data/reader_<game>.json` is the one place the offsets live now**: the helper (Python) and the game player in the page (`web/src/emulator/gameReader.ts`, which loads every `reader_*.json` by itself) both read it, so a new game needs its table and nothing in the web code to be *tracked* in the player. Keep them honest with the golden test: dump the browser emulator's RAM of a loaded save and run `tools/make_reader_fixture.py <dump.ram>` (it writes `web/src/emulator/fixtures/<game>.json`), and `gameReader.test.ts` checks that the TypeScript reader makes the same text as the Python one, byte for byte. The table's **`overlay` block** (where the game keeps its camera: offsets from the field system, then inside the camera struct, and the offset of an object's world position) is what draws the partner over the game (`partner.ts`); a game without one simply shows no partner figure. Check a new game's by projecting every person on a map onto the screenshot (see MULTIPLAYER_PLAN.md, Phase 1).

### 3. The Pokémon decoder
Compare against the game's own summary screen, not a database. Check a Pokémon with every field set: a shiny, a held item, a traded one, an egg, a nicknamed one, a non-English one.
- Generation 4 (Platinum, HeartGold, SoulSilver) shares one format, [pk4.py](../tracker/pk4.py). Expect the structure to match and the save locations to differ.
- Generation 5 (Black, White, Black 2, White 2) is a different format and a different party size. Expect to write a new decoder and to check the encryption and block order from scratch.
- The tracker's mapping from game numbers to names must use the game's own numbering, which can differ from the national dex for forms and from the hack's own additions.

### 4. Game data, including hacks
This covers types, base stats, abilities, move power, accuracy, PP, categories and the type chart. Hacks change all of these, and they are the reason the data cannot come from a database.

- **Vanilla baseline:** [build_data.py](../tools/build_data.py) builds the baseline from PokeAPI as it stood in that generation (it undoes later changes such as Fairy and move rebalances). A new generation gets its own baseline file, such as `tracker/data/gen5.json`, never an edit to an old one.
- **ROM extraction:** read species, moves, abilities, items and the type chart straight out of the ROM into the same file shape. Each game gets an extractor under `tools/` that outputs the same JSON as the baseline.
- **The diff is the hack:** run the extractor on a hack and on its vanilla base. The difference is the hack's changes. Save that diff as the hack's data override, so the game's data is "baseline, plus the changes".
- **The oracle:** extract from the vanilla ROM and require it to equal the baseline. Any mismatch is an extractor bug. Only after that passes is the extractor trusted on a hack.
- **Type chart:** also read from the ROM. A hack that adds a type (Fairy) adds rows and may add a type name, a color and an icon. The chart in the profile must come from this data, not from the hard-coded Generation 4 chart.
- **Move rules:** if a move's category follows its type (Generation 4) or is stored per move (Generation 5), the data file must say which. Do not hard-code the generation's rule in the screens.
- **Abilities and held-item effects** that the Team Builder uses must come from the game's data too. List the ones it relies on, and list any a hack changes.

### 5 and 6. Encounters and specials
- Find the encounter files by structure, as with the map table. Work out the slot counts and the odds per slot from the game's code or a trusted reference, and check them against the wiki.
- Know every encounter method the game has: grass by time or season, swarms, special radar or sound-based slots, surf, fishing rods, rock smash, headbutt, honey trees, hidden grottoes, dark grass, shaking spots, phenomena, Poké Radar chains. Each one needs a place in the encounter table format and a label in the app.
- Specials (gifts, statics, trades, roaming Pokémon, legendaries, daily spawns) are not in the wild tables. Build a list for each game and keep it in `tools/data/special_<game>.json` with a source noted. Remember the soul link rules treat most of these as the player's one encounter for that area, and some are first-only.
- Important for soul links: record **what counts as the encounter for each area**, so the tracker can flag a missed one.

### 7. The map pack
- A map pack is built once per game version with [build_map_pack.py](../tools/build_map_pack.py) and keyed by a fingerprint of the ROM. Put the game id on the pack and the pictures.
- Find the tables by structure: the map header table, the area names and their text banks, the matrices, the encounter files, the models and textures.
- The overworld is drawn from the game's own models by [nds_models.py](../tools/nds_models.py). Generation 5 uses a different container for its map and has seasons, so expect new parsing there, and check that the texture and palette decoders cover its formats.
- Things Platinum taught us that apply everywhere:
  - Fill the space around the map with the game's own water, not a flat color, and match its texture.
  - Check mountain and cave blocks that have no map of their own, they come out brown or blank.
  - Interiors and buildings that share a door with the overworld need their own placement (the Old Chateau had to be placed in Eterna Forest by hand).
  - Verify every edge of the map, and every area that has encounters, by looking at the overview.
- Bump `LOOK` whenever pictures are drawn differently so a new pack replaces the old one.

### 8. The profile and the web app
- Add the game to `GAMES` in [games.ts](../web/src/preview/games.ts). Use `defineGame` for a hack built on another game and override only what changes.
- Anything that is game-specific and not on the profile is a bug waiting for the next game. Move it onto the profile as you find it.
- Level caps come from the game's gym and Elite Four data, a hack imports its own list.
- **List it as playable** once every phase above passes: set its `status` to `"playable"` in [tracker/data/games.json](../tracker/data/games.json). That one file is what the server checks a new run's game against and what the new-run page's game picker and the start page's "Supported games" list show (a game is there as "planned" from the start; a hack is under `hacks`, with its base game). Not before: a run of a game that is not fully built is a broken run.

## Adding a ROM hack

A hack is a vanilla game with some tables changed. The work is mostly the diff.

1. Find the base game and confirm it with the header and the fingerprint.
2. Extract the hack's data and compare it with the base. Record what differs: species stats and types, moves, abilities, type chart, evolutions, encounter tables, trainer levels, new areas and maps, new items.
3. Build the hack's data override from that diff and its map pack (a hack that moves or adds maps needs its own).
4. Add a profile with `defineGame`, for example Renegade Platinum as a change to Platinum.
5. Write the notes file with the diff summary. That list is exactly what a player would otherwise look up on the hack's wiki.

## Code structure

Today Platinum is spread over single-purpose files with the game baked in. When the second game (start with HeartGold or SoulSilver, which share the most with Platinum) is added, do this refactor first, in its own change, with Platinum's behavior unchanged and its tests passing:

- One **game spec** per game in `tracker/games/<id>.py`: game codes, snapshot layout, decoder, data file, extractor.
- A registry that picks the spec by game code and fingerprint.
- Builders in `tools/games/<id>/` that share the ROM, model and texture helpers in `tools/`.
- The web profile in `games.ts` stays the only place the screens learn about a game.

Do not do the refactor before there is a second game to shape it. Do not copy Platinum's files for the second game either, so the shared parts stay shared.

## Checklist to finish a game

- [ ] Notes file written, with known gaps listed
- [ ] Reader works in DeSmuME, lag checked, non-US copy tested
- [ ] Pokémon decoded and matches the game's summary screens
- [ ] Data extracted from the ROM, and equal to the baseline on the vanilla game
- [ ] Type chart, moves and abilities come from that data
- [ ] Encounter tables match a wiki for sampled areas, every method covered
- [ ] Specials listed
- [ ] Map pack built, checked by eye over the whole overview, published
- [ ] Profile added, screens ask the profile
- [ ] Example run and tests updated, TODO.md updated
