# Research: DeSmuME speed-up vs our Lua script, and the Link Cable idea

Written while the owner was away. Nothing here was tested in DeSmuME; it comes from reading DeSmuME's source and Link Cable's public pages. Where something is an inference, it says so.

## 1. Why the Lua script hurts the speed-up button

What DeSmuME's source says (TASEmulators/desmume, `lua-engine.cpp`, `frontend/windows/main.cpp`):

- `emu.frameadvance()` does **not** yield like in other emulators (the `lua_yield` is commented out with a TODO). It runs the emulator's frame loop *inside* the script's call (`StepEmulationAtSpeed`), pumps the Windows message queue, and returns. So our `while true do ... emu.frameadvance() end` loop makes the script the thing that drives every frame.
- In its normal speed mode the call asks for the frame to be drawn (`drawNextFrame = true`). The fast-forward flag is still checked, but frame skipping is decided by the script's call, not by the emulator's own loop. This is the most likely reason fast-forward gets slow or erratic. (Inference from the code, not measured.)
- Lua runs on the UI thread. Anything the script does inside a frame adds to that frame's time. Fast-forward cannot make the script faster.
- Known upstream issue: **desmume #861, "Lua scripting causes fast forward (speed up) to lag extremly"** (Nov 2024). Closed by the maintainer as "lua script slows down emulation. accept the consequence." No fix is coming.
- Hotkey bug that is unrelated to Lua: holding Tab, holding Alt, releasing Tab, releasing Alt leaves fast-forward stuck on.

Our own contribution to the slowdown:

- Every 3 seconds the script builds hex strings one byte at a time for the whole PC (`18 * 30 * 136` = 73,440 bytes, so about 73k table entries plus a giant concat) plus party and flags. That is a big hitch on the UI thread, and at fast-forward speed those 3 seconds pass in a fraction of real time, but the work is the same size.
- The loop wakes every frame just to check the clock.

### Options, best first

1. **Read the emulator's memory from outside DeSmuME (no Lua at all).** A small helper (Windows, `ReadProcessMemory`) finds DeSmuME's emulated main RAM in its process memory by scanning for the game code `CPUE` at the header copy (`0x023FFE0C`), then reads the same addresses we already use. DeSmuME never knows we exist, so the speed-up button cannot be affected. This matches "the Lua script should not interact with the speed up button at all". Cost: Windows-only, needs the address of the RAM block found on startup (scan once), and has to cope with DeSmuME's memory layout changing between builds. Same snapshot file, so the site does not change.
2. **Keep Lua but stop driving the frame loop.** Replace the `frameadvance` loop with `emu.registerafter(callback)`. The script returns immediately; DeSmuME's own loop calls the callback each frame, and the callback does nothing unless 3 s of real time have passed. Then spread the PC read over many frames (one box per call) and convert bytes with `string.char(unpack(bytes, i, j))` in chunks instead of one table entry per byte. Fast-forward stays under DeSmuME's control. Still some cost per frame (a function call), and the issue above says any active script costs something.
3. **Cheapest quick test:** make the script read only the party (about 1.4 KB) on its timer and the PC much less often, to see how much of the problem is the big read. Easy to try, probably not a full fix.

Recommendation: do 2 first because it is a small change and testable in minutes; if the speed-up still misbehaves, do 1.

Unverified: whether `io` and `os.clock` exist in every DeSmuME build (the source opens all standard libraries, but I did not run it); the exact callback ordering; whether auto-frameskip interacts with Lua.

## 2. Link Cable (linkcable.app)

What it is: a free browser-based multiplayer layer. DeSmuME (DS) and mGBA (GBA) compiled to WebAssembly run in the browser; **everything goes through their server**; up to 8 players per room; each player picks their own speed (0.5x to 5x, keys `,` and `.`) and speeding up does not affect anyone else.

Platinum support: Diamond, Pearl and Platinum share one room. Players walk around each other's Sinnoh, lead Pokémon follow and are visible, emotes, trading, link battles (including 2v2 team battles), Underground. Many ROM hacks (Renegade Platinum, Light Platinum DS, etc.) each have their own room. Browser, no install; players supply their own ROM, checked against exact SHA-1s.

It already has **its own Nuzlocke and Soul Link mode** (host picks it; Google sign-in; shared board per route with catches, misses and deaths; "tracked, not enforced"; type/dupes/shiny clauses). No export, API or overlay is mentioned. The only export is a "Share run card" picture.

How it works (public statements only): it "reads each player's game as it runs and passes the other players what their games need" (position, appearance, party when trading or battling). They compile their own patched DeSmuME to WebAssembly (patch published under GPL: `https://linkcable.app/desmume/source/`, based on `44670/desmume-wasm`). No Lua is mentioned. The GBA part builds on GBA-PK (CC BY-NC 4.0). Link Cable's own code is not stated to be open source. No API, partnership offer or terms page about third-party tools was found. Contact: linkcableapp@gmail.com, Discord https://discord.gg/dtsFDUGwXB.

### Can we combine the ideas?

