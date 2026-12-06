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

**Shop markers move too.** With the Markers tool, drag a shop's blue Poké Dollar disc like an area's marker. It is saved in
the same `map_markers` document under the key `shop-<id>` (an area's key is its number) and applied to `pack.shops[].at`
when the map is read. A rebuild keeps shop positions the same way it keeps area markers (`carry_edits`). With the Markers
tool chosen, every marker is drawn at any zoom (other tools show them only from zoom 1.2).

## Placing parts by hand in the builder

`tools/build_map_pack.py` reads `tools/data/layout_<game>.json` if it exists. `{"greatMarsh": {"square": [18, 15]}}`
puts the Great Marsh's top left corner on that square instead of where the builder would choose. Use it when a part is
in the wrong place for every rebuild, not only this one.

## Putting a rebuilt map on the site

`tools/publish_map.py` copies the newest map pack of each game from the preview database into another one (the site's
by default), with `--with-edits` to bring the editor's edits as well. It touches nothing else.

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
Pillar picture) and the Great Marsh's marker, which follows where the build put it. The second command copies the
result to the site's database. Save everything in the editor first: edits that were never saved are not in the
database to bring across.
