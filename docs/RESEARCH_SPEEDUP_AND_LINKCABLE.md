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

## Sources

- https://linkcable.app/, /about, /guide, /guide/gen4, /privacy, /desmume/source/README.txt
- https://github.com/TASEmulators/desmume (`desmume/src/lua-engine.cpp`, `desmume/src/frontend/windows/main.cpp`)
- https://github.com/TASEmulators/desmume/issues/861
