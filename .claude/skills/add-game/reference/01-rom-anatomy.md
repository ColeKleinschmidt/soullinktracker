# Phase 1: map the ROM

Goal: know where every piece of data the later phases need lives, before writing any extractor.

## How an NDS file is put together

- **Header** (first 0x200 bytes): game code at 0x0C, revision at 0x1E, main program (ARM9) offset and size at 0x20 and 0x2C, file name table at 0x40, file allocation table at 0x48, ARM9 overlay table at 0x50 (offset) and 0x54 (size). `tools/nds_rom.py` (`Rom`) reads these.
- **File system**: named files (`rom.paths`, `rom.file(name)`). Platinum has 340 named files plus unnamed ones (the overlays). Gen 5 games and HeartGold/SoulSilver name most of their data files by number (`a/0/0/2` style) instead of by meaning; same mechanism, less helpful names.
- **NARC archives**: most data is in NARCs, a file holding numbered files. `archive(blob)` in `nds_rom.py` splits one. Row sizes reveal structures: `rom_probe.py files` prints how many files each NARC holds and their sizes. Platinum's `trdata.narc` is "928 files, all 20 bytes": one 20-byte record per trainer.
- **Main program (ARM9)**: `rom.program()`. Holds many fixed tables (Platinum's map header table and hidden item table are here). May be compressed in some games (backwards LZ, same as overlays).
- **Overlays**: code and data loaded on demand. The overlay table (32 bytes per entry: id, RAM address, size, bss, static init start and end, file id, compressed size and flag) points into the FAT. `rom_probe.py info` lists them with RAM addresses, already unpacked. In Platinum none are compressed; check every game. Overlay 57 holds the berry patch table in Platinum.

## Text (message banks)

Generation 4 stores text in encrypted message banks. Platinum has three archives: `msgdata/pl_msg.narc` (the one the builder reads), `msgdata/msg.narc` and `msgdata/scenario/scr_msg.narc`; the same text can appear in more than one, so always say which archive a bank came from. `text_bank()` in `tools/build_map_pack.py` decodes one (per-line XOR keys from a seed, and a 9-bit packed form flagged by 0xF100). `pk4.decode_string` maps the game's character codes.

Find banks by content, never by number (numbers shift between games and regions):

```
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM text "Twinleaf Town"          # place names
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM text "Master Ball"            # item names (line 1)
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM text "Youngster"              # trainer classes
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM text "Roark"                  # trainer names (one line per trainer)
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM text --archive msgdata/pl_msg.narc --bank 433 --lines 30
```

How Platinum's code recognises them (copy the idea, not the numbers):

| Bank | Recognised by |
|---|---|
| Place names | 100 to 260 lines and contains Twinleaf Town, Route 201 and Mystery Zone (`location_names`). Line order is the number a Pokémon records as where it was met. |
| Item names | 400 to 600 lines and line 1 is "Master Ball". Line index is the item number. |
| Trainer classes | Under 300 lines, contains "Lass" and "Youngster". |
| Trainer names | Exactly as many lines as `trdata.narc` has files, contains "Roark". |

Generation 5 text is stored differently (a different encryption and container). `text_bank` and `rom_probe.py text` will not read it; write a Gen 5 decoder first (Project Pokémon and the community tools document it) and add it to `rom_probe.py`.

Non-English ROMs: the content checks above use English words. For another language, check by shape (line counts, first lines) and add that language's words, and record in the notes which languages were tested.

## Platinum's files, as a map for other Gen 4 games

| What | Platinum file | Notes |
|---|---|---|
| Map header table | ARM9, found by `map_headers()` | 24-byte rows, one per map; see [06-map-pack.md](06-map-pack.md) |
| Map count | `fielddata/maptable/mapname.bin` | 16 bytes per map |
| Map matrices | `fielddata/mapmatrix/map_matrix.narc` | Matrix 0 is the overworld |
| Terrain + models per square | `fielddata/land_data/land_data.narc` | Permissions, model, buildings |
| Area data (texture sets) | `fielddata/areadata/area_data.narc` | Building set, map texture set |
| Textures, buildings | `area_map_tex/map_tex_set.narc`, `area_build_model/areabm_texset.narc`, `build_model/build_model.narc` | |
| Events per zone | `fielddata/eventdata/zone_event.narc` | Signs and hidden items, people, warps, triggers |
| Scripts | `fielddata/script/scr_seq.narc` | Item scripts at file 404 in Platinum |
| Wild encounters | `fielddata/encountdata/pl_enc_data.narc` | 424 bytes each (Diamond/Pearl: `d_enc_data`, `p_enc_data`) |
| Species stats | `poketool/personal/pl_personal.narc` | Held items at byte 12 and 14, abilities 22 and 23 |
| Learnsets | `poketool/personal/wotbl.narc` | u16 move + level << 9, ends 0xFFFF |
| Evolutions | `poketool/personal/evo.narc` | |
| Moves | `poketool/waza/pl_waza_tbl.narc` | |
| Items | `itemtool/itemdata/pl_item_data.narc` | |
| Trainers | `poketool/trainer/trdata.narc`, `trpoke.narc` | 20-byte records; parties |
| Trainer pictures | `poketool/trgra/trfgra.narc` | 5 files per class |
| Text | `msgdata/pl_msg.narc`, `msgdata/msg.narc` | |
| Hidden items | ARM9 table, 8-byte rows | Found by shape |
| Berry patches | Overlay 57, offset 0x220 | 118 rows |

The `pl_` prefix is Platinum's; Diamond/Pearl use the same names without it (or with `d_`/`p_`). HeartGold/SoulSilver and Gen 5 use numbered paths; map each one to the meaning above and write the mapping in the notes file.

## The decompilations and other sources

Use them before scanning bytes. They name every struct and constant.

- **pret/pokeplatinum**, **pret/pokediamond**, **pret/pokeheartgold** on GitHub. Useful paths in pokeplatinum: `include/struct_defs/events.h` (map events), `include/constants/field/script_ranges.h` (which script number range means what: 3000 trainers, 7000 visible items, 8000 hidden items, 10000 zone-local), `include/data/field/hidden_items.h` (the hidden item table), `res/field/scripts/*.s` (every script), `generated/*.txt` (enums).
- **Browsing a decompilation without cloning**: the GitHub contents API lists one directory at a time and is small: `https://api.github.com/repos/pret/pokeplatinum/contents/include/data/field`. Raw files: `https://raw.githubusercontent.com/pret/pokeplatinum/main/<path>`. Do not fetch `git/trees/main?recursive=1`: it is several MB and gets cut off.
- **PKHeX** (kwsch/PKHeX on GitHub): `PKHeX.Core/Saves/SAV4*.cs`, `SAV5*.cs` give every save block offset; `PKM/PK4.cs`, `PK5.cs` give the Pokémon formats.
- **Project Pokémon** wiki and forums: file formats (NARC, BMD0, text), RAM maps.
- **Bulbapedia**: per-area encounters, items per area, trainer teams; good oracles, not sources of layout.

## Gate

The notes file has a "Files" table for the new game with every row above filled in (path, row size, count), each marked verified or expected.
