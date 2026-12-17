# Phase 10: verify, publish, ship

Goal: everything checked against its oracle, the new game live on the site, the knowledge written down.

## The final checklist

Copy into the notes file and tick each with a date and what was checked:

- [ ] Notes file complete: every section verified or listed under "Known gaps"
- [ ] Reader: snapshots from a real save, region(s) tested, speed-up unaffected (owner confirmed)
- [ ] Player location: `location` decodes to the map you stood on; `pack.maps` and `pack.origin` published (`update_trainers.py`, mock then live)
- [ ] Live position: the pointer chain found (`tools/find_player_position.py`) and watched for a minute through doors; `position.json` follows every step; the partner's side seen in the preview with `tools/simulate_partner.py`
- [ ] Playing together (when built): every gate of the `add-multiplayer` skill passed, then the program fingerprint added to `programs.checked`; `web/src/emulator/rom.test.ts` passes with this file and fails with an unchecked hack of it
- [ ] Pokémon decode matches summary screens, including shiny, egg, form, traded, item holder
- [ ] Game data: vanilla extraction equals the baseline; locations named right
- [ ] Encounters: 10+ areas match the oracle for every method and time
- [ ] Specials: every gift, static, trade, egg, roamer listed at its place; starters in `STARTERS`
- [ ] Map: every area with encounters placed; overview checked edge to edge
- [ ] Items: counts match; every item has a picture; ball and hidden-item flags checked against a save; items nothing explains have a way or a reason (`tools/fetch_item_ways.py`, see 07-items.md); notes fetched (`tools/fetch_item_notes.py`) and the coverage written in the notes file
- [ ] Gifts: `tools/find_gift.py ROM --all --pack DB` run; every "NOT in the pack" explained (a dead script in `NEVER_GIVEN`, a test menu, a shared script added by hand to `tools/data/item_sources_<game>.json`); every gift's giver confirmed by name in the decompilation for a sample
- [ ] Prizes and unobtainable items: prize shops (Game Corner coins, Battle Points or the game's equivalent) read and checked against the decompilation; each key item with no source has its reason in `noSource` (Bulbapedia's unobtainable list, the item's own page)
- [ ] Trainers: key teams match; milestones in story order; defeated flags verified in game; review list explained
- [ ] Web: profile added; run creation offers the game; no screen assumes Platinum
- [ ] Mock run seeded for the game and opens in the preview
- [ ] `TODO.md` updated (done items removed, new gaps added)

## Commands

```
# type check the web app
cd web && npx tsc --noEmit -p .

# Python and web tests, only when the owner asks (pytest may need installing)
.venv/Scripts/python -m pytest tests
cd web && npm test

# local preview: backend on 8790 and Vite on 5180
.venv/Scripts/python tools/preview_server.py
cd web && npx vite --port 5180 --strictPort
# then http://localhost:5180/preview.html (map: #map, map editor: #admin)
```

The owner asked that routine test runs and browser checks are not done after every change; run them when asked, and always run the type check.

## Publishing data

1. Mock database first: `build_map_pack.py ROM --publish` (or `update_trainers.py ROM --database soullink_mock` for a data-only refresh).
2. Look at it in the preview.
3. Live: `publish_map.py` (add `--with-edits` to bring editor edits) for a new pack, or `update_trainers.py ROM --database soullink` for a data refresh. **The owner runs live database commands**; give them the exact command and say what it changes.
4. `use_map_pack.py` lists packs and can switch back to an older one if something is wrong.

## Committing and pushing

- Work on the feature branch (`sprites-and-items` at the time of writing); commit with a message that says what changed for the player.
- End commit messages with the attribution line the session gives.
- Push with `git -c http.sslBackend=schannel push`.
- The owner keeps `main` in step: merge the branch into `main`, push `main`, switch back.
- Commit and push only when the owner asks.

## Writing it down

- `docs/games/<id>.md`: final state of every section, the files table, the checked-areas list, known gaps.
- `docs/ADDING_A_GAME.md`: anything learned that applies to every game.
- This skill: if a step was missing or wrong, fix the reference file so the next game goes faster.
