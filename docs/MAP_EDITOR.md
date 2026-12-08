# The map editor

For the site's administrator. It paints on a game's map with the game's own tiles, so the small
inconsistencies the map builder leaves can be fixed by hand. It works on any game's map pack, because it
only uses the pack's pictures, never the game file.

## Opening it

- **On the site:** sign in as an administrator and choose **Admin dashboard** in your account menu (or go to
  `/#admin`), then **Open the map editor**. Administrators are the Discord user numbers listed in the `ADMIN_DISCORD_IDS` setting,
  separated by commas. Set it in Render's environment (and in `.env` for local runs). Anyone else is refused
  by the server, not only hidden from the menu.
- **On your computer:** start `tools/preview_server.py` and the dev server, then open
  `http://localhost:5180/preview.html#admin` (there is no button for it in the preview). This one needs no sign-in and edits the preview database.

## What you can do

| Tool | Key | What it does |
|---|---|---|
| Brush | B | Paints tiles; `[` and `]` change its width |
| Rectangle | R | Fills a dragged block with the tile, or repeats a copied block across it |
| Fill | F | Replaces the joined-up tiles that look like the one you click |
| Pick | I | Takes the tile under the cursor (Alt-click does this from any tool) |
| Select | S | Drags a block; Ctrl+C copies it, then click to paste |
| Pixel | P | Paints single pixels; Alt-click takes a pixel's colour |
| Markers | K | Drags an area's marker to where it belongs |
| Move | M | With a block selected: lifts it off the map and puts it down elsewhere |

Scroll to zoom, hold Space or use the right mouse button to drag, G shows the grid, Ctrl+Z and Ctrl+Y undo and
redo, Ctrl+S saves. The palette on the left holds every game tile that appears at least twice in the map,
most used first. Squares with unsaved edits are outlined in red.

## How edits are kept

Saved squares are stored apart from the pack in the `map_overrides` collection, keyed by game, pack
fingerprint and picture name. The server shows them instead of the pack's own pictures, and the overview is
rebuilt from them when you save. **Revert square** and **Revert all** delete them, which brings back the map
as it was built.

- Edits belong to one pack (one fingerprint). Rebuilding the pack with `tools/build_map_pack.py` makes a new
  fingerprint, and edits do not follow it. Re-do them, or copy them with a small script, before relying on a
  rebuilt pack.
- To move edits made on your computer to the site, run `tools/publish_example.py --with-edits`. That
  replaces any edits made on the site itself, so it only happens when asked.

## Moving a whole section

Select a block (for example the Great Marsh), then choose **Move**. The block lifts off the map and follows the
cursor; click, or press Enter, to put it down. Arrow keys nudge it a tile at a time and Esc puts it back. The place
it left is filled with **Gap**: the open sea, the tile you picked, or nothing. With **markers too** on, the area markers
that were inside the block move by the same distance. Copy (Ctrl+C) leaves the block where it is, and then the block
can be placed any number of times or repeated across a rectangle.

## Markers

Marker positions are saved apart from the pictures, in `map_markers`, and are applied when the map is read. They are
saved with the same Save button, and **Revert all** clears them too.

