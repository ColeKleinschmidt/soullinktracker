---
name: add-game
description: Bring a new Pokémon DS game (Diamond/Pearl, HeartGold/SoulSilver, Black/White, Black 2/White 2) or a ROM hack into the soul link tracker end to end - live RAM reader, Pokémon decoding, game data, wild and special encounters, the drawn map pack, items, trainers and level caps, the web profile - with a check for every piece. Use when starting any new game or hack, when resuming one that is half done, or when asked what adding a game involves.
---

# Add a game or ROM hack to the soul link tracker

This is the playbook. It is written from doing Platinum, the first and so far only game, so every phase says where Platinum does it today and what the next game will likely change. Follow the phases in order: each one's output is the next one's input, and each has a gate that must pass before moving on.

The rules the whole app lives by are in `docs/ADDING_A_GAME.md`; read its "Rules that hold for every game" first if this is your first game. The everyday reverse-engineering loop (finding one table or structure in a ROM) is its own skill, `find-rom-data`. Deciding what every square of the overworld without a map of its own is (sea, rock, forest, snow) and drawing it right is `map-terrain` (phase 6). A ROM hack has a shortcut path in `add-rom-hack`.

## Before you start: ask for these

Ask the owner for anything missing; do not guess.

1. **The game file(s)**: a path to each `.nds`, vanilla and (for a hack) the hack. ROMs are only ever read, never copied, uploaded or committed.
2. **Which region and language**: and at least one other region if they can, since every reader must work for any region.
3. **For a hack**: its name, version, base game, and the hack's own documentation (changelog, Pokémon/move/type changes, encounter tables, trainer docs). This is the oracle for the hack's data.
4. **A save file at a few points** (start, after the first gym, mid-game) and DeSmuME on their machine, for the live reader phase. Reader work cannot be finished without the owner running the game.

The owner prefers not to have routine test suites or browser checks run after every change unless they ask; the data checks in this playbook are different: they are part of building each extractor and must be run.

## The phases

