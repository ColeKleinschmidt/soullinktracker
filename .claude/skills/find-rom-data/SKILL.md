---
name: find-rom-data
description: Find where a Nintendo DS Pokémon ROM (or its save in RAM) keeps one specific thing - a table, a struct, a text list, a script pattern, a flag - and prove it is right. Use whenever an extractor needs data whose location or layout is unknown, when a scan finds nothing, or when checking a guess about a ROM's format.
---

# Find one piece of data in a ROM

The loop that found Platinum's map table, item scripts, berry patches, people's gifts and (after a long blind search) the hidden item table in one command. Use it for any single unknown. The bigger plan for a whole game is the `add-game` skill.

## The loop

1. **Say what you are looking for, precisely.** What does one row hold, how many rows, what is the key (row index? a number field?), what values can each field take. Write it as a row spec before touching bytes.
2. **Look it up first.** Ten minutes in the decompilation saves hours of scanning.
3. **Search by shape** with `tools/rom_probe.py`.
4. **Decode the candidate with your layout, at the exact offset reported, and print it as names.** Do not judge a candidate from a hex dump that starts somewhere else.
5. **Prove it**: counts and first entries against an independent source; the lookup works for every use (every map event, every script number).
6. **Record it** in `docs/games/<id>.md` (path or offset, layout, count, how found, how verified) and in code as a find-by-shape function, never a fixed offset unless the format makes that unavoidable (and then validate it, as `berry_patches()` does).

## Step 2: where to look it up

- **pret decompilations** (pokeplatinum, pokediamond, pokeheartgold). Browse one directory at a time with the GitHub contents API: `https://api.github.com/repos/pret/pokeplatinum/contents/<dir>`; read files from `https://raw.githubusercontent.com/pret/pokeplatinum/main/<path>`. The recursive tree (`git/trees/main?recursive=1`) of pokeplatinum worked on 2026-12-09 (30,654 entries, `truncated: false`) and is the quickest way to list every `res/field/maps/<map>/scripts.s` (481 of them, one raw request each, into a temp folder); on a bigger repository check the `truncated` flag and fall back to one directory at a time. GitHub code search needs a sign-in and returns nothing to tools.
  - Structs: `include/struct_defs/`, data tables: `include/data/`, constants: `include/constants/` (for example `field/script_ranges.h`: 3000 trainers, 7000 visible items, 8000 hidden items, 10000 zone scripts), scripts: `res/field/scripts/*.s`, generated enums: `generated/`, build steps that turn data into ROM files: `meson.build` files and `tools/`.
  - A `.s` script that `#include`s a generated header (`res/items/hidden_item_scripts.h`) means the data is produced at build time from somewhere else; follow the generator (`tools/dataproc/...`) to the real source (`include/data/field/hidden_items.h`).
- **The full list of public sources** (decompilations, Kingdom of DS docs, Project Pokémon RawDB, Bulbapedia pages, tools, sprites, hack documentation) is in `.claude/skills/add-game/reference/13-sources.md`, every link checked. Bulbapedia refuses some fetchers but its API works: `https://bulbapedia.bulbagarden.net/w/api.php?action=parse&page=<Title>&prop=wikitext&format=json` with a browser-style User-Agent.
- **PKHeX** (kwsch/PKHeX): save layouts (`PKHeX.Core/Saves/SAV4*.cs`, `SAV5*.cs`), Pokémon formats (`PKM/PK4.cs`, `PK5.cs`).
- **Project Pokémon** docs and forums: file formats, RAM maps.
- A web-fetch subagent is the way to read these pages; ask it for the struct, the count, the first entries verbatim, and the raw URLs.

## Step 3: rom_probe.py, the search tool

```
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM info                       # code, revision, overlays (RAM address, size)
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM files fielddata            # files, sizes, NARC counts and row sizes
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM text "Master Ball"         # which message bank holds a word (Gen 4)
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM text --archive msgdata/pl_msg.narc --bank N --lines 30
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM table "H:1-467 B:1-9 B:0-2 H:0 H" --min 100 --where arm9
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM find 28000880 --where files --context 12
.venv/Scripts/python -X utf8 tools/rom_probe.py ROM scripts 28000480           # script files containing a command
```

### Row specs for `table`

Fields in order: `B` byte, `H` 16-bit, `I` 32-bit, each optionally `:low-high` or `:value`; a bare letter accepts anything. `--min` is the fewest rows in a row to report; `--where` is `arm9`, `overlays`, `files` (every file and every NARC member) or `all`; `--align` is how far apart starting points are tried (default 2; use 1 for byte tables, 4 for word tables).

Specs that worked or will work:

| Looking for | Spec |
|---|---|
| Hidden items (Gen 4) | `"H:1-467 B:1-9 B:0-2 H:0 H:0-1000" --min 100 --where arm9` |
| Berry patches | `"H:149-212 B:1-9 B:0" --min 50 --where overlays` |
| Type chart (Gen 3/4 style) | not `table` (zero rows make it noisy): `find 0005050008050a0a05 --where all` finds its first rows; Platinum: overlay 16, 0x33b94 |
| A list of item numbers | `"H:1-467" --min 100` (noisy; add neighbouring fields to narrow it) |
| Map headers (24-byte rows) | use `map_headers()` in `build_map_pack.py`: it checks every index field against the file counts |

### Patterns for `find` and `scripts` (Gen 4 script bytecode)

Scripts are u16 opcodes with u16 arguments, little-endian. Values from 0x4000 are variables (0x8000 to 0x800F are scratch variables); smaller values are literals.

