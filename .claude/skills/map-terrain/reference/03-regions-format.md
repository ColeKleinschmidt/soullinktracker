# The regions file and the report

`tools/data/layout_<game>.json`, key `terrain` (the file also holds hand-placed exceptions such as `greatMarsh`).

```json
{"terrain": {
  "_about": "...",
  "fillers": {"forest": 173, "rock": 175},
  "fillerNames": {"173": "forest filler", "174": "deep-sea water filler", "175": "rock filler", "...": "..."},
  "snowTrees": {"square": [9, 2], "box": [0, 56, 48, 64]},
  "townMap": {"scale": [7.0, 7.75], "offset": [20, -14]},
  "regions": [
    {"name": "Stark Mountain's dark rock", "kind": "rock", "skin": "Stark Mountain",
     "why": "What the evidence is and what was decided.", "squares": [[20, 1, 24, 1], [24, 2]]}
  ]}}
```

| Key | What it is |
|---|---|
| `fillers` | The land files the builder draws for `forest` and for `rock` (and `snow`, which is rock with a snowy skin). Find them with `tools/terrain_analysis.py`: the filler kinds and their counts are its first output. |
| `fillerNames` | A name for each filler land file, for the report and for `terrain_analysis.py --fit` (it needs one called "deep" and the land ones called forest, rock or ground). |
| `snowTrees` | Where to copy the game's snow trees from: the square (pack coordinates) and a box in pixels `[x, y, width, height]` inside it, in dense forest, at least three trees across. Only needed if a region is `snowforest`. |
| `townMap` | The fit of the Town Map to the squares, from `terrain_analysis.py --fit` (used only by that tool). |
| `regions[].kind` | `sea` (nothing is drawn), `forest`, `rock`, `snow` (the filler with a snowy skin), `snowforest` (copied snow trees), `own` (the filler square the game has there, redrawn). |
| `regions[].skin` | The name of a named area whose textures to draw with. Leave it out and the nearest named area's are used. |
| `regions[].why` | The reason, in plain words: what the game has there, what the Town Map shows, what it touches, what the owner decided. This is what ends up in the report, so it must be true. |
| `regions[].squares` | `[x, y]` or a block `[x0, y0, x1, y1]`, both ends included, in the pack's own coordinates (row 0 is the top row of the pack). |

The builder (`terrain_regions` then the checks in `build()`) refuses to run if a square is in two regions, a region names a square that already has a map of its own or is part of Mt. Coronet's middle, a skin is not a named area, an `own` square has no filler, or **any square is in no region**. That is the point: an unexplained square is an error, not a default.

## Writing regions well

- One region per body of water, per stretch of coast, per mountain flank, per forest: small enough that its reason is one idea, large enough that you can read the list. Platinum has 23 for about 560 squares.
- Start from the grids of `tools/terrain_analysis.py`: land squares first (so each gets a skin and a reason), then the sea in bodies. A scratch script that lists the squares each region really holds and the ones left over (and compresses them into blocks) beats counting by hand.
- Prefer a reason that cites two sources (the game's filler *and* the Town Map, or the Town Map *and* the named area beside it) and say when they disagree and who decided.
- Never list a square the builder owns (a named square, or Mt. Coronet's middle).

## The report

`docs/terrain-report.md`, rewritten by every build: a table of regions with their ground, skins, count and reason, and then **one row for every square** of the grid: `x, y | what the game has (a named area, a filler kind, nothing) | what it is drawn as now | the region`. This is the answer to "why is that square like that". It is generated, so never edit it; change the region.

## Changing a square later

- One square, once: paint it in the map editor and save (every square has a picture, the sea too). An edit made over a square the build now draws differently is not carried across a rebuild (the build says so in its "Not carried" line); one made over the same picture is.
- For good: change the region in the layout file, rebuild into the mock database (`tools/build_map_pack.py ROM --publish --import-edits-from soullink`), look, and give the owner `tools/publish_map.py --with-edits`.
