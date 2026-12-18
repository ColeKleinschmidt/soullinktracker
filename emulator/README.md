# The browser emulator core

The Soul Link Tracker's Play page runs the game in the browser, so nothing has to be installed and the page can read the game's memory directly. This folder builds
the emulator it runs: **DeSmuME compiled to WebAssembly**.

## What it is based on, and what is ours

- **DeSmuME** (the DeSmuME team, GPL-2.0-or-later) as ported to WebAssembly by [44670/desmume-wasm](https://github.com/44670/desmume-wasm) (GPL-2.0), pinned in
  `build.py` at one commit. Nothing of it is copied into this repository: `build.py` fetches it, applies the patches and compiles it.
- **Ours:** `build.py` (the build, with the list of files to compile read from DeSmuME's own `src/Makefile.am`), `stubs.cpp` (what the upstream port calls but does
  not define, written for this project), and the page that runs the core (`web/`).
- **Link Cable's, used with credit:** `patches/linkcable-desmume.patch` is the patch [Link Cable](https://linkcable.app) publishes (GPL-2.0-or-later, "Copyright (C)
  2026 linkcable.app", from `https://linkcable.app/desmume/source/desmume.patch`), kept here **byte for byte as they published it**. It is **their work**: a JIT that
  compiles the game's ARM code to WebAssembly (`arm_jit_wasm.cpp`) and fixes to DeSmuME's code (a few of which corrupted its memory). It was chosen over writing a
  JIT ourselves (the owner's decision, 2026-12-11). Their site and their build were also what showed this route was possible (see
  `docs/RESEARCH_SPEEDUP_AND_LINKCABLE.md`). We do not host their compiled files. Using their patch means this core is **their code plus the 44670 port plus ours,
  all GPL-2.0-or-later**; any change to their patch that we keep should be shared back.

The result is licensed **GPL-2.0-or-later**, like DeSmuME. Whoever is served `nds.js` and `nds.wasm` can get the complete source from this repository (plus the pinned
upstream commit named in `build.py`).

## Where it runs

`build.py` writes `web/public/emulator/nds.js` and `nds.wasm` (the built files are committed, so the site's build needs no compiler; `web/public/emulator/SOURCE.txt` is the source offer the licence asks for). The page loads them in a worker (`web/src/emulator/core.worker.ts`): the worker runs the frames at DeSmuME's pace, draws onto a canvas, makes the sound and reads the game's memory for the tracker; the panel (`EmulatorPanel.tsx`) is only the buttons around it. Run `.venv/Scripts/python -X utf8 emulator/build.py` again after changing a patch or `stubs.cpp` and commit the two files it writes.

## Where the time goes (measured 2026-12-11, in the overworld, headless Chrome on the project's machine)

A frame costs about **3.6 ms without drawing and 5.3 ms with it** (16.7 ms is the budget at normal speed, 4.2 ms at 400%). A profile (`build.py --profile`, then the browser's
profiler over CDP) shows no single hot spot: about 30% is the JIT's own compiled game code (`wasm-function[N]`), 24% the frame loop itself, 9% the ARM9 interpreter that
the JIT falls back to, 4% sound synthesis (`SPU_ChanUpdate`, `SPU_MixAudio`), 3.6% memory writes, and the rest the 2D and 3D drawing (the software rasterizer is about 3%
of the 3.6 ms and most of the 1.8 ms drawing costs). Only about 5,000 instructions a frame go through the JIT's slow handlers, so a better JIT would not help much.
What was tried: `build.py --simd` (DeSmuME's own SSE2/SSSE3/SSE4.1 code as WebAssembly SIMD: draws the same pixels, byte for byte, 5.3 to 4.9 ms a drawn frame, about 8%;
not shipped: it needs a SIMD-capable browser and a second 2.3 MB file for little). What was not: threading the 3D (Link Cable ships a threaded build; it needs
cross-origin isolation headers on the site, which must be checked against the Discord avatars and PokeAPI pictures the pages load) and skipping the sound. What was
done in the page: nothing is drawn while the page cannot be seen, and drawing is capped at about 60 a second whatever the speed.

## Building

Needs [Emscripten](https://emscripten.org) (`emsdk install 4.0.10`, then `emsdk activate 4.0.10`; about 1.6 GB):

    .venv/Scripts/python -X utf8 emulator/build.py                 builds web/public/emulator/nds.js and nds.wasm
    .venv/Scripts/python -X utf8 emulator/build.py --out <folder>  builds somewhere else, to try a change
    .venv/Scripts/python -X utf8 emulator/build.py --check         lists the files it would compile

`SOULLINK_EMSDK` says where Emscripten is (default `E:/soullink-build/emsdk`) and `SOULLINK_BUILD` where the upstream source and the compiled objects go (default
`E:/soullink-build`). The build takes a few minutes.

## Save states

`stubs.cpp` exports `stateSave(level)`, `stateGetPointer(size)` and `stateLoad(size)` over DeSmuME's own `savestate_save`/`savestate_load` (the whole machine: RAM, both CPUs,
the screens, the sound chip, the game's battery save), plus the two microphone hooks the state code needs. The page asks for level 0 (uncompressed, about 11.7 MB, **4 to 5 ms**)
and squeezes it with the browser's own compressor in the background (about 2 MB, 140 ms, off the game's thread; the game's slowest frame meanwhile was 7 ms), because the core's
own zlib takes about 85 ms at level 1, five frames and an audible gap. Loading takes 15 to 30 ms. Checked in headless Chrome on the owner's save: a state loaded back matches
the saved memory byte for byte, the 300 frames after it draw the same pictures as the first run (only three bytes of RAM differ: the real-time clock), twenty loads in a row
were clean (the JIT starts again with the reset a load does), a fresh core loads a state made by another one, and a state with a damaged header is refused with the game
untouched. States belong to the core's build: one that changes DeSmuME's state version would leave older states unloadable (the page then says so and carries on).

## Sound

`stubs.cpp` exports `setSpuMute(mask)`: bit n leaves channel n of the sound chip out of what is heard (DeSmuME's own channel mute: the channel still runs, only what it adds is left out; not part of a state). The page uses it to leave the game's sound effects out while it drives the game's menus unseen and keeps the music (`web/src/emulator/effectMute.ts`). A core built before it was added lacks the export; the page checks.

## What the core does, and does not

- Loads a ROM the player supplies (read in the browser, never uploaded) and the game's save in DeSmuME's own `.dsv` form (the 512 KB plus a 122-byte footer; a bare
  `.sav` is read as empty). `runFrame` steps one frame with the buttons and touch given; `getSymbol(7)` points at the DS's 4 MB of main RAM inside the module's memory;
  `savUpdateChangeFlag`, `savGetPointer` and `savGetSize` give the save back whenever the game writes it.
- **Speed**, measured on the project's machine in the overworld (Jubilife City), no sound, drawing the last frame only: about **5.2 times real time with the JIT**
  (a game scene with little to draw reaches far more), about 3.1 without it. Link Cable's own published build measured 4.7 to 5.1 times on the same save, so ours
  matches it. The JIT's WebAssembly tier needs `wasmTable` exported (`build.py` does); without it the JIT quietly stays in its slower first tier.
- **Speeds DeSmuME itself has** (desktop frontend, `throttle.cpp` and `main.cpp`): normal is **59.8261 frames a second**; its speed steps are 6.25%, 12.5%, ~16%, 25%,
  37.5%, 50%, 75%, **100%**, 125%, 150%, 175%, 200% and **400%** (239.3 frames a second); and Fast Forward (held key) is **unthrottled** and draws one frame in ten.
- Like the upstream port it cannot decrypt a ROM's secure area (that needs key tables from a real DS's BIOS), so a dump that is still encrypted is refused (error
  -1001); the usual already-readable dumps load.

## Our own change to the core: the 3D's depth (`patches/soullink-depth.patch`)

`getSymbol(10)` is the depth the 3D rasterizer kept for the last frame (a `u32` for each pixel of the top screen: the 22-bit z-buffer value shifted two, or w times 4096 when the
game uses w-buffering) and `getSymbol(11)` points at two words (is it a w-buffer, how wide a row is). The page uses it to leave out the pixels of what it draws over the game (the
partner, the Pokémon that follow) where the game drew something nearer: `web/src/emulator/occlusion.ts` finds how the game's depth values go with distance from the camera
(a + b / w) from the ground in view, and compares. Tested on the real game by `web/src/emulator/occlusionLab.test.ts`.

`getSymbol(12)` is the 3D layer's colours as the rasterizer made them, before the 2D layers go over (RGBA, a pixel as `u32`, 6 bits a colour, 5 of opacity, the same layout as the depth). The
picture the core shows is that layer with the game's menus and message boxes on top, so a pixel that differs from it is one the game covered, and the page keeps what it draws over the
game out of those (`web/src/emulator/layers.ts`, tested on the real game by `menuCoverLab.test.ts`: with the Start menu open the pixels that differ are exactly its panel).