| Bytes | Meaning | Used for |
|---|---|---|
| `28 00 VV VV xx xx` | SetVar VVVV = xxxx | `28000880 <item> 28000980 <count>`: ground item scripts; `28000480 <item> 28000580 <count>`: items people give |
| `29 00 AA AA BB BB` | CopyVar | the hidden-item script copies 0x8000 to 0x8002 into 0x8004 to 0x8006 |
| `13 FD` | end of a script file's offset table | each entry before it is a u32: target = entry position + 4 + value |
| `02 00` | End | |
| `e5 00 TT TT 00 00` | Start a trainer battle against trainer TTTT (opcode 0xE5 in Platinum) | `rom_probe.py ROM find e500<trainer number, 2 bytes little-endian>` finds the script file that fights them; the file number matches a map header's field 3, which gives the place. This located every scripted Barry fight. |
| `16 00 xx xx xx xx` | GoTo (the i32 is counted from its own end) | `jumps_into()` in `build_map_pack.py` finds who jumps to a script |
| `1A 00 xx xx xx xx` | Call (same) | |
| `1C 00 cc xx xx xx xx`, `1D 00 cc ...` | Conditional jump or call (a condition byte, then the i32) | the same |
| `14 00 xx xx` | CallCommonScript n (a script every map shares: 2044 `fc 07` is AddItemQuantity, 2016 `e0 07` AddItemQuantityNoLineFeed) | tells an item hand-over from an accessory, a trap or a backdrop that sets the same two variables |
| `7B 00 item count var` | AddItem (literals, or variables as 0x8004 0x8005 0x800C) | few scripts use it with a literal (the Fuego Ironworks' shards) |
| `7D 00 04 80 05 80 0C 80` | GoToIfCannotFitItem 0x8004 0x8005 (an add follows) | most hand-overs have it right after the two SetVars |
| `7E 00 item count var` | **CheckItem, not a give** (the doors that need a Galactic Key, the Coin Case's check) | do not read it as a hand-over (a first audit did) |

Check opcodes against `asm/macros/scrcmd.inc` (or the equivalent) in the decompilation; numbers differ between games.

### The zone event files (`fielddata/eventdata/zone_event.narc`, one per map; header field 9)

Four lists, each a u32 count then rows: signs and hidden items (20 bytes: `u16 script, u16 kind, i32 x, i32 z, i32 y`; kind 2 is a hidden item), people (32 bytes, 16 u16: `[1]` picture, `[4]` hide flag, `[5]` script, `[12]` x, `[13]` z), doors (12 bytes: x, z, map, door number) and **trigger tiles** (16 bytes, 8 u16: `script, x, z, width, height, ...`, a script that starts when you step on the tiles). A script is started by one of these naming its number: the order in the map's script file counted from 1 (a few people, from 10000 + the order). A script no tile names is reached by a jump from one that is, or starts when the map loads or a cutscene plays.

**To find where something is handed over, run `tools/find_gift.py ROM "<item>"`** (add `--all` for every hand-over and `--pack DB` to see what the map has); it prints the place, the script file and number and the person, trigger tile or sign that starts it, and says when nothing does. Then confirm the giver by name in the decompilation (`res/field/maps/<map>/scripts.s`, for example `Route209_Fisherman` with `SetVar VAR_0x8004, ITEM_GOOD_ROD`). A script file that no map's header uses (the Pal Pad's) is shared by several maps: read it in `res/field/scripts/`.

## Step 4: reading a candidate (the lesson that cost a day)

The hidden item table was reported by the very first scan (`arm9 0xea378`), then dismissed because it was inspected from an earlier offset and with the wrong field read as the item. Always:

```python
for i in range(10):
    item, count, reach, pad, number = struct.unpack_from("<HBBHH", blob, 0xea378 + 8 * i)
    print(i, names[item], count, reach, pad, number)
```

Exactly the reported offset, your exact layout, names printed. If the first rows read as sensible items (Max Elixir, Insect Plate, Draco Plate, Great Ball), you have it.

## When a scan finds nothing

Relax one assumption at a time and rerun:

- **Row size or field order**: the key may come first or last; padding may sit between fields.
- **Field ranges**: counts can exceed 9; flags can be large; a "padding" field may hold a value.
- **Gaps**: tables keyed by a number field (not row index) skip numbers; tables may contain empty rows (item 0). Use a lower `--min` and accept zeros.
- **Where**: `--where all` covers overlays and every NARC member; data can live in an overlay with a RAM address, referenced by pointer from code.
- **Compression**: `rom_probe.py` unpacks overlays; check the main program's own compression flag for games that compress it.
- **Indirection**: if every entry of a script table points to the same script (Platinum's 284 hidden-item entries), the per-entry data is not in the script; the engine fills variables from a table in code. Look for that table instead.
- **Pointers**: a table in an overlay is referenced by its RAM address (overlay RAM address + offset). `find` the little-endian address to find the code that uses it, and nearby literals give the row size and count.
- **Constants in code**: Thumb code builds numbers like 8000 as `movs rX, #0x7D; lsls rX, rX, #6`; literal pools hold 32-bit constants. Finding a known constant near a pointer narrows the search.

## For data in the save (RAM) instead of the ROM

- Dump, act, dump, diff: `lua/save_dump.lua` (press P or `tools/request_dump.py <name>`), then `tools/diff_save_dumps.py a.bin b.bin` lists changed bytes and bits. One action between dumps.
- Search RAM by structure (a party header `u32 6, u32 count`, a trainer name, a checksum that verifies), then find the pointer to it.
- `tools/direct_read_test.py` finds the DS RAM inside the DeSmuME process from outside (Windows, read-only).

## Done when

The data is found by a function that looks for its shape (or a validated fixed place), its count and first entries match the independent source, every user of it (every event, script or slot) resolves, and the notes file says where it is and how it was proven.
