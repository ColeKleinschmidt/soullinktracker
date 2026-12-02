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
  `http://localhost:5180/preview.html#admin`, or use the **Admin** tile in the preview's top bar. This one needs no sign-in and edits the preview database.

## What you can do

| Tool | Key | What it does |
|---|---|---|
| Brush | B | Paints tiles; `[` and `]` change its width |
| Rectangle | R | Fills a dragged block with the tile, or repeats a copied block across it |
| Fill | F | Replaces the joined-up tiles that look like the one you click |
| Pick | I | Takes the tile under the cursor (Alt-click does this from any tool) |
| Select | S | Drags a block; Ctrl+C copies it, then click to paste |
| Pixel | P | Paints single pixels; Alt-click takes a pixel's colour |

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
