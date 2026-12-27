# Phase 2: the live reader (find the save in RAM)

Goal: while the player plays in DeSmuME, a snapshot of their trainer, party, PC and event flags appears beside the script every few seconds, without slowing the emulator or touching its speed-up button.

## How the pieces fit today

```
DeSmuME + lua/soullink_reader.lua  ->  snapshot.json (next to the script)
browser (File System Access, web/src/lib/folder.ts + sync.ts)  ->  POST /api/snapshot
tracker/platinum.py parse_snapshot()  ->  tracker/pk4.py decode()  ->  tracker/game_data.py describe()
```

The player downloads the kit (`tracker/kit.py`, `CONTENTS`: the reader script and `lua/READ ME.txt`), opens it in DeSmuME's Lua window, and picks the kit folder in the site once. The site looks for `snapshot.json` or the reader script to recognise the folder (`MARKERS` in `web/src/lib/folder.ts`; it also accepts the old `platinum_reader.lua`).

## The reader script

`lua/soullink_reader.lua` is shared by every game. Everything game-specific is one entry in its `GAMES` table, keyed by game code:

```lua
CPUE = { -- Pokemon Platinum (US)
    base_pointer = 0x02101D2C,       -- a pointer the game keeps to its save data
    save_from_pointer = 0xCFF4,      -- the save starts this far past where it points
    trainer = {0x68, 0x20},          -- {offset from the save start, length}
    party_header = {0x98, 8},        -- u32 capacity (6), u32 count
    party = {0xA0, 6 * 236},
    pc = {0xCF30, 18 * 30 * 136},
    flags = {0xFEC, 286},            -- event flags, one bit each
    rival = {0x27E8, 16},            -- the rival's name as the player typed it (optional)
},
```

It reads the game code at `0x023FFE0C` (the header copy in RAM) every snapshot, so loading another game is noticed.

### Performance rules (non-negotiable)

These come from fixing "the speed-up button stops working with the script loaded" (`docs/RESEARCH_SPEEDUP_AND_LINKCABLE.md`):

- **Never drive the frame loop.** No `while true do ... emu.frameadvance() end`. In DeSmuME, `emu.frameadvance` runs the emulator's own loop inside the script and the speed-up button stops behaving (upstream issue TASEmulators/desmume#861, closed as "lua script slows down emulation").
- **Register one callback** with `emu.registerafter(fn)` and let the script return. DeSmuME calls it after each frame.
- **Return at once on almost every frame**: compare `os.clock()` (real time, so fast-forward does not cause extra reads) with the last snapshot time and return.
- **Spread big work over frames.** The PC (73,440 bytes) is read one box per frame, 18 frames per snapshot. Convert bytes with a lookup table (`HEX[byte]`), never `string.format` per byte.
- **Abort and retry** if the save pointer changes between steps (a different save was loaded) rather than mixing two saves.
- **Write atomically**: write `snapshot.json.tmp`, then rename.
- **Every second, with a cheap snapshot.** The owner asked for quicker updates from the game, so a snapshot is made every second of real time (`SECONDS_BETWEEN_SNAPSHOTS = 1`), and it stays cheap because **the PC is the only big part and it is read in full only when the party changed since the last snapshot, the save changed, or every third snapshot**; in between the previous copy of the PC is sent again (a few hundred bytes of party and flags are read, the rest is a string join and one file write). Do not go faster than this, and never read the PC every snapshot. The rest of the pipeline was tightened with it: the browser's worker looks at the file twice a second and reads its text only when its modified time changed, uploads are at least one second apart (`minUploadGapMs`), and the live site refreshes every two seconds. From a change in the game to the screen is now about three to four seconds, from about ten.

DeSmuME's Lua is 5.1 on the UI thread; `memory.readbyterange`, `memory.readdword`, `emu.registerafter`, `os.clock`, `io.open` are available. There are no sockets.

## Finding the save for a new game

Do these in order; stop when one gives a verified answer.

