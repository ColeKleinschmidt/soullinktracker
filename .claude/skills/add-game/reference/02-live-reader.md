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

Region matters here more than anywhere: two regions can share a layout but not an address. Find the pointer for each region you can test and add one `GAMES` entry per game code. If an address can be found by structure at start-up cheaply (one scan spread over frames), prefer that over a table of addresses.

## The snapshot and the server

The snapshot is JSON: `format` (1), `sequence`, `game_code`, `state` (`ok`, `wrong_game`, `no_save`) and, when ok, hex strings `trainer`, `party_header`, `trainer_flags`, `party`, optionally `rival` (the rival's name, 16 bytes), and `pc`. New optional fields never need a new `format`: the server accepts snapshots without them.

`tracker/platinum.py` parses it: it checks `format` and the game code (`SUPPORTED_GAME_CODE`), checks the field sizes, decodes the trainer (name 16 bytes, TID u16 at 0x10, SID u16 at 0x12), every party and box slot, and the defeated trainers from the flags (`TRAINER_FLAG_BASE` 1360, `TRAINER_COUNT` 928, `FLAG_BYTES` 286).

For a new game:

- Same generation, same snapshot shape: generalise `parse_snapshot` to pick the sizes and flag constants by game code (a small per-game spec), instead of adding a second parser.
- Different shape (Gen 5's party is 220 bytes per Pokémon, its PC has 24 boxes): bump `SNAPSHOT_FORMAT` only if the JSON fields change; sizes alone can come from the game code.
- Keep the error messages player-facing and plain; they are shown on the dashboard.

## The other way: reading from outside

`tools/direct_read_test.py` reads DeSmuME's memory from a separate Windows process (`ReadProcessMemory`, read-only) and compares with the Lua snapshot. It is the fallback if a game's reader cannot be made light enough in Lua: DeSmuME never knows it exists, so it cannot touch the speed-up button. It is Windows-only and must find the RAM block again when DeSmuME restarts.

## Gate

- With a real save, the snapshot appears within a few seconds of loading, and `parse_snapshot` reads it with no unreadable slots.
- Loading a different save is noticed; loading another game gives "unsupported game".
- Holding the speed-up key runs as fast with the script as without it (ask the owner to check).
- A second region is tested, or listed in the notes as not tested.
