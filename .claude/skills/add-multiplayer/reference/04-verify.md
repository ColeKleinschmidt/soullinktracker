# Proving it, then unlocking it

## The labs (real game, no browser)

`tools/lab/README.md` explains the headless core. Set `SOULLINK_ROM` (your own file) and `SOULLINK_STATE` (a raw state in a town); some also want `SOULLINK_CORE` and `SOULLINK_OUT`. Each is skipped without them.

| Lab (`web/src/emulator/*.test.ts`) | Proves |
|---|---|
| `spriteLab` | The character's pictures, and where they sit |
| `lagLab`, `heroLockLab`, `followLab` | The one-frame lag, the camera lock, no jumping while following |
| `occlusionLab`, `menuCoverLab`, `tintLab` | Hidden behind things and menus; lit as the game |
| `menuArtLab` | The Start menu's pictures |
| `partyViewLab` | Their party in the game's screens |
| `tradeSceneLab`, `tradeLab`, `tools/lab/trade_proof.mjs` | The animation, the evolution, a trade that survives the save |

These were written for Platinum's saves and places: a new game needs its own state and expected values.

## Two players in browsers

The things that only show with two: the line, doors and borders, meeting, a whole trade. The design preview (`tools/preview_server.py`, `tools/simulate_partner.py`) shows a made-up partner. For the real thing use `tools/two_player/` (its README has the commands): `rig.mjs up` runs the real server locally (in-memory store, a made-up Discord, two signed-in players) and a headless Chrome for **Jeff**, who plays his own game, walks about near you (`wander.mjs`) and answers trades (`trader.mjs`); `owner_trade.mjs` plays your side of a whole trade and saves a picture of every step. `make_states.mjs` makes Jeff's game from one state of yours: a second player needs a save with its own trainer and Pokémon, a copy of the first makes every trade fail. A new game needs its own `spots/<game>.json` (where Jeff may walk and which doors he keeps out of) and its reader table.

A glitch that moves (jitter, a flicker, a shadow that jumps) is hard to describe and a still picture misses it: ask the owner for a short screen recording (Windows key + Alt + R) and read it with `node tools/video_frames.mjs <file | --latest>` (contact sheets of frames with their times; `--crop` and `--scale` zoom on the game's screen, `--fps 30 --from a --to b` goes step by step through a short stretch).

## The checklist before adding a fingerprint

1. Partner: walks, runs, turns, goes through a door and comes out, crosses a map border, on a bridge or stairs, by day and night, behind a tree, under the game's menu and message box.
2. Followers: exact path, doors, a swap of the party's first, a big species and an eight-picture one, talking.
3. Menus beside the game's own: same look, same fades.
4. Their party: every summary page; our party and bag identical afterwards; a state cannot be taken meanwhile.
5. Trade: both directions, an evolution, the game saved, a new game from the file shows it; a page closed mid-trade.
6. Frame time with and without a partner; Fast Forward for both.
7. Add the fingerprint (`rom_probe.py ROM program`) to `programs.checked`, then `SOULLINK_ROM=<file> npx vitest run --pool=vmThreads src/emulator/rom.test.ts` from `web/`. Run it on an unchecked hack of the same game too: that must fail.

## Traps already hit

- A held button needs 2+ frames; a warp takes 40+ frames before the map id changes; the game's save takes about 1200 frames.
- The headless core draws only the frames asked for, and the game's light shows only after several drawn in a row.
- A second browser left running keeps running its game and slows everything you measure.
- After changing the server or the page, restart the test server and reload both players: they keep the old code (`node tools/two_player/rig.mjs up` restarts it all).
- A file that is not on the checked list loses party viewing and trading with only a short note on the page. The browser console says why and prints the program's print (or that the page cannot hash: browsers only do it on https or 127.0.0.1, so a test over a network address has every feature off).