| # | Phase | Reference | Gate (must be true to move on) |
|---|---|---|---|
| 0 | Intake: id, notes file, fingerprint | [00-intake.md](reference/00-intake.md) | `docs/games/<id>.md` exists with codes, hashes, base game, and an "expected" section |
| 1 | Map the ROM: files, text, overlays, decomp | [01-rom-anatomy.md](reference/01-rom-anatomy.md) | Every file the later phases need is located and listed in the notes |
| 2 | Live reader: find the save in RAM | [02-live-reader.md](reference/02-live-reader.md) | The reader writes a snapshot from a real save (with the player's `location`), in DeSmuME, speed-up still works |
| 3 | Pokémon format | [03-pokemon-format.md](reference/03-pokemon-format.md) | Every party and box Pokémon decodes and matches the game's summary screens |
| 4 | Game data: species (base stats, types, abilities, learnsets, TM/HM, evolutions), moves, items, type chart. Feeds the Pokémon pages | [04-game-data.md](reference/04-game-data.md) | The extractor on the vanilla ROM equals the baseline (PokeAPI) exactly, per game, and the app reads it instead of `gen4.json` |
| 5 | Wild and special encounters | [05-encounters.md](reference/05-encounters.md) | Sampled areas match a wiki for every method and time; specials listed; starters known |
| 6 | Map pack: areas, pictures, markers | [06-map-pack.md](reference/06-map-pack.md) | Every area with encounters has a marker in the right place; `maps` and `origin` put a known location in the right area; whole overview checked by eye |
| 7 | Items: ground, hidden, berries, gifts | [07-items.md](reference/07-items.md) | Counts match the decompilation or a wiki; every item has a picture; every gift stands where its script starts or the list says why not (`tools/find_gift.py ROM --all --pack DB` explains each miss); prize shops (coins, Battle Points) read; the hidden items' pickup flag base found; items nobody can get have a reason (`item_sources_<game>.json`) |
| 8 | Trainers, key battles, level caps, defeated flags | [08-trainers.md](reference/08-trainers.md) | Key trainers in story order with correct teams; beating one in game moves the cap |
| 9 | Web app profile and the places that still say Platinum | [09-web-app.md](reference/09-web-app.md) | A run of the new game can be created and every screen uses the profile |
| 10 | Verify, publish, ship | [10-verify-and-ship.md](reference/10-verify-and-ship.md) | Checklist done, mock and live databases updated, pushed, TODO updated |
| 11 | Playing together in the game: partner, followers, meeting, their party, trading | the [add-multiplayer](../add-multiplayer/SKILL.md) skill | Its gates pass on the real game, then the file's program fingerprint is added |
| - | UI conventions: the owner's design rules and decisions | [11-ui-conventions.md](reference/11-ui-conventions.md) | Read before adding or changing any screen, filter, plate or icon |
| - | Public sources: docs, decompilations, tools, sprites and oracles for every DS game and the big hacks (all links checked) | [13-sources.md](reference/13-sources.md) | Start every phase here before scanning bytes; re-check links with `tools/check_links.py` |

Phases 3 to 8 can overlap once phase 1 is done, since they read different files. Phase 2 needs the owner, so start it early and work on 4 to 8 while waiting.

## The tools you will use

All run from the repo root with `.venv/Scripts/python -X utf8` (plain `python3` hangs on this machine).

| Tool | What for |
|---|---|
| `tools/rom_probe.py ROM info` | Game code, revision, overlays and their sizes |
| `tools/rom_probe.py ROM files [folder]` | Every named file, size, and how many files each NARC holds (row sizes give structures away) |
| `tools/rom_probe.py ROM text "word"` | Which message bank holds place names, items, trainer classes, trainer names |
| `tools/rom_probe.py ROM text --archive A --bank N` | Print one bank |
| `tools/rom_probe.py ROM table "SPEC" --where arm9` | Find a table by the shape of one row (see `find-rom-data`) |
| `tools/rom_probe.py ROM find HEX --where overlays` | Find bytes (script commands, constants) with context |
| `tools/rom_probe.py ROM scripts HEX` | Which script files contain a command |
| `lua/save_dump.lua` + `tools/request_dump.py` + `tools/diff_save_dumps.py` | Find where the save keeps something (flags, badges) by diffing before and after |
| `tools/direct_read_test.py` | Find the DS RAM inside the DeSmuME process from outside |
| `tools/build_map_pack.py ROM [--no-pictures] [--publish]` | Build the map pack (areas, encounters, trainers, items, pictures) |
| `tools/update_trainers.py ROM --database DB` | Refresh trainers, items, shops, notes and species in the newest pack without redrawing (about a minute) |
| `tools/find_gift.py ROM "item" [--all] [--pack DB]` | Who hands an item out, from which script, and what starts that script (a person, a trigger tile, a sign, or nothing); with `--pack`, whether the map has it |
| `tools/publish_map.py [--with-edits]` / `tools/use_map_pack.py` | Copy packs to the site's database / choose which pack the site shows |
| `tools/seed_mock_run.py`, `tools/preview_server.py` | The mock two-player run and the local preview (Vite on port 5180) |
| `tools/build_data.py` | Rebuild the baseline game data from PokeAPI |
| `tools/build_dex.py ROM [--check]` | Every Pokémon's stats, types, abilities, learnsets, TMs, evolutions and every move's data from the ROM; `--check` compares with the vanilla baseline |
| `tools/fetch_ability_text.py` | Writes what each vanilla ability does in numbers, and Platinum's own text for it (`tracker/data/gen4_abilities.json`), for the Pokémon pages |
| `tools/fetch_special_encounters.py` | Gifts, statics, trades, roamers, honey trees from PokeAPI |
| `tools/check_links.py FILE.md` | Check every link in a Markdown file still opens (the sources list) |

## How to work each piece (the loop)

1. **Write the expectation first** in `docs/games/<id>.md` under the piece's heading: what you expect, from the previous game, the decompilation and community docs. Mark it "expected".
2. **Look it up in the decompilation before scanning bytes.** pret has decompilations of Diamond/Pearl, Platinum and HeartGold/SoulSilver; their structs and constants name every field. PKHeX's source names every save offset for every game. These two shortcuts turned a day of blind scanning into one command for Platinum's hidden items.
3. **Find it by shape** with `rom_probe.py`, never by a fixed address, so every region works.
4. **Check it against an oracle** (decompilation counts and first entries, a wiki, PokeAPI, the game's own screens) and keep that check as code or a recorded command.
5. **Record what you found** in the notes file: where, layout, oddities, what is unverified. Change "expected" to "verified" only after the check.
6. **Wire it in** to the pipeline and app, then move to the next piece.

## What is still Platinum-only in the code (the work list)

These are the places a second game must change or generalise. Each reference file explains how. Grep for them before starting so nothing is missed:

`grep -rnE "CPUE|pl_msg|pl_enc_data|pl_personal|\"platinum\"|special_platinum|layout_platinum|GEN4_CHART|gen4\.json|0x02101D2C|0xCFF4|TRAINER_FLAG_BASE|STARTERS|KEY_PLACES|EXTRA_MARKERS|SCRIPTED_PLACES" tracker tools lua web/src`

- Reader: `lua/soullink_reader.lua` (`GAMES` table, one entry, `CPUE`), `lua/save_dump.lua` (fixed CPUE).
- Server decoding: `tracker/platinum.py` (`SUPPORTED_GAME_CODE`, sizes, `TRAINER_FLAG_BASE`, `TRAINER_COUNT`, `FLAG_BYTES`), `tracker/pk4.py` (Gen 4 only), `tracker/game_data.py` (`gen4.json`).
- Runs: `tracker/accounts.py` creates every run as `"platinum"`; the new-run screens have no game picker.
- Map pack: `tools/build_map_pack.py` (`GAME`, file names with `pl_`, `special_platinum.json`, `layout_platinum.json`, and the hand-made tables `KEY_CLASSES`, `FIRST_REMATCH`, `SCRIPTED_PLACES`, `DOUBLE_BATTLES`, `KEY_PLACES`, `EXTRA_MARKERS`, `PLACE_LABELS`, plus special cases for Mt. Coronet, Spear Pillar, Old Chateau, Great Marsh).
- Data: `tools/build_data.py` (Generation 4 only), `tools/fetch_special_encounters.py` (Sinnoh, version `platinum`).
- Web: `web/src/preview/games.ts` (one profile), `AreaPlate.tsx` (`STARTERS`, place-name regexes), `themes.tsx`, `SettingsMenu.tsx` and `pokemon.tsx` (Platinum sprite option), `summary.tsx` (type art folder), `admin/MapEditor.tsx` (default game), `store.ts`.
- Tools: `seed_mock_run.py`, `publish_example.py`, `use_map_pack.py` default to Platinum.
- In the game (`web/src/emulator/`, see `add-multiplayer`): `partyView.ts` (the colours and places of Platinum's screens), `ui.ts` (its menu and message box sizes), `tradeScene.ts` (its two trade tasks' states), `occlusion.ts` (measured distances); `tracker/rooms.py` and `trades.py` (Gen 4 Pokémon sizes).

`docs/ADDING_A_GAME.md` ("Code structure") says when to refactor: when the second game arrives, first move Platinum behind a per-game spec (`tracker/games/<id>.py`, `tools/games/<id>/`) with its behaviour unchanged, then add the new game as a second spec. Do not copy Platinum's files.

## Keeping these skills current (always)

The owner makes design and process decisions continuously while the app is built. **Every time a decision is made or changed, update the skills in the same change**, then mention it in the commit:

- A look or behaviour decision (an icon, a filter, a layout rule, what a control does): `reference/11-ui-conventions.md`.
- A finding about a ROM, a layout or a method: the matching phase file in `reference/`, `find-rom-data`, and `docs/games/<id>.md`.
- A new tool or command: the tools table above and `find-rom-data`.
- Anything about playing together in the game: the `add-multiplayer` skill.
- A place in the code that was Platinum-specific and now is not (or the reverse): the work list above and `reference/09-web-app.md`.
- A step that turned out missing or wrong: fix it where it is written, so the next game does not hit it.

Do this without being asked. A decision that lives only in a chat is lost.

## Start here

1. Read [00-intake.md](reference/00-intake.md) and create the notes file from [templates/game-notes.md](templates/game-notes.md). `docs/games/platinum.md` is the filled-in example.
2. Read [12-game-families.md](reference/12-game-families.md) for what the target game shares with Platinum and where it differs.
3. Work the phases in order, ticking the checklist in the notes file as each gate passes.
