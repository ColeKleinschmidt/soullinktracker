# The browser emulator core

The Soul Link Tracker's Play page runs the game in the browser, so nothing has to be installed and the page can read the game's memory directly. This folder builds
the emulator it runs: **DeSmuME compiled to WebAssembly**.

## What it is based on, and what is ours

- **DeSmuME** (the DeSmuME team, GPL-2.0-or-later) as ported to WebAssembly by [44670/desmume-wasm](https://github.com/44670/desmume-wasm) (GPL-2.0), pinned in
  `build.py` at one commit. Nothing of it is copied into this repository: `build.py` fetches it, applies our patches and compiles it.
- **Ours:** `build.py` (the build, with the list of files to compile read from DeSmuME's own `src/Makefile.am`), `stubs.cpp` (what the upstream port calls but does
  not define, written for this project), and anything in `patches/` (changes to DeSmuME's code, applied on top of the pinned commit).
- **Not ours, and not used:** [Link Cable](https://linkcable.app) publishes a patched build of the same port with a JIT that turns the game's ARM code into
  WebAssembly. We studied it while deciding whether this route was possible (the page can read the emulator's memory; see `docs/RESEARCH_SPEEDUP_AND_LINKCABLE.md`),
  and we do not host their files or copy their code. If their patches are ever used here it will be by choice, with credit, under the same licence.

The result is licensed **GPL-2.0-or-later**, like DeSmuME. Whoever is served `nds.js` and `nds.wasm` can get the complete source from this repository (plus the pinned
upstream commit named in `build.py`).

## Building

Needs [Emscripten](https://emscripten.org) (`emsdk install 4.0.10`, then `emsdk activate 4.0.10`; about 1.6 GB):

    .venv/Scripts/python -X utf8 emulator/build.py                 builds web/public/emulator/nds.js and nds.wasm
    .venv/Scripts/python -X utf8 emulator/build.py --out <folder>  builds somewhere else, to try a change
    .venv/Scripts/python -X utf8 emulator/build.py --check         lists the files it would compile

`SOULLINK_EMSDK` says where Emscripten is (default `E:/soullink-build/emsdk`) and `SOULLINK_BUILD` where the upstream source and the compiled objects go (default
`E:/soullink-build`). The build takes a few minutes.

## What the core does, and does not

- Loads a ROM the player supplies (read in the browser, never uploaded) and the game's save in DeSmuME's own `.dsv` form (the 512 KB plus a 122-byte footer; a bare
  `.sav` is read as empty). `runFrame` steps one frame with the buttons and touch given; `getSymbol(7)` points at the DS's 4 MB of main RAM inside the module's memory;
  `savUpdateChangeFlag`, `savGetPointer` and `savGetSize` give the save back whenever the game writes it.
- **No JIT yet:** it interprets the ARM code, about **3 times real time** on the project's machine (no sound, drawing the last frame only), so normal speed is
  comfortable and a fast-forward above about 2x is not. A core with a JIT measured about 29 times.
- Like the upstream port it cannot decrypt a ROM's secure area (that needs key tables from a real DS's BIOS), so a dump that is still encrypted is refused (error
  -1001); the usual already-readable dumps load.
