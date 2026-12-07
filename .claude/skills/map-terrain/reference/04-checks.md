# Checking the ground

Look at the real pictures, not at the plan. Each check is something that was wrong once.

## 1. The whole overview, with the squares numbered

Fetch `overview.png` of the newest pack from the mock database (`map_pictures`, `_id` `<pack>:overview.png`), draw each square's `x,y` on it and look at the lot. What to look for:

- water where the land clearly goes on (inside a loop of routes, between two named places on one road);
- land where there is sea (a spur into the water with nothing named on it);
- one colour of rock or tree where the area changes (the dark rock should stop where the mountain does);
- a mountain with no way down to the route that leaves it;
- a hard edge in the middle of a field.

## 2. Full-size crops of every kind of boundary

Compose the squares' own pictures (`<x>_<y>.png`) at 1:1 or 1:2 around each boundary and look for: trees off-centre against a neighbour's, a visible line where two squares meet, a strip of ground showing under the last row of trees, a tree colour that differs from the next square's, a pale or blue gap between trees. Boundaries to look at: filler forest against a route's own forest; each rock against each other rock; snow forest against the snow route; every coast; the squares round Mt. Coronet's middle (built by the builder, not by a region).

## 3. The report

Open `docs/terrain-report.md`: does every region's reason read as true, and does the "drawn as" column say what the picture shows (a skin you did not expect is a sign that "nearest named area" picked the wrong area: give that region a `skin`)?

## 4. In the browser

The map page, zoomed to a boundary, and the map editor (`/preview.html#admin`): all squares load (750 pictures take a while on the preview server; one is retried if its connection drops), one can be painted, "Save N squares" appears. Take screenshots with `tools/browser_check/drive.mjs`.

## 5. The things around the map that the same pass finds

- The shop markers: each shop building once. Two markers for the same shop name mean the shop table lists two interiors; keep the one with the clerk.
- The Great Marsh (or any picture the builder places): it must land on squares planned as sea, with room for its whole block.
- The areas' markers: an area with many entrances (Mt. Coronet, Eterna Forest) is found by search through its single marker; see the TODO for the multi-entrance design.

## 6. Before the owner publishes

`tools/map_pack_backup.py export <live version>` (a copy of what the site shows now, checked against the database), then `tools/build_map_pack.py ROM --publish --import-edits-from soullink`, look again, and hand over `tools/publish_map.py --with-edits` and the way back: `tools/use_map_pack.py <old version>`.
