# Phase 9: the web app (profile, runs, screens)

Goal: a run of the new game can be created, and every screen gets everything game-specific from the game's profile or its map pack. Nothing in the screens says or assumes Platinum.

## The game profile: `web/src/preview/games.ts`

**Last step of this phase:** change the game's `status` from `planned` to `playable` in `tracker/data/games.json`. Until then a run cannot be made on it; after, the new-run page's game picker offers it and the start page's "Supported games" list says it works. (Every DS game and the big hacks are already listed there as planned.)

```ts
interface GameProfile {
  id: string;            // stored on the run, keys the map pack
  title: string;         // "Platinum"
  generation: number;
  chart: TypeChart;      // type matchups (GEN4_CHART today)
  pc: { boxes: number; slots: number };  // Platinum 18 x 30; Gen 5 is 24 x 30
  starters: number[][];  // each starter's whole evolution line, in the order the game offers them (used for the starter plate and the rival's fights)
  sprites: string | null; // folder under PokeAPI sprites for this game's still sprites
}
```

- Add the game to `GAMES`. For a version pair or a hack, use `defineGame(base, { id, title, ... })` and override only what differs.
- `gameProfile(id)` falls back to Platinum's rules under the unknown id's name, so a missing profile does not crash, but the screens will be wrong. Add the profile before the first run.
- When a screen needs something game-specific that is not on the profile, add a field to `GameProfile` and set it for every game. That is the rule; do not branch on `state.game` inside a screen.

## Where the profile is used today