**Shop markers move too.** With the Markers tool, drag a shop's Poké Dollar badge like an area's marker. It is saved in
the same `map_markers` document under the key `shop-<id>` (an area's key is its number) and applied to `pack.shops[].at`
when the map is read. A rebuild keeps shop positions the same way it keeps area markers (`carry_edits`). With the Markers
tool chosen, every marker is drawn at any zoom (other tools show them only from zoom 1.2).

**A place with several doors has a handle for each** (Mt. Coronet has seven: its main marker in the middle of the rock and a small square at each of its six doors; Victory Road has two more than its main marker, Ravaged Path, Floaroma Meadow, Oreburgh Gate and Wayward Cave one more). With the Markers tool, drag a small square like any marker; it is saved in the same `map_markers` document under `<area number>:<n>` (`n` is its place in the area's `entrances` list, counted from 0 and sorted top to bottom, then left to right) and applied to `area.entrances[n]` when the map is read. Its label at close zoom reads "<place> entrance <n+1>" (counted from 1). A rebuild keeps a moved entrance only if the new build has the same door at the same place in the list; otherwise the build's "Entrances not carried" line names it. The editor cannot add or remove a door: they come from the game's own door events.

**What the build decides and a saved position does not override:** the marker of a route that bends (Routes 209, 210, 212, 224: the build puts it in the square where the route turns, `BENT_ROUTES`) and the markers of places that are parts of another. A position moved in the editor for one of them is not carried to a new build. An entrance is a door (`[x, y, the room it opens into, where you arrive]`): moving it changes where it stands, not where it leads. The markers of buildings (`pack.buildings`) are the builder's and cannot be moved here; the gyms' markers are on their doors by `MARKER_BUILDINGS`.

## Placing parts by hand in the builder

`tools/build_map_pack.py` reads `tools/data/layout_<game>.json` if it exists: the ground of every square without a map of its own

(`terrain`), the places whose gates are listed as entrances (`multiEntrance`) and the parents of rooms the game reaches by a script
(`submaps.parents`), the places nobody can reach (`submaps.hidden`), where parts' markers stand (`submaps.markers`), which parts have none (`submaps.noMarker`) and the labels of rooms (`submaps.labels`). Use it when something is wrong for every rebuild, not only this one. The caves, towers and other places that do not fit
on the overworld are not drawn on it at all: each room is a sub-map picture the page opens from the area's panel, and the editor does not
change those.

## The empty squares: what every square without a map of its own is

The game's map has squares with a map of their own (towns, routes, cave mouths) and the rest: filler it draws with plain forest, rock or water,
and gaps where it draws nothing. Drawn as water they are wrong wherever the land really goes on (the water between Solaceon Ruins and the Ruin
Maniac Cave is mountain, not sea), and the game's own filler looks wrong beside the area it stands in (bright default trees, pink rock beside dark
Stark Mountain). The `terrain` part of the layout file decides every one of them, with the reason, and the builder draws them from the game's own
filler squares with the textures of the area they belong to, so rock, trees and snow have the right look and line up on the game's own grid.

**The full method, and how to do it for another game, is the `map-terrain` skill** (`.claude/skills/map-terrain`). In short:

- `tools/data/layout_<game>.json`, `terrain.regions`: each region has a ground (`sea`, `forest`, `rock`, `snow`, `snowforest`, `own`), a skin (the named
  area whose textures it is drawn with; the nearest by default), its squares, and a `why`. Every square of the grid must be in exactly one region, be
  a named square, or be Mt. Coronet's middle (the builder's); the builder stops otherwise.
- `docs/terrain-report.md` is written by every build: the regions with their reasons and **one row for every square** (what the game has there, what it is now, why).
- `tools/terrain_analysis.py <game file> [--fit]` prints the evidence (what the game has in each square, and its own Town Map's land and highland
  lined up with the squares); `tools/town_map.py <game file>` draws the Town Map.
- **Every square has a picture**, the sea included, so any square can be painted in the editor. An edit over a square the build now draws differently
  is not carried across a rebuild (the build lists it as "Not carried"); an edit over the same picture is.
- To change a square for good, change its region and rebuild; to change it once, paint it and save.

Platinum's decisions (owner's and mine) are in `docs/games/platinum.md`; the owner's are in `.claude/skills/add-game/reference/11-ui-conventions.md`.

## Putting a rebuilt map on the site

`tools/publish_map.py` copies the newest map pack of each game from the preview database into another one (the site's
by default), with `--with-edits` to bring the editor's edits as well. It touches nothing else.

**Before publishing a new version, keep the one the site shows now.** Publishing adds the new version beside the old
one (each is stored under its own fingerprint) and the site shows the newest-published, so the old one stays in the
database and `tools/use_map_pack.py <old version>` shows it again. For a copy outside the database too:
`tools/map_pack_backup.py export <version>` writes it to `backups/<game>-<version>/` (pack, pictures, edits, marker moves; it
only reads), and `tools/map_pack_backup.py restore <folder> --database <name>` puts it back. Check a backup against the database
before relying on it (the one made on 2026-12-07 for `04ff6048d727c08028de` was compared document by document and restored into a
scratch database).

## When the site's map looks different from the preview's

The site and the preview each serve the newest map pack in their own database, and nothing keeps them alike: after the builder is fixed, the site keeps showing the old drawing until the new pack is published to it. Compare before changing the builder (read only): the hash of one square's picture in each database's newest pack (`map_pictures`, `_id` `<pack>:<square>.png`; an editor edit, in `map_overrides`, wins over it). Solaceon Town "all under water" was this: the site's pack was older, and the builder had been right for a while.

## Keeping edits made on the site through a rebuild

Edits belong to one map version. To rebuild the map and keep the edits made in the site's database:

```
.venv/Scripts/python tools/build_map_pack.py "<game file>" --publish --import-edits-from soullink
.venv/Scripts/python tools/publish_map.py --with-edits
```

The first command builds into the preview database and brings every edited square and marker from the site's
newest map across. Edits win over the build, except over a part the build removed on purpose (the old Spear
Pillar picture), the markers of places that are now parts of another place (they stand on its marker) and the Great Marsh's marker. The second command copies the
result to the site's database. Save everything in the editor first: edits that were never saved are not in the
database to bring across.
