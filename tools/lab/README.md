# tools/lab

Headless experiments on the real game, with the emulator core run from Node (no browser).

- `nds.mjs`: `boot({ save, state })` gives a game you can run frame by frame (`frames`, `press`), read and write memory (`peek`, `poke`, `u32`), take its own save (`save`) and look at (`png`, `strip`). Needs `SOULLINK_ROM` (your own Platinum file) and, to start in a town, `SOULLINK_STATE` (a raw core state, not the packed `.slstate`).
- `trade_proof.mjs`: the check that a trade can persist (see `docs/MULTIPLAYER_PLAN.md`, Phase 3): `node tools/lab/trade_proof.mjs flag` must exit 0, `noflag` (the control) also exits 0 only because it shows the Pokémon is lost without the flag.

Gotchas: X opens the menu in Platinum (Start does nothing); a button must be held 2+ frames; the game's save takes about 1200 frames and several A presses (the questions, then "saved"); a picture taken after many frames drawn with no picture asked for can be stale, so draw a few frames before looking.