1. **Look it up.** PKHeX's save classes give each block's offset inside the save file, and the save in RAM is laid out like the save file's general block. The decompilation names the global that points to the save (Platinum keeps a pointer to the save data; the save itself moves between boots, the pointer does not). Community RAM maps (Project Pokémon, TASVideos, ProjectPokemon's "RAM map" threads) often list the pointer per region.
2. **Find the pointer by structure.** With a save loaded, the party header is `u32 6, u32 count` followed by `count` encrypted Pokémon whose checksums verify. Search RAM for that shape (in Lua, once, spread over frames; or from outside with `tools/direct_read_test.py`, which already finds where the DS RAM sits inside DeSmuME's process). Then search the ARM9 data area for a u32 that points just before it: that is the base pointer, and the gap is `save_from_pointer`.
3. **Find fields by diffing.** `lua/save_dump.lua` dumps 0x20000 bytes from the save start on request (press P in the game window, or `tools/request_dump.py <name>`). Do one thing in the game between two dumps, then `tools/diff_save_dumps.py before.bin after.bin` lists the bytes and bits that changed. This is how Platinum's trainer flags were found (flag 1360 + the trainer's number).
4. **Validate before trusting.** The reader and server both refuse data that does not fit: the party header must say capacity 6, and more than 5 unreadable PC slots means the address is wrong (`MAX_UNREADABLE` in `tracker/platinum.py`).

Region matters here more than anywhere: two regions can share a layout but not an address. In the **browser emulator** (the way people play) the table's `regions` lists the other game codes laid out the same, and the reader finds the pointer by the save's structure (`web/src/emulator/findSave.ts`: a party of up to six whole Pokémon behind a capacity of 6; the first 2 MB, about 2 ms, once the save is loaded, again only if what it found stops being a save, never more than every 3 s and never on a frame). Proved on the real US game with the table's own address withheld (`regionLab.test.ts`). A release is listed only for its layout and text; **no file of any other release has been run**, so say so, and the in-game features stay off until the program is on `programs.checked`. The helper and the Lua script still use the table's address (US only). For a new game, give the structure check the game's own party header and party fields; add one `GAMES` entry per game code only for what cannot be found by structure.

## The snapshot and the server

