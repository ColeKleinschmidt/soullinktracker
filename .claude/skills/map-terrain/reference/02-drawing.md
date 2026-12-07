# How the ground is drawn, and why it lines up

## What was wrong before

The first fill copied a picture of trees from a square that looked right and slid it by a few pixels until its edges matched the neighbours (`nudged`). That gave trees that were off-centre against the squares beside them, seams where two copies met, the wrong colour of tree for the place (one dark green everywhere, even beside snow), and the pink Coronet rock round Stark Mountain, whose own rock is dark. Copying and shifting can never be exactly right, because the pictures it copies from were drawn from different places.

## What is done now (`tools/build_map_pack.py`)

**Draw filler from the game's own filler squares, with the textures of the area it belongs to, through the same renderer as the rest of the map.**

1. A region says what ground a square has (`forest`, `rock`, `snow`, `own`) and which area it belongs to (its `skin`; the nearest named area when none is given). The builder reads that area's header: **building texture set** and **map texture set** (`area_data.narc`).
2. `render_world(..., plan=...)` draws each planned square from the filler land file the layout names (`terrain.fillers`: Platinum 173 forest, 175 rock) with *those* texture sets, at the square's place, in the same pass and the same painter's order as every named square. A square of sea is simply not drawn (the canvas starts as the game's water pattern).
3. The land meshes are the game's, so trees stand on the game's tile grid (every 16 pixels at 8 pixels a tile) and every square's trees line up with its neighbours' by construction: a square of filler beside a route's forest is the same lattice at the same phase. The overlap where a tall tree of one square reaches into the next is the renderer's own.
4. **The texture set decides the look.** Rock filler with Stark Mountain's textures is the dark volcanic rock (with Route 217's it is a white snowfield, with Eterna's it is Coronet's pink). Forest filler with a route's textures is that route's trees, not the brighter default trees.
5. **Snow trees have no filler.** `snow_trees` cuts one 16-pixel cell of the game's own dense snowy pines from `terrain.snowTrees` (a square and a box in it) where they repeat most evenly, and repeats it on the lattice they stand on, anchored to the world, so a square of it carries on the game's snow trees exactly.
6. **`own`** re-draws the filler square the game itself has at that spot with the area's textures (Platinum: the snowy cliff squares of land file 178 beside Route 216, which an earlier build wrongly turned into green forest).

The old copy-and-shift forest code stays, used only by a game whose layout has no `terrain.regions` yet.

## Seams and blending

- Seams between two squares of one ground cannot appear: same mesh, same textures, same lattice.
- Between a filler square and a named route the colours match because the filler takes the route's textures (skin = the route).
- Between two grounds (forest against rock, snow against rock) the edge is straight at a square border, as the game's own are. Make the edge look natural by choosing the region boundary where the game puts one (a cliff, a path), not by smearing.
- Do not blur, dither or recolour: the pictures are the game's, and the editor and the overview take them as they are.

## Why not draw gaps with the game's own "nothing"

A gap has no land file. Drawing it with the forest or rock filler borrows a file the game never put there, which is the point: the file is a plain repeating mesh that is right anywhere. What the game *did* put there (water filler, nothing) is not evidence of sea, so it does not decide.
