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

The things that only show with two: the line, doors and borders, meeting, a whole trade. The design preview (`tools/preview_server.py`, `tools/simulate_partner.py`) shows a made-up partner. For the real thing, run the real server locally (`create_app` with an in-memory store, a made-up Discord and two signed-in players), build `web/dist`, and drive two headless Chromes with `--mute-audio` and an absolute `--user-data-dir`. **Those driver scripts are not in the repo** (they name local files); write them again when needed. A second player needs a save with its own trainer and Pokémon: a copy of the first makes every trade fail.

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
- After changing the server or the page, restart the test server and reload both players: they keep the old code.
