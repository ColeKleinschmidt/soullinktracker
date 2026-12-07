# The regions file and the report

`tools/data/layout_<game>.json`, key `terrain` (the file also holds hand-placed exceptions such as `greatMarsh`).

```json
{"terrain": {
  "_about": "...",
  "fillers": {"forest": 173, "rock": 175, "snow": 178, "forests": [173, 176, 177, 179]},
  "fillerNames": {"173": "forest filler", "174": "deep-sea water filler", "175": "rock filler", "...": "..."},
  "treeVariants": {"conttree": {}, "conttree2": {"conttree_b": ["conttree2_b", "conttree2_b"], "conttree_t": ["conttree2_t", "conttree2_t"], "tree01": ["tree2_01", "tree2_01"]},
                   "conttree3": {"conttree_b": ["conttree3_2", "conttree3_2"], "conttree_t": null, "tree01": ["tree3_02", "tree3_02"]}},
  "coastStyle": {"south": [["624a4a", "5a4139"]], "side": [["73736a", "5a4139"]], "north": [["5a4139", "8b6262"]], "foam": ["316bc7", "528de1"]},
  "townMap": {"scale": [7.0, 7.75], "offset": [20, -14]},
  "keepEdits": ["2_17.png"],
  "regions": [
    {"name": "Stark Mountain's dark rock", "kind": "rock", "skin": "Stark Mountain",
     "why": "What the evidence is and what was decided.", "squares": [[20, 1, 24, 1], [24, 2]]}
  ]}}
```

| Key | What it is |
|---|---|
| `fillers` | The land files the builder draws for `forest`, `rock` and `snow` (the game's flat snowy ground), and `forests`: every forest filler the game has (one per kind of tree), which is drawn as it is on any `forest` square where the game has it. Find them with `tools/terrain_analysis.py`: the filler kinds and their counts are its first output, and a file's materials say what it is. |
| `fillerNames` | A name for each filler land file, for the report and for `terrain_analysis.py --fit` (it needs one called "deep" and the land ones called forest, rock or ground). |
| `treeVariants` | How to ask the forest filler for another kind of tree, by the kind the neighbouring squares draw (the first part of the material name: `conttree`, `conttree2`, `conttree3`). Each value maps one of the filler's own textures to `[texture, palette]` of the other kind, or `null` to leave that part out. List the textures of a mesh with `Model.materials`; compare a drawn filler with a named square at 8x before trusting an entry. |
| `coastStyle` | Only for `island` regions: the colours of a rock coast from the water inward (`south`, `side`, `north`, each a list of profiles) and the foam beside it, sampled from the game's own cliffs. |
| `townMap` | The fit of the Town Map to the squares, from `terrain_analysis.py --fit` (used only by that tool). |
| `keepEdits` | Names of squares (`x_y.png`) the owner has painted in the map editor and that the build also draws differently now. An edit over a changed square is normally brought across only if the older build's picture there equals the new one (otherwise the owner would paint over a fix and the build's change would be lost); for these squares the pixels the owner painted (what differs from the older build's picture) are painted again over the new picture, so both show. List a square here when the build says it was "Not carried", or when an edit hides a change (compare the edited square's `map_pictures` base in the old and new packs: the builds of this session did, and found three). Platinum: the Canalave pond (2_17), two squares with cave mouths (7_18, 12_17) and 15_17. |
| `regions[].kind` | `sea` (nothing is drawn), `forest` (the forest filler with the trees of the neighbours), `rock`, `snow` (the flat snowy ground), `own` (the filler square the game has there, redrawn), `island` (rock cut to a coast). |
| `regions[].skin` | The name of a named area whose textures to draw with. Leave it out and the nearest named area's are used. (Not for `forest`: its textures come from the nearest named square that draws the region's kind of tree.) |
| `regions[].trees` | `forest` only, for the squares the game leaves empty: the kind of tree (`conttree`, `conttree2`, `conttree3`), when the neighbours' vote is not right. Leave it out and the builder counts the quads of each kind in the named squares round the region and takes the most common; the report says which. |
| `regions[].coast`, `boulder`, `area` | `island` only. `coast`: a ring of points in tiles (fractions allowed), the shore of the finished island; it should leave the game's own land where that runs off a square's edge. `boulder`: `{"square": [x, y], "box": [left, top, right, bottom], "ground": [hex colours], "count": n}`, a sprite cut from a square the game draws (everything in the box that is not one of the ground colours) and scattered over the new rock. `area`: the named area whose outline should take in the new squares. |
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
