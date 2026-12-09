# Phase 6: the map pack (areas, pictures, markers)

Goal: one map pack per game version: the overworld drawn from the game's own 3D models, every area named and placed (overworld squares, or a marker at the door for caves and buildings), with encounters, trainers, items and specials attached. Built once, stored in the database, shared by everyone playing that version.

## Running the builder

```
.venv/Scripts/python -X utf8 tools/build_map_pack.py "<rom>" --no-pictures          # quick: data only, prints counts
.venv/Scripts/python -X utf8 tools/build_map_pack.py "<rom>" --publish                # draw everything, save to the mock database
.venv/Scripts/python -X utf8 tools/build_map_pack.py "<rom>" --publish --import-edits-from soullink   # keep the site's map edits
```

It prints the game code, map size in tiles, area counts (on the overworld, through doors), areas with wild Pokémon, species, pack size, picture count and fingerprint, and writes `docs/trainer-review.md`. Drawing takes a while (it prints each row).

`--no-pictures` is the fast loop for data work. `build(path, draw=False)` from Python gives the pack dict to inspect in a scratch script.

## What the builder reads (Platinum)

### Map header table (ARM9)

`map_headers()` finds it by shape: the map count comes from `fielddata/maptable/mapname.bin` (16 bytes per map, internal names like "EVERYWHERE"), then it looks for consecutive 24-byte rows whose index fields all stay below the counts of the files they point into, checking every 53rd, every 7th, then every row. Fields (struct `<BBHHHHHHHHBBBBH>`, names from the decompilation's `MapHeader`):

| Index | Field | Used for |
|---|---|---|
| 0 | area data id | which texture sets to draw with (`area_data.narc`) |
| 1 | unknown / model set | |
| 2 | map matrix | 0 is the overworld; other matrices are interiors and caves |
| 3 | script file (index into `scr_seq.narc`) | the zone's own scripts: items people give (phase 7) |
| 4 | init script file | |
| 5 | message bank | the zone's text |
| 6, 7 | day and night music | |
| 8 | wild encounter file (0xFFFF none) | phase 5 |
| 9 | event file (index into `zone_event.narc`) | people, signs, hidden items, warps |
| 10 | location name (line in the place-name bank) | the area id, and the number a Pokémon records |
| 11 to 14 | name window style, weather, camera, flags | |

Many maps share one location name (a town's houses, a cave's floors); the builder groups them into one area by field 10.

### Matrices and squares

`matrix_grid()` reads a matrix: width, height, whether it has per-square map headers and heights, a name, then the grid of map header ids and the grid of `land_data` file numbers (0xFFFF for none). A square is 32×32 tiles (`SQUARE`).

### Land data (one per square)

Header of four u32: permissions size (2048 = 32×32 u16), buildings size (48 bytes each), model size, BDHC size. Permissions: bit 15 set means blocked (`tile_kind`), used to find where you can walk so an area's label sits on open ground (`main_piece`). Buildings: model number, x, y, z (fixed point /4096), rotation and scale. The model is a BMD0 with textures from the area's texture set.

### Drawing (`render_world` and `tools/nds_models.py`)

`nds_models.py` decodes BMD0 models and TEX0 textures (all DS texture formats used by field maps) into textured triangles and draws them from above with a tilt (`TILT` 0.45) at `DETAIL` pixels per tile (8). Squares the game leaves empty become the game's own water pattern (`ocean`, the four-colour weave in `WAVES`); filler rock gets grain (`tidy_filler`); **Water is not always sea:** the squares the game leaves empty or fills with plain water include holes inside the land, and its forest and rock filler looks wrong beside the area it stands in. `terrain.regions` in `layout_<id>.json` decides every square that has no map of its own (sea, forest, rock, snow, island), with the reason, and `build()` draws them from the game's own filler land files with the textures of the area they belong to, and for forest the kind of tree its neighbours draw (`terrain_regions`, `render_world(plan=...)`, `snap_tree_rows`, `with_trees`), so rock and trees have the right colour and kind and sit on the game's grid. The same pass lights cave mouths (`light_cave_mouths`), makes an island the game draws a corner of whole (`carve_island`) and lifts items, shop badges and door markers by the height of the ground under them (`rise_at`: the picture is tilted). Every square of the grid then gets a picture so the editor can paint any of them, and `docs/terrain-report.md` says what every square is and why. **The method is the `map-terrain` skill.** Pictures are cut into one PNG per square (`x_y.png`), plus `overview.png` (half size), trainer class pictures, and `tileset.png` (every tile seen at least twice, for the map editor).

### Areas and where they go

- **Overworld areas**: the squares whose map header names them. Label in the middle of the biggest walkable piece (`main_piece`), or the middle of the block for small towns.
- **Inside areas** (caves, buildings, other worlds): no squares. The builder follows warps (`doors()`, warps are 12-byte records after the signs and people in the event file) outward from the overworld, breadth first, and marks each inside area at the door it is entered from (`inside: true`). Areas with many doors (a mountain) go in the middle of them, and a place with wild or special encounters that has several doors lists the others as `entrances` (`[x, y]` in tiles, sorted top to bottom then left to right; doors under `ENTRANCE_MERGE` tiles apart are one): the viewer draws each as a small dot that selects the place and brings all of them into view, and the editor drags each (saved as `<area>:<n>`). Two markers on one spot are spread in a spiral.
- **Hand-placed exceptions** (Platinum): Mt. Coronet's middle is a block of empty squares drawn as rock with its marker in the middle; `EXTRA_MARKERS` adds markers for gyms and the like beside their towns; `layout_<id>.json` lists the places entered by several doors that have ground of their own (`multiEntrance`: Eterna Forest) and the parents of rooms the game reaches by a script (`submaps.parents`). Every game will have a few of these; keep them in clearly named, commented tables and in `layout_<id>.json`, never as silent magic numbers.
- **Rooms: every map that is not on the overworld** (caves, towers, the Battle Frontier, Spear Pillar, the Distortion World, Amity Square, Old Chateau, the Great Marsh, and every house, shop and Pokémon Center). Each has a matrix of its own (one to a few squares), which the same renderer draws (`render_world` on `Interiors.grid`, on a dark ground): one picture per matrix, `sub_<matrix>.png`, 8 pixels to a tile, written `pack.submaps`. All of it except the drawing is `tools/map_rooms.py`: `Warps` (each map's doors from its event file, and `arrival`: the destination map's own door that a warp names), `room_names` (the label of each room from the game's own source names, `tools/data/map_header_names_<game>.txt`, fetched by `tools/fetch_map_header_names.py`: "1F", "B1F", "Mart", "Pokémon Center 2F", "Gate to Pastoria City"; a game or hack the list does not fit has none and the page says "Room N"), `Interiors` (a room's grid, how far its ground is drawn up the tilted picture, its record). **A room is `{id (the game's map number), area, name, matrix, w, h (squares), doors, table, ink, box}`.** **One shape for a door, everywhere: `[x, y, map, ax, ay]`**: the tile it stands on, the map it opens into and the tile you arrive at there (rooms only: a door out to the overworld, `pack.maps[to][1] == 1`, is `[x, y, map]`). A place's `entrances` (the other doors of a hunting place on the overworld) are the same rows, and `area.enter = [map, x, y]` is the room its main marker opens into (the door nearest the marker). Moving an entrance in the editor changes where it stands, not where it leads. `table` is which of the area's wild tables the room has (`areas[].tables`), `ink` how much of the picture is the room, `box` the tiles it occupies (a house is a small part of its 32-tile square, and is shown at its own size). Every named map is kept except the ones the game calls UNUSED_ or UNKNOWN_ (unless they hold an item or wild Pokémon); a room with nothing to draw is dropped and doors to it do not open. An item in a room has its map and spot as the last number of its row (`[area, x, y, item, count, how, flag, rise, [map, x, y]]`, x and y null), lifted by the ground's height like the overworld's. **A part of another place** (reached only through another place's rooms: Spear Pillar from Mt. Coronet, the Battle Frontier's five facilities from its hall, Old Chateau from Eterna Forest, Amity Square from Hearthome) has `areas[].parent` and a marker of its own on a ring round its parent's (`PART_RING`; the editor can move it; its `enter` is the room it is entered by) and is found in its parent's panel; the door-following (`parent_map`) finds parents, and rooms the game reaches by a script (the Distortion World, the Hall of Origin) are named in `layout.submaps.parents`. **Buildings** (`pack.buildings`, `SubMap.building`, `group_buildings` and `building_name` in `tools/map_rooms.py`): the rooms of one place that doors join are one building (a Pokémon Center's three floors, a cave's rooms, a gym's); a house beside a cave (Iron Island's) is another, since no door joins them. Each overworld door into a building of a place with ground of its own (a town, a route, Iron Island) is a marker: `{id (its lowest room), area, name ("Pokémon Center", "South House", "Lost Tower": the words its rooms' labels share, or the label without its floor), doors: [[x, y, map, ax, ay]]}`. Places with a pin of their own for their door (a cave or tower with no ground, the gyms, the forest whose gates are dots) have no building markers. `EXTRA_MARKERS` gyms (and Celestic Ruins) are tied to their building by `MARKER_BUILDINGS`: the marker stands on the building's real door, `enter` opens it, and its rooms and items belong to the gym, not the town. `area.enter` exists only for a place with a pin of its own (no routes, no towns). A room carries `rise` (how high its ground is drawn: one number, or a grid of 4 by 4 tile blocks) so a player can be drawn on the floor. **In the page the rooms are a second view of the map panel** (`SubMapView`, with `RoomBar` over it and `InteriorCard` over the overworld; the state is `useInside` in `rooms.ts`): **a click on a marker chooses it (and the door it stands on), a double click opens its interior** (pins with an interior, entrance dots, building markers, a shop's badge); choosing a place with an interior, or a building, raises a card on the map (a picture of the room behind the door, its rooms and items, "View interior", and a button for each place included in it such as Spear Pillar), and the panel beside the map is about that building (its wild table, its items); the room opens centred on the tile you arrive at, with a pulsing ring; the bar over a room has Overworld, the rooms of the building (a place with no ground: all its rooms; the one shown glows) and the places included in it; a part of a place is chosen like any other (its flag or plate chooses it and raises its card; View interior or a double click opens its room; the plates that say "open it", in the bar over a room and the panel's lists, open it in one click). **Your partner** is drawn in the room they are in (their tile, lifted by `rise`; their chip in the bar has a pink dot), and on the overworld on their building's door (`whereIs`). (The first version was a pop-up that had to be found at the foot of the side panel, the second a button in the bar that nobody saw, the third a card that said "you can go inside": the owner asked for a professional wording, markers on every building and double-click to open.) **Rendering notes:** a polygon with no texture takes its material's own diffuse colour (black for a cave's void, grey for a floor), never white; a land file that is only untextured flat planes (the Battle Tower hall, the Distortion World's first squares) is a placeholder floor the game does not show; **see-through textures (A3I5, A5I3: water, glass, smoke) are decoded with the game's own alpha in rooms; the overworld keeps the look it was approved with (`game_alpha=False`: the alpha wraps in 8 bits and makes them nearly invisible), see `map-terrain/reference/05-iterating.md`**; a room is drawn over its own floor, not over the sea.
- **Parts' markers, pin-less parts, stage labels, people** (`layout_<game>.json`, `submaps`): `hidden` (places nobody can reach in play, such as the Hall of Origin: left off the map with their rooms), `parents` (a part the doors never reach, or a stage of another place), `markers` (a tile and the reason, for a part whose ring round its parent does not make sense; the children of a placed part ring round it), `noMarker` (a part that is only a room of a building, or a stage of a cave, that already has a marker: `area.pin = false`, `at` is the parent's, the editor does not list it, `MapView.shows` draws nothing), `labels` (a room's label by the game's own name for its map, where the name says too little: Route 214's three caves). **Which door opens which room is looked up by place** (`lead_of[(place, spot)]` in `build_map_pack.py`): the game can put several maps behind one door tile (Route 214's cave: short, long, tunnel), and the first one must not answer for the others. **`pack.people`** (`tools/map_people.py`, `read_people`): the people worth looking for, found by what their script does (the commands' numbers are their places in pret/pokeplatinum's `include/data/scripts/scrcmd.h`: the move tutor's menu 548/549/741/742/401, the Move Reminder's 543/545/547, the Move Deleter's 454+457; a script with several kinds is the test menu and skipped; a script no person on the map runs is skipped): `{id, kind, name, area, note, words (what else the search finds them by), sprite (the event file's "graphics" number: the kind of person, a hiker, an old woman) and facing (0 up, 1 down, 2 left, 3 right), sub: [map, x, y] (the tile in the room's picture), at (the building's door on the overworld), moves}`; **their picture is the game's own overworld sprite of their kind**, `npc_<sprite>.png` (four standing pictures of 32 by 32 pixels side by side, in the order of `facing`), cut from `data/mmodel/mmodel.narc` by `nds_sprites.overworld_sheet` (the member of each kind is in `tools/data/object_event_sprites_platinum.json`, from `tools/fetch_overworld_sprites.py`); the Shard tutors' moves are `tools/data/move_tutors_platinum.json` (`tools/fetch_move_tutors.py`), the two older tutors' are `TUTOR_NOTES` (from their scripts). A game whose scripts the commands do not fit has none, and the page shows none. The Day Care couple use shared scripts (script numbers 9500 and up) and are not found yet.

### What else goes into the pack

### Where a player is: `pack.maps` and `pack.origin`

`maps` has one entry per game map, by its number in the header table: `[area id, 1 if the map is in the overworld (matrix 0), else 0]`. `origin` is `[left * SQUARE, top * SQUARE]`: where the pack's picture starts in the overworld's tiles, since a player's x and z outdoors count from the overworld's corner. Together they let `whereIs` turn a snapshot's `location` into a spot (a tile outdoors, the area's marker inside). **Check:** a location from a real dump lands inside the area the game names (Platinum: map 344, x 240, z 750 is Route 203, pack tile (240, 590)). A published pack gets these with `tools/update_trainers.py` (it patches `pack.maps` and `pack.origin` in place), so an old pack needs no rebuild.


Encounters (phase 5), trainers (phase 8), items and item names (phase 7), specials and roamers (phase 5), what wild Pokémon may hold (personal bytes 12 and 14: first item 50%, second 5%, both the same means 100%), and `species` (name, family, types) for every species used anywhere in the pack.

Pack fields: `format` (`PACK_FORMAT`, bump when the shape changes), `look` (`LOOK`, bump when pictures are drawn differently so a new pack replaces the old), `game`, `gameCode`, `revision`, `width`/`height` (tiles), `square`, `detail`, `overview`, `have` (squares with pictures: every square of the grid), `tileset`, `roaming`, `trainers`, `items`, `itemNames`, `held`, `areas`, `species`, `fingerprint` (first 20 hex of a SHA-256 of the pack: the same game always gives the same fingerprint).

## The database and publishing

Collections: `map_packs` (`_id` = `<game>:<fingerprint>`, `game`, `published`, `pack`), `map_pictures` (`<key>:<name>` with the PNG), `map_overrides` (map editor squares), `map_markers` (map editor marker moves). The site shows the newest-published pack of a game.

| Step | Command |
|---|---|
| Build into the mock database (`soullink_mock`) | `build_map_pack.py ROM --publish` |
| Copy the newest packs to the site's database | `tools/publish_map.py` (`--with-edits` to bring editor edits) |
| Choose which pack the site shows | `tools/use_map_pack.py` (list), `tools/use_map_pack.py <fingerprint>` |
| Refresh trainers, items and species without redrawing | `tools/update_trainers.py ROM --database soullink_mock` (and `--database soullink` for live; the owner runs live updates) |

Editor edits belong to one fingerprint. A rebuild makes a new fingerprint; `--publish` carries edits from the previous pack only for squares the build left unchanged, and `--import-edits-from soullink` brings every edited square from the site's newest pack (except `SKIP_EDITS`). See `docs/MAP_EDITOR.md`.

## Expected changes for other games

- **Diamond/Pearl**: same formats and the same overworld as Platinum, with Platinum's additions missing (Distortion World, some changed areas). The builder should mostly work after the file names change (`pl_` prefixes).
- **HeartGold/SoulSilver**: same model and texture formats, numbered file paths, Johto and Kanto as separate stretches of one matrix or separate matrices (check), seasons are not a thing but there are more interiors. Expect new hand-placed exceptions.
- **Gen 5**: different map container and header format, seasons change the textures. `nds_models.py` may need new texture formats checked. Expect the most new work here.

## Checking the map

1. `--no-pictures`: every area with wild encounters has a marker (`at` not null) and none is called "Mystery Zone".
2. Draw it, publish to the mock database, open the preview (`tools/preview_server.py` and the Vite dev server on port 5180, then `/preview.html#map`) and look at the whole overview: every edge, every coast, every cave entrance, every town. Write anything odd into the notes' Map section.
3. For each area that has encounters, click its marker: right name, right place, right tables.
4. Fix systematic problems in the builder; fix one-off squares with the map editor (`/preview.html#admin`), which saves per square.
5. **Decide what the empty squares are** with the `map-terrain` skill: `tools/terrain_analysis.py <ROM> --fit` for the evidence (the game's filler kinds, its Town Map lined up with the squares), regions in `layout_<id>.json` each with its reason, a build, then look at the whole overview and at full-size crops of every boundary. Hand-made fixes belong in the layout file, never in the code.

## Gate

All areas with encounters placed correctly, the overview checked edge to edge, notes list any square left for the map editor.
