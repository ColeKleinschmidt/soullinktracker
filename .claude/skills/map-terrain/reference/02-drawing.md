# How the ground is drawn, and why it lines up

## What was wrong before

The first fill copied a picture of trees from a square that looked right and slid it by a few pixels until its edges matched the neighbours. That gave trees that were off-centre against the squares beside them, seams where two copies met, one dark green everywhere, and the pink Coronet rock round Stark Mountain. The second fill drew the game's forest filler with the neighbouring area's textures, which was right for rock and wrong for trees: the filler asks for the **first kind of tree**, and the routes east of Mt. Coronet use another (see "Trees" below). Copying and shifting can never be exactly right; neither can a texture that is not the neighbour's.

## What is done now (`tools/build_map_pack.py`)

**Draw filler from the game's own filler squares, through the same renderer as the rest of the map, with the textures and the kind of tree of the squares beside it.**

1. A region says what ground a square has (`forest`, `rock`, `snow`, `own`, `island`). The builder reads the named squares round it.
2. `render_world(..., plan=...)` draws each planned square from a filler land file at the square's place, in the same pass and with the same z-buffer as every named square: the file the game itself has on the square when it is a forest filler (`terrain.fillers.forests`: Platinum 173, 176, 177, 179, three kinds of tree), and otherwise the one the layout names for the kind of ground (`terrain.fillers`: 173 forest, 175 rock, 178 snow). A square of sea is simply not drawn (the canvas starts as the game's water pattern).
3. The land meshes are the game's, so everything stands on the game's grid and a square of filler beside a route is the same lattice at the same phase. There is no copying and no shifting.

### Trees: the kind and the textures both come from the neighbours

- A land mesh draws a row of trees with a few big quads whose texture repeats every 32 units (two tiles). The textures are named by kind: `conttree_b` and `conttree_t` (a bottom and a top half), `conttree2_b` and `conttree2_t`, `conttree3_2` (one piece), and a single tree is `tree01`, `tree2_01`, `tree3_02`. The filler (173) asks for the first kind. Platinum's routes west of Mt. Coronet use it too; the routes east of it use `conttree2`; the Battle Frontier, Survival Area and Route 228 to 230 use `conttree3`, a leafy tree with no top half.
- The same name is a **different picture in different texture sets**: `conttree2_b` is a green pine in the general set (6 to 13, 15, 16, 18), a snowy pine in the snow set (14), another green in 17 and 19, another in 53. So the kind says which sprite, and the **set** says which colours.
- A forest square the game itself fills with a forest file (176, 177, 179, 173) is drawn from **that file**, whose trees are the right kind by construction. Only a square the game leaves empty is drawn with the plain filler (173) and asked for another kind: the builder counts the quads of each kind in the named squares round the region (the nearest ring that has any: 3, 6, 12 then 30 squares) and takes the most common (`trees`, or the region says). Either way each square takes the textures of the **nearest named square that draws that kind** (its map set), so the trees beside it are drawn from the very same textures. `terrain.treeVariants` says how to ask the filler for another kind: which texture and palette to draw in place of each of its own, or `null` to leave a part out (the Battle Frontier's tree has no top half, so `conttree_t` is left out; checked against the Fight Area's own trees at 8x).
- Snow forest is not special: the filler with Route 217's snow set and `conttree2` *is* the game's snowy pine, identical to Route 217's own and aligned by construction. (An earlier build pasted a cell of pines; that is gone.)
- What the report says: `docs/terrain-report.md` names each forest region's kind of tree.

### Rows that are off the lattice (found, not moved)

Nearly every row of trees in the game starts where its texture starts a pattern: `(x - u)` is a multiple of 32 horizontally and the row's depth is a fixed phase vertically, so the filler and the routes agree and no filler seam is a tile out (checked: the filler's trees and the named squares' stand on the same lattice, and the earlier "offset" east of Mt. Coronet was the wrong kind of tree, whose outline falls on other rows). A few of the game's own rows (Platinum: 19 squares, among them Routes 202 to 204, 212, 215, 218, the two moon islands and the Pokémon League) start on an odd tile, half a tree off their neighbours. `rows_off_lattice` reports them in the build's output. **They are not moved:** the game places single trees and shadows to match its own rows, so shifting only the rows left gaps in the edge trees and dark shadow patches where trees had stood (tried and removed). To align one, repaint that square in the map editor, or move the row together with the single trees and shadows round it.

### Cave mouths

A cave mouth is a few faces textured `dhole`. In some squares the faces that make its dark inside carry a vertex colour of 0, which draws a solid black shape with a hard edge round the mouth; in others (the way into Mt. Coronet from Eterna) they are lit and the mouth is a small dark opening in the cliff. `light_cave_mouths` raises those vertex colours to full, so every mouth looks like the good one. Only `dhole` had black-shaded faces in the land meshes (seven squares); building models with them (escalators, lifts) are meant to be dark.

### Heights: where a disc or a badge sits

The picture is tilted (`TILT`): ground at a height `h` is drawn `h * TILT / 16` tiles higher on the page than its flat tile. A cave mouth up a cliff is drawn three tiles above its door; the Thunderbolt TM on its stairs two. Positions the page draws over the picture (items, shop badges, cave doors, the markers of places entered by a door) are lifted by `rise_at` (`ground_heights` reads the highest ground surface at each tile's middle from the mesh). Item rows get the lift as an eighth number (`rise`), because their notes are keyed by their own tile; shop ids and everything else stay keyed by the flat door. Not lifted: area markers on their own ground (placed by eye in the editor) and the partner's position (a flat tile from the game).

### Snow ground

The rock filler (175) with a snow skin is lavender (f6f6ff, e6e6ff); the game's own snow ground is cyan-white (f6ffff, eef6ff). The flat snowy ground is a land file of its own (Platinum 178, `ngrass` in the snow set), so `snow` regions use it.

### Islands the game draws a corner of

Iron Island is one square, with its mountain running off the top and the right of the square into nothing. An `island` region draws the squares round it as rock and `carve_island` cuts them to the region's `coast` (a ring of points in tiles, given a wobble the same way each time), draws the cliff the game draws where rock meets sea (colours sampled from the island's own cliffs, one profile for a coast facing south, where the face is seen, one for east and west, one for north, with variants so a long coast is not one stamp), puts the foam in the water beside it, and scatters boulders cut from the game's own plateau. The outline is a judgement, so the region's `why` says so.

## Seams and blending

- Seams between two squares of one ground cannot appear: same mesh, same textures, same lattice.
- Between a filler square and a named route the colours match because the filler takes the route's own textures and kind of tree.
- Between two grounds (forest against rock, snow against rock) the edge is straight at a square border, as the game's own are. Choose the region boundary where the game puts one (a cliff, a path).
- Do not blur, dither or recolour: the pictures are the game's, and the editor and the overview take them as they are.

## Why gaps are drawn with a filler

A gap has no land file. Drawing it with the forest or rock filler borrows a file the game never put there, which is the point: the file is a plain repeating mesh that is right anywhere. What the game *did* put there (water filler, nothing) is not evidence of sea, so it does not decide.
