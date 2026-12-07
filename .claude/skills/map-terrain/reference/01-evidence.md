# The evidence for what a square is

Four sources, in the order of how much they can be trusted for what.

## 1. What the game itself has in the square (`tools/terrain_analysis.py`, first grid)

The overworld matrix (`fielddata/mapmatrix/map_matrix.narc`, matrix 0) gives each square a map header and a land file (`land_data.narc`; 0xFFFF means none). A square is:

- **named**: its header names an area (a town, route, cave mouth). Drawn as the game draws it.
- **filler**: a land file but no area name (the header is "Mystery Zone"). Platinum uses only seven filler land files for 480 squares: **173** forest (dense trees), **175** rock (the pink mountain rock), **174** deep-sea water, **176**, **177** and **179** other water (inland, snow country, north-east), **178** snowy cliff ground. They have no buildings; trees and rock are part of the land mesh and take their colours from the **map texture set** of the area the player is in.
- **nothing**: no land file. 257 squares in Platinum, and the game never draws them.

What a filler's *kind* means: forest and rock fillers are what the designers wanted there. Water fillers are not a statement that it is sea: the designers filled holes inside the land with water because nobody sees them. Use the water kind to tell *which* water (deep outer sea against shallow inland water against a lake), not whether it is wet.

The matrix header of a filler square is the default header (set 0), so the game's own filler is drawn with default textures. That is why it looks wrong beside the area it sits in; the fix is to draw it with that area's textures (`02-drawing.md`).

## 2. The Town Map (`tools/town_map.py`, `tools/terrain_analysis.py`, second and third grids)

`graphic/tmap_gra.narc`: the top screen is one 256 by 192 picture of the whole region drawn by the game's artists. In it: sea (24,164,189), (49,180,205), (65,205,222) with a pale shore (148,238,246); land in greens; highland in yellow-olive (213,197,74) and (148,164,32); the three lakes in (98,246,213) with a white rim. Decode it with the NCLR/NCGR/NSCR formats (the tool does).

It is **stylised**, not to scale. Lined up with the 30 by 25 squares by finding the scale and offset that make its land cover the squares that are certainly land (named, or forest or rock filler) and its sea cover the squares that are certainly sea (empty or deep water, joined to the edge of the grid, two squares from any land): Platinum fits at scale 7.0 by 7.75 pixels a square, offset (20, -14), explaining about 85%. So a square can be one square out; use it for the big picture (the land is one mass; the highland runs down the middle; the east is a loop round a bay), never for a single square without a second reason.

For a game other than Platinum the file name and the members differ (`tools/town_map.py --members` lists them; the tile maps are NSCR, the tiles NCGR, the palettes NCLR). HeartGold and SoulSilver have the Johto and Kanto maps; Black and White's is in a different format. Whatever the game, the Town Map (or its Pokégear map, or the map in its own menus) is the first thing to look for.

## 3. What the square touches and which places are named near it

Named areas around a gap give the geography: Route 216 leaves Mt. Coronet by the north, so rock reaches it; Route 217 runs along a coast; Stark Mountain stands in the north-east lobe, so the rock round it is dark. Print the names per square (the matrix header names, `tools/terrain_analysis.py` and the pack's `areas`). A square's neighbours decide its skin (the nearest named area's textures) and often its ground.

Do not forget the squares *inside* the land. A hole in the middle of a landmass with named routes all round it is land, whatever the game drew in it.

## 4. The owner

The owner knows the game. Their decisions beat every table above and are recorded in `.claude/skills/add-game/reference/11-ui-conventions.md`: Platinum's are that the water between Solaceon Ruins and the Ruin Maniac Cave is mountain, that north of Route 216 is snow and not water, that Mt. Coronet connects to Route 216, that the rock round Stark Mountain is the dark rock of that mountain, and that trees match their place. When evidence conflicts (the game's own filler there is water, the owner says snow) the region's `why` says so in as many words, so it is easy to change one letter later.

## Pitfalls

- The matrix is 30 by 30 but the pack starts where land starts (Platinum: 5 rows down). Subtract `left` and `top` before comparing with the pack's squares.
- Mt. Coronet's middle is built from a flood fill of the empty block *and every nameless square within its span* (`rock` in the builder): do not list those squares in a region.
- Squares the builder places things on (the Great Marsh) must be sea in the plan, so nothing is drawn under them and the search finds room.