| Idea | Verdict |
| --- | --- |
| Our tracker reads a game running inside Link Cable's browser tab | Not possible directly. The emulator is WebAssembly in the player's browser tab, not a Windows process, and the page offers no API. Only their saved files exist (browser storage, optional Google Drive), and those only update when the player saves in-game. |
| Ask Link Cable's developer for a read-only feed or export (party, deaths, flags) | Best long-term route for "play together AND use our tracker". Worth one email or a Discord message. Unknown whether they would agree, and they already offer their own Soul Link. |
| Partner shown beside you in the real DeSmuME, via our Lua script | Possible in theory, very costly. We would have to write a fake NPC into the map's object list every frame (position, sprite, following Pokémon) and carry the partner's position over the network. DeSmuME Lua has no sockets, so it would go through files and our server. That means per-frame Lua work, which is exactly what breaks the speed-up. Not recommended. |
| Build our own browser emulator hosting like Link Cable | Same technology is available (their patched DeSmuME source is published), but that is a second large project (netcode, ROM handling, hosting, per-player speed). Not recommended unless the tracker is meant to become a game host. |
| Patch DeSmuME itself (native, not Lua), like Link Cable did for the web build | Avoids the Lua lag, but means shipping our own emulator build (GPL) and keeping it updated. Probably only worth it if we also want shared-world play. |

### Suggested direction

1. Fix the speed-up problem first (section 1), since it blocks everyone.
2. For playing together in one world: point players to Link Cable, which already does it with independent speed, and ask its developer about a tracker feed.
3. Keep our tracker's own job (reading RAM and tracking Soul Link detail, trainers, items) on the native DeSmuME reader.

## 3. Our own emulator in our own page (asked by the owner, 2026-12-11)

The question: instead of a helper, run the game in the browser, inside our site, and read it there. Not built; findings so far:

