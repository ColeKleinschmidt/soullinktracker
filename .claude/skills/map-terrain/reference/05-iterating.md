# Iterating on the map with the owner

The map is reviewed by eye, by the owner, in plain words ("the lake has no water", "shadows under that bridge are water", "the marker should be in the bend"). Every round of that is the same loop, and it is cheap only if it is run in the right order. This is the loop, and what each round of Platinum taught.

## The loop, cheapest check first

1. **Say what the picture should be, from the game.** The game's own models are the oracle (`find-rom-data`): the question is never "what looks right" but "what does the game draw here". Name the square (`x,y` of the pack, from the overview with squares numbered) or the map number (a room).
2. **Reproduce it in the bench**, seconds not minutes (`tools/map_lab.py`):
   - `square X Y` draws one overworld square exactly as the build does (`--game-alpha`, `--no-sea` for other looks);
   - `room MAP` draws a room's picture on its dark ground;
   - `materials FILE` lists a land file's textures, heights and triangles, `textures BUILDING_SET MAP_SET` the see-through textures with the alpha they get;
   - `compare 19_7.png ...` puts the live database's pictures above the mock's.
   Look at the picture (the Read tool shows PNGs) before changing anything. A background colour that is not the real one (magenta) shows what the model leaves empty.
3. **Find the cause in the data, not in the picture.** The surprises so far were all in the data: a texture decoder whose alpha wrapped in 8 bits (the lake drawn 14 % solid, so the Lake Verity room had no water), a bridge whose model has no floor under it (the shadow lands on the sea backdrop and reads as water), a filler file taken for water that was forest. Print the materials, heights and alphas of the file; compare with a square that is right.
4. **Fix at the cause, in the renderer or the layout**, never by painting over a build (`04-checks.md`). Re-run step 2 on the square that was wrong, on a square that was right and could break (a legitimate water shadow: Route 210's cable bridge), and on one of each neighbouring kind.
5. **Keep what the owner approved.** If the fix would change squares the owner did not ask about, do not let it: give the new behaviour an explicit switch that the overworld leaves off (`Canvas(game_alpha=False)`, `Textures.image(..., faithful=False)`: the overworld still draws its see-through textures as it did, rooms get the game's alpha), tell the owner what the switch holds back and what turning it on would change (ponds opaque, glass roofs, small trees appear), and record it in `11-ui-conventions.md` and `TODO.md`. A change they can see and did not ask for is a regression to them.
6. **One full build, in the background**, into the mock database: `tools/build_map_pack.py ROM --publish --import-edits-from soullink`. Run it as a plain background command with its output in a log file (a `&` inside a background command ends with the shell and the build never starts). A data-only run (`--no-pictures`, or `build(path, draw=False)` from a script) takes a minute and checks everything that is not a picture: counts, names, markers, doors.
7. **Look in the real page**, with `tools/browser_check/drive.mjs` and a scenario file: search the place, take the screenshot, read it. Restart `tools/preview_server.py` when `tracker/` changed (the page talks to it; the old process keeps the old code).
8. **Hand over**: what changed in the owner's words, what they must look at, anything their saved edits no longer apply to (markers of routes that bend are the build's now), the live commands (`tools/publish_map.py --with-edits`, rollback `tools/use_map_pack.py <version>`), after backing up the live map (`tools/map_pack_backup.py export <version> --database soullink`, then verify it against the database). Never write to the live database. Commit and push only when told.

## Reading a complaint

| What they say | Usually | Look at |
|---|---|---|
| "no water in X" | the water is a model whose texture is see-through and was dropped (alpha), or it is under the floor | `map_lab.py materials`, `textures`; `Canvas.draw` thresholds |
| "water under the shadow of a bridge" | the model has no floor there; the shadow falls on the backdrop | `Canvas.fill_shadow_holes` (ground on both sides, ground below: filled; water polygons or open sea: left) |
| "tree line / rock looks wrong" | a filler file or skin chosen wrongly, or the owner's decision not written down | `01-evidence.md`, the region's `why` |
| "the marker is in the wrong spot" | the rule that places it, or an editor position that overrides the build | `skip_markers` in `build_map_pack.py` (`BENT_ROUTES`), `carry_edits` |
| "I can't find X" / "not clickable" | a discoverability problem, not a data one: check the live data first (a published pack can be older than the preview) | the live database, then the page |
| "wrong name" | the label comes from the game's own source names | `tools/map_rooms.py` (`room_names`), `tools/data/map_header_names_<game>.txt` |

## Rooms, doors and names (what the sub-map work settled)

- **One record for a door, everywhere**: `[x, y, map, ax, ay]`: where it stands, the map it opens into, the tile you arrive at there (rooms only). The arrival is the destination map's own door that the warp names (`Warps.arrival`), so an entrance opens the room where you would really step in. A room's doors, a place's `entrances` and the `enter` of its main marker all use it (`tools/map_rooms.py`, the top of the file).
- **Every named map that is not on the overworld is a room**, houses and shops included (any may hold an item), except maps the game itself calls unused or unknown unless they hold an item or wild Pokémon. A blank room (nothing drawn) is dropped and doors to it do not open.
- **A room's label** is the game's own name for the map with the place's words cut off ("1F", "B1F", "Pokémon Center 2F", "Gate to Pastoria City"). The names come from the decompilation's list (`tools/fetch_map_header_names.py`); a game or hack the list does not fit falls back to "Room N".
- **A building is the rooms its doors join** (`group_buildings`): a Pokémon Center's floors, a cave's rooms, a gym's; a house beside a cave is its own. Each overworld door into one is a marker (`pack.buildings`); places with a pin of their own for their door (caves, towers, gyms) are not listed. Click chooses, double-click opens.
- **A room shows its own wild table** (`room.table`, an index into the area's tables); the whole place is one click away.
- **The view snaps**: a room that fits is shown whole and centred (its occupied tiles, `room.box`, not the 32-tile square it sits in); a room too big is centred on where the door put you, with a ring that pulses there.

## Things not to repeat

- Do not decide a texture is "water" or "glass" from its name alone; print its alpha as the game stores it and as the renderer uses it.
- Do not change the overworld's look as a side effect of a fix for a room (or the other way round).
- Do not let a saved editor position silently override a rule the owner asked for; list the affected markers in the handover.
- Do not report the live site as wrong before reading the live database: the owner may be looking at an older published pack.