`Boxes.tsx` (PC size), `Camp.tsx` and the Team Builder (`chart`), `GameLogo.tsx` (the top bar's pin, and `gameTitle`, the game's name from the catalogue in `tracker/data/games.json`, which the run's button shows as its second line: no game logo is used), `pokemon.tsx` (own still sprites when the player picks them in settings).

## Places that still assume Platinum (fix them as part of the second game)

| File | What | What to do |
|---|---|---|
| `tracker/accounts.py` `create_run` | every run is created as `"platinum"` | take the game from the new-run request and check it against the supported list |
| `web/src/site/NewRun.tsx` | no game picker | add one (only games with a published map pack and reader support) |
| `web/src/preview/AreaPlate.tsx` | `STARTERS` (Platinum only); place-name regexes for plate scenery (Sinnoh and Kanto/Johto names) | add the game's starters; add its place names to the regexes (caves, ghost places, water, special places) and new kinds where it has a landmark like Spear Pillar |
| `web/src/preview/themes.tsx` | banner theme groups per game (Diamond, Pearl, Platinum exist) | add a group for the game (colours and scenery) |
| `web/src/preview/SettingsMenu.tsx`, `settings.ts`, `pokemon.tsx` | a "Platinum DS" still-sprite option | name it after the run's game and use the profile's `sprites` folder |
| `web/src/preview/summary.tsx` | `TYPE_ART` points at Gen 4 Platinum type icons | per generation (and Fairy for hacks) |
| `web/src/preview/mapItems.ts` | Gen 4 item number ranges | per generation (phase 7) |
| `web/src/preview/battle.ts` | `GEN4_CHART` | a chart per profile (phase 4) |
| `web/src/admin/MapEditor.tsx` | default `game = "platinum"` | let the admin pick a game |
| `web/src/preview/store.ts`, `tools/seed_mock_run.py`, `tools/publish_example.py`, `tools/use_map_pack.py` | default game | take a `--game` argument; seed a mock run per game |
| `web/src/lib/folder.ts` `MARKERS`, `tracker/kit.py` `CONTENTS` | reader file names | unchanged unless a game needs a different reader |

## The map screen and other screens

They read the map pack (`useMapPack(state.game)` fetches `/api/map?game=<id>`), so a correct pack is most of the work. Things that depend on the pack's content:

- `Encounters.tsx`: method filters, time filters, special kinds and their icons (`KIND_ICONS`), condition wording (`CONDITIONS`), item kinds (`ITEM_KINDS`).
- `MapView.tsx`: markers, catches, item sprites at zoom 3 and up.
- `Trainers.tsx`, `TrainerParts.tsx`, `TrainerIntro.tsx`: trainer pictures from the pack (a class with an entry in `pack.trainers.anims` plays its intro once on the next-key-trainer card and in an open trainer card; the rest stand still), Elite Four and Champion banners by class name (`isTop`): add the new game's class names if they differ.
- `levelCap.tsx`: milestones and defeated flags.
- `Linker.tsx` and auto-linking on the server (`tracker/links.py` `same_place_pairs`): by met location and the pack's specials.

## Rules

`DEFAULT_RULES` in `tracker/runview.py`, the `Rules` type in `web/src/preview/data.ts` and the `RULES` list in `RulesPage.tsx`. Rules are game-agnostic today. If a game needs one (Gen 5 has no Poké Radar, HeartGold/SoulSilver has following Pokémon and the Bug-Catching Contest), add it in all three places with a sensible default.

## Pairing a helper (how a player's game reaches the site without the Lua script)

**The game player** (`web/src/emulator/`, the final way to play: the game runs in a page worker, `core.worker.ts`, on the core built by `emulator/build.py` into `web/public/emulator/`). `EmulatorPanel.tsx` is the UI (in the `.emu-dock` column on the right, or in the middle of Home, `PreviewApp`'s `emulator` prop; the old DeSmuME mode that squeezed the app left was removed 2026-12-31), `session.ts` one game's worker + sound + buttons, `inputHub.ts`/`input.ts` the keyboard, gamepad, touch and on-screen buttons, `speed.ts` DeSmuME's frame rate and speed steps (59.8261 fps; steps 6.25% to 400%; Fast Forward), `audio.worklet.ts`/`audioRing.ts`/`audioOut.ts` the sound, `PlayPage.tsx` (in `preview/`) the page with the game in the middle and the cards either side, to which `PreviewApp` moves the one player element (a portal into a node it moves between the column and the page), `library.ts` the games, saves and save states kept in IndexedDB (database version 2 added the `states` store), `states.ts` (pure: the packed form with a browser compressor, slots, the resume rule, state files) + `SavesDialog.tsx` the save states and the Saves window, `dsv.ts` the `.dsv`/`.sav` forms, `gameReader.ts` + `games.ts` the tracker's reader (the table in `tools/data/reader_*.json`, tested byte for byte against the helper's Python reader by `fixtures/platinum.json`, made by `tools/make_reader_fixture.py`). The worker reads the emulated RAM itself (`getSymbol(7)` points at the 4 MB of main RAM inside the core's memory) and uploads like the folder reader does (`lib/upload.ts`, `lib/sync.ts`, `lib/position.ts`) with the header **`X-Reader: emulator`**, which the server turns into `via: "emulator"` and its own wording (`tracker/service.py`). The security policy allows `'wasm-unsafe-eval'` (the core and the JIT it compiles at run time are WebAssembly; `tracker/server.py`, tested). Things that bit: the memory pointer must be asked for before the memory view is read (asking can grow the memory and replace the view); the core wants a save with DeSmuME's footer; a dynamic import needs an absolute URL or the dev server rewrites it; React's StrictMode runs effects twice, so the session is made by the click, not by an effect; a canvas can be handed to a worker once, so each game gets a new one; **the site's Docker build copies `tools/data/reader_*.json` to `/tools/data`** (the page's reader finds the tables at `../../../tools/data` from `web/src/emulator`, and a Vite glob that matches nothing is silently empty: without them the live player would run but track nothing).

The helper (`tools/helper/`) is not the page, so it has no cookie: the signed-in page asks for a six-letter code (`POST /api/helper/code`, one run, ten minutes, once), the helper trades it for a token (`POST /api/helper/pair`) and sends `Authorization: Bearer <token>` with the same uploads the page's worker sends. The token is tied to one player in one run, ends when they leave or delete it, is listed and removed in Settings (`/api/helper/devices`, `/api/helper/revoke`), and opens nothing but the three uploads and `/api/helper/me`. `/api/state` carries `via` (`"helper"` or `"page"`): the screens that say how a player is connected read it. While a helper is sending, the page's folder worker is told `{"helper": true}` and changes nothing. The screens are `web/src/site/ConnectHelper.tsx` (the Connect steps and the list of helpers, in Settings, Run), `lib/helperSetup.ts` (the steps and the wording, tested) and `hooks/useHelper.ts`; the download's address comes from `HELPER_URL` (`tracker/config.py`), the hash from the small `SoulLinkHelperSetup.exe.sha256` beside the installer on the release (`tracker/helper_hash.py`, which `tools/helper/build.py` writes the file for; the site's `/download/SoulLinkHelperSetup.exe` redirects to `HELPER_URL`, the installer), or from `HELPER_SHA256` if that is set; `HELPER_VERSION` is optional text. A new game needs nothing here, only its reader table (reference 02).

## Gate

- A run of the new game can be created from the site, and its dashboard, boxes, map, trainers and team builder show the new game's data.
- `grep` for "platinum" and "Platinum" in `web/src` shows only the Platinum profile, its theme group and its assets.