- **What would be better.** The page would own the emulator's frame loop, so the speed-up cannot be hurt by a reader (reading is a memory copy twice a second, no Lua, no per-frame work). No download, no pairing code, no antivirus or SmartScreen, no signing, no folder. The reader table (`tools/data/reader_platinum.json`) and the snapshot builder would be ported to TypeScript and feed the existing upload path, so the server does not change. Drawing the partner on the game's canvas, and even writing the partner's decoy into memory, become ordinary page code (the plan's "partner in your own game" track, without a helper that writes).
- **What is unknown (needs a spike, not reading).** (1) Whether the WASM build lets the page read the emulated RAM: it lives in the module's linear memory, so a small export of its address would do it in a build we compile ourselves, but neither README documents any memory API (read 2026-12-11: [44670/desmume-wasm](https://github.com/44670/desmume-wasm), GPL-2.0, last commit Oct 2023; [js-emulators/desmond](https://github.com/js-emulators/desmond), no licence shown, last commit Apr 2022: a loader with `loadURL` and `enableMicrophone` only). Link Cable publishes its own patched build under GPL (`linkcable.app/desmume/source/`, based on 44670's), the likeliest starting point; whether it is kept up is not known. (2) How fast it can fast-forward (answered by the spike below: very fast; the claim first written here, that WebAssembly cannot use a JIT, was wrong for Link Cable's build, which has one). (3) Background tabs: browsers stop `requestAnimationFrame` in hidden tabs and throttle timers, so a minimised or covered-by-another-tab game can pause or crawl; a Web Worker driving the emulator and keeping the game in its own window are the usual answers; not tested.
- **What is worse than desktop DeSmuME.** Players give up their own DeSmuME setup (hotkeys, savestates, filters, existing save files unless imported), saves live in browser storage (clearing browser data deletes them: needs export and a backup), and 3D is software-rendered in WASM (heavy hacks may lag). 44670's README says an iPhone A15 runs most 3D games at nearly full speed and imports a savegame, so a desktop should be fine for Platinum.
- **Legal and upkeep.** We would serve a GPL-2.0 emulator build, so the corresponding source must be offered, and how our page's code relates to it is a question for someone who can give legal advice. No ROM is ever hosted: the player picks their own file, which stays in their browser (Link Cable checks exact SHA-1s). Both public WASM ports are stale (2022, 2023), so we would own a fork.
- **Link Cable instead of our own.** Its page is another origin: our page cannot read its emulator. Only its developer could give a feed or an embed (see section 2), or a userscript could reach in (fragile and against their terms, unknown).
- **Keep the helper meanwhile** (it is nearly shipped and serves anyone with their own DeSmuME); the browser emulator would be a second source of the same snapshots, not a replacement.

### Spike results (2026-12-11, on the owner's machine; the harness was a scratch page and driver, not kept in the repo because it names the owner's ROM and save paths)

What was run: Link Cable's published core (`linkcable.app/desmume/nds.js` and `nds.wasm`: DeSmuME as 44670/desmume-wasm ported it, plus their patch, a **JIT that compiles the game's ARM code to WebAssembly**, save-state hooks and the ability to call game functions; source offered at `/desmume/source/`) in headless Chrome, the US Platinum ROM through a file picker (never sent over HTTP: a 128 MB local download was cut off, probably by the antivirus's web shield), the page driving the frame loop itself.

- **Memory.** `Module._getSymbol(7)` returns a pointer to the emulated main RAM (`MMU.MAIN_MEM`, 4 MB) inside `Module.HEAPU8`; Link Cable's build still exports it (its export list: `_getSymbol`, `_runFrame`, `_loadROM`, `_prepareRomBuffer`, `_savGetPointer`, `_savGetSize`, `_savUpdateChangeFlag`, `_stateSave`, `_stateLoad`, `_stateGetPointer`, `_queueArm9Call`, `_callArgsPointer`, `_setCheats`, `_emuSetOpt`, `_fillAudioBuffer`, `_setSampleRate`). No export or compile was needed. DS address `0x02xxxxxx` is `ptr + (address & 0x3FFFFF)`; the game code `CPUE` is at `0x023FFE0C` as in DeSmuME's process. A 4 MB dump of that block, wrapped in the helper's `Memory` interface, was **attached, recognised as CPUE and parsed by the helper's own `Reader` unchanged** (state ok). **Compared with a real game the same day: every field matches.** The owner saved in-game in desktop DeSmuME (trainer AA, 39070, one Pokémon, a bag of 7 kinds and 11 items, in Jubilife City); that `.dsv` was loaded in the browser emulator, Continue pressed, and the helper's `Reader` run on its RAM and on the live DeSmuME process: all 12 snapshot fields (`bag`, `format`, `game_code`, `location`, `party`, `party_header`, `pc`, `rival`, `sequence`, `state`, `trainer`, `trainer_flags`) are byte-identical, and so is the position (`{"map":3,"x":174,"z":777,"facing":3}`). (Before that, every `.dsv` was blank: the owner had never saved in-game, since the tracker reads live RAM.)
- **Speed.** About **1,700 to 1,800 frames a second with drawing off, 29 to 30 times real time**, 900 to 1,600 while spamming buttons and drawing the last frame; so the 5x of Link Cable's range is far inside what a desktop can do. Headless Chrome, no sound synthesis, not a weak laptop.
- **Hidden tab.** A real Chrome window, minimised: a `setTimeout(0)` loop fell from 250 to **2 ticks a second**, `requestAnimationFrame` to **0**; a `MessageChannel` loop (300,000 a second) and a Web Worker's timers (217 a second) were **not slowed**. A silent `AudioContext` did not lift the throttle (Chrome only exempts audible tabs; untested with real sound). So the emulator loop must run in a Worker (or a MessageChannel loop), never on `requestAnimationFrame` or a timer, or a minimised or covered game would freeze.
- **Saves.** The core keeps the cart's save in an in-memory file (`savFile`): `_savGetPointer(size)` before `_loadROM` is how a save goes in, and it must be **DeSmuME's own `.dsv` form, the 512 KB plus its 122-byte footer**: a bare 512 KB `.sav` was treated as no save (the game went straight to New Game; log "size = 4 Mbit" appeared only with the footer). Out: `_savUpdateChangeFlag()` says the game wrote, `_savGetPointer(0)` and `_savGetSize()` give the bytes: that is the whole of an automatic save. **Exercised on 2026-12-11:** Start the game from that save, open the menu, choose SAVE and confirm: `_savUpdateChangeFlag()` returned 1 and 25,886 bytes of the 524,410 had changed; the bytes read back with `_savGetPointer(0)` and `_savGetSize()` were written out as a `.dsv`, a fresh page loaded it, Continue worked, and the same trainer, party, bag and position were read. So automatic saving to browser storage (or to the account) is the page copying those bytes out whenever the flag is 1.
- **Driving the game from a script** (for tests): `_runFrame(draw, keys, touched, x, y)`; bits of `keys` are 0 right, 1 left, 2 down, 3 up, **4 Start, 5 Select**, 6 B, 7 A, 8 Y, 9 X, 10 L, 11 R, 14 microphone; **Platinum's menu opens with X, not Start**; the title takes A; a new game's introduction needs the touch screen (YES/NO buttons at about x 120, y 82 on the bottom screen). Boot to the title screen takes about 2,100 frames. `_stateSave`/`_stateLoad` (Link Cable's addition) would give automatic save states.
- **Platforms.** WebAssembly runs in Chrome, Edge, Firefox and Safari on Windows, Mac and Linux, which the helper (Windows only, `ReadProcessMemory`) cannot. Not tried on a Mac. Link Cable itself also ships a Windows app (the same core as a Node addon) and an Android app.
- **Next.** A real emulator-in-a-Worker with sound, a canvas, keyboard, gamepad and touch; the licence question; and asking Link Cable's developer whether a tracker feed is wanted before building a competitor.

## Sources

- https://linkcable.app/, /about, /guide, /guide/gen4, /privacy, /desmume/source/README.txt
- https://github.com/TASEmulators/desmume (`desmume/src/lua-engine.cpp`, `desmume/src/frontend/windows/main.cpp`)
- https://github.com/TASEmulators/desmume/issues/861