The snapshot is JSON: `format` (1), `sequence`, `game_code`, `state` (`ok`, `wrong_game`, `no_save`) and, when ok, hex strings `trainer`, `party_header`, `trainer_flags`, `party`, optionally `rival` (the rival's name, 16 bytes), `location`, `bag` (the eight pockets, 1904 bytes at save + 0x630 in Platinum: each slot an item number and a count, 2 bytes each; `platinum.decode_bag`), `vars` (the story numbers, two bytes each, just before the flags: 576 bytes at save + 0xDAC in Platinum) and `pc`. The server lists the gifts the game has recorded as given (`gifts`, from `tracker/data/gift_flags_<game>.json`; see 11-ui-conventions.md). The server keeps `items_seen` (every item the save has had in the bag or on a Pokémon, only ever added to) so the map can tick key items and the other single-source hand-overs (see the items entry in 11-ui-conventions.md); a new game needs its bag offsets in the reader table and its pocket layout in the decoder. New optional fields never need a new `format`: the server accepts snapshots without them.

`tracker/platinum.py` parses it: it checks `format` and the game code (`SUPPORTED_GAME_CODE`), checks the field sizes, decodes the trainer (name 16 bytes, TID u16 at 0x10, SID u16 at 0x12), every party and box slot, and the defeated trainers from the flags (`TRAINER_FLAG_BASE` 1360, `TRAINER_COUNT` 928, `FLAG_BYTES` 286).

For a new game:

- Same generation, same snapshot shape: generalise `parse_snapshot` to pick the sizes and flag constants by game code (a small per-game spec), instead of adding a second parser.
- Different shape (Gen 5's party is 220 bytes per Pokémon, its PC has 24 boxes): bump `SNAPSHOT_FORMAT` only if the JSON fields change; sizes alone can come from the game code.
- Keep the error messages player-facing and plain; they are shown on the dashboard.

## Where the player is (for the partner's marker)

Every game's reader sends the player's saved **Location**: the game's own struct of five 4-byte numbers (map number, warp, x, z, facing), 20 bytes, as `location` in the snapshot. The website draws the partner on the map from it (`whereIs` in `mapPack.ts`; the design is in `docs/SETUP_FLOW.md`).

- **Find the offset** from the decompilation's save structure (in Platinum: `FieldOverworldState.player`, the first member) and PKHeX's `SAV4*` map/X/Y offsets, then **prove it with a dump** (`lua/save_dump.lua`): decode the 20 bytes from a dump taken where you stood; the map number must be the map you were on (look it up in the map header list, `generated/map_headers.txt`: number is its line minus 1).
- **Know what is live.** The map number follows every map change (the game's field system points at the saved struct). x and z are written only when the game leaves the field (a battle, a menu), so they lag while walking: Platinum's `FieldMap_Exit`. Read the decompilation for the new game before promising an exact tile; say so in the notes.
- **Per game**: add `location = {offset, 20}` to its entry in the reader's table, decode with `platinum.decode_location` (or its per-game twin), and write the offset and the proof in `docs/games/<id>.md` ("Where the player is"). Later generations use different structs (Gen 5 keeps x/y/z in the same kind of place but with its own map numbering), so check, don't copy.
- **Not found yet is fine**: the field is optional; the marker is simply absent.

### The live position (every step), found with `tools/find_player_position.py`

The saved Location lags (x and z only update on a battle or menu), so the reader also follows pointers to the player's map object and writes **its own tiny file**, `position.json`, twice a second (never inside the snapshot, which is 150 KB).

- **Method (worked for Platinum, reuse it):** stand still in the overworld; the player's map object keeps its tile three times in a row (start, previous, now: x, y, z each as 32-bit numbers), so the tool finds the one object whose local ID is the player's (0xFF). Then it lists who points at that object: the player avatar, then the field system, and the field system is reachable from the save structure the reader already follows. Match the offsets to the game's decompilation (`MapObject`, `PlayerAvatar`, `FieldSystem`, `SaveData`).
- **Per game**: add `position = {field_system, location, avatar, map_object, x, z, facing}` (offsets) to the game's entry in the reader's table. Platinum: `0x1C, 0x1C, 0x3C, 0x30, 0x64, 0x6C, 0x28`.
- **Prove it** by watching the chain while walking, running and going through doors for a minute (`tools/find_player_position.py` plus a small read loop): the objects must not move, the tile must follow each step, interiors must give small room-local numbers. Record the read count and any break in the game's notes.
- **See the partner's side without a second player:** `tools/simulate_partner.py` (docs/SETUP_FLOW.md) walks the mock partner through the pack's places and rooms in the preview; for a new game it needs only the game's pack (`maps`, `origin`, rooms, buildings). It does not test the reader itself: that is the proof above.
- **The player's gender** (for the head icon that marks them on the partner's map) is read from the snapshot's trainer bytes with no new read: Platinum's trainer info is the name (16 bytes), the two ids, the money (4 bytes at 0x14) and then the gender byte at 0x18 (0 a boy, 1 a girl). Checked against a real snapshot (money 5,920 at 0x14, 0 at 0x18 for a boy); a girl's 1 is the game's own constant, not yet seen in a real save. A new game needs its own trainer-info layout (`platinum.parse_snapshot`).
- **Cost rules:** a handful of reads, at most twice a second, in the frame callback behind a clock check; the file is rewritten only when the position changed (or every 4 s so the site knows the game is still being played). It is never stored in the database (`TrackerService.set_position`: memory only, 10 s).

## The other way: reading from outside

`tools/direct_read_test.py` reads DeSmuME's memory from a separate Windows process (`ReadProcessMemory`, read-only) and compares with the Lua snapshot. It is the fallback if a game's reader cannot be made light enough in Lua: DeSmuME never knows it exists, so it cannot touch the speed-up button. It is Windows-only and must find the RAM block again when DeSmuME restarts.

**This is now the helper** (`tools/helper/`, started 2026-12-10): the player runs one program instead of the Lua script. It reads from `tools/data/reader_<game>.json`, a table per game (game code, the code's address, the base pointer, the save offsets and the position pointer chain), which is the one place to add a game's offsets for the helper. `tests/test_helper.py::TableTests` compares the table with the Lua script's own numbers, so the two cannot drift while the Lua still has its copy; a new game needs its entry in both (and in `tracker/`'s decoder). Its reading must be the Lua's, key for key: `python -m tools.helper compare --lua lua/snapshot.json` on a real save checks it. The emulator's process holds the game code in several places: only the block whose whole 4 MB is readable is the emulated memory, and if old copies with saves exist (savestates, rewind) the live one is the one that changes (`Reader.attach`, `_pick_live`); a new game's reader gets this for free if it keeps the code address in the table. Rules it keeps: read twice and use only what agrees, find the memory once and search again only when a read fails, never write, run below normal priority, wake a few times a second. The player in the page reads the same table, plus the blocks for playing together (`position`, `overlay`, `sprites`, `font`, `icons`, `menu_art`, `sounds`, `trade`, `scene`, `open_world`) and `programs` (the program fingerprints those features were checked on): see the `add-multiplayer` skill.

## Gate

- With a real save, the snapshot appears within a few seconds of loading, and `parse_snapshot` reads it with no unreadable slots.
- Loading a different save is noticed; loading another game gives "unsupported game".
- Holding the speed-up key runs as fast with the script as without it (ask the owner to check).
- A second region is tested, or listed in the notes as not tested.
- The snapshot has a `location` that names the map you are standing on (or the notes say it is not found yet).
