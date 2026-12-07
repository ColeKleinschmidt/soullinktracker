---
name: map-terrain
description: Decide what every square of a Pokémon DS game's overworld map really is (sea, mountain rock, forest of which kind, snow, lake) and draw it from the game's own filler squares so rock, trees and snow have the right textures, line up on the game's own grid and blend with the map beside them. Use when the map shows water or nothing where land goes on, when a rock or tree looks wrong for its place (wrong colour, wrong kind, off-centre trees, seams), when a new game or hack's map pack is built (phase 6 of add-game), or when asked why a square is what it is.
---

# What is every square of the map, and how is it drawn

The game's overworld is a grid of squares (Platinum: 30 by 25, 32 tiles each). Some squares have a map of their own (a town, a route, a cave mouth). The rest are **filler**: squares the game fills with plain trees, rock or water so the world has no holes, and **gaps** the game leaves with nothing at all. Drawn naively the gaps and the water filler all become open sea, which is wrong wherever the land really goes on (the water between Solaceon Ruins and the Ruin Maniac Cave is mountain), and the game's own forest and rock filler look wrong beside the area they stand in (bright default trees, pink rock beside dark Stark Mountain).

This skill is the method that fixed that for Platinum, written so the next game follows it. The rule behind all of it: **decide square by square, from evidence, and write the reason down.** Nothing is a silent guess, and nothing is drawn by copying and shifting pictures: it is drawn from the game's own models, so it lines up by construction.

## The loop

1. **Collect the evidence** (`reference/01-evidence.md`). `tools/terrain_analysis.py <ROM>` prints, side by side, what the game has in each square (named map, or which kind of filler land file, or nothing) and what its own Town Map shows (land, highland, lakes) once the Town Map is lined up with the grid (`--fit`). `tools/town_map.py` draws the Town Map itself. Look at the game's own area names per square (the matrix header) and at the picture of the map built so far.
2. **Decide every square** (`reference/03-regions-format.md`). Write regions into `tools/data/layout_<game>.json` under `terrain.regions`: a name, a ground (`sea`, `forest`, `rock`, `snow`, `snowforest`, `own`), a skin (the named area whose textures to use, or the nearest by default), the squares, and a `why` that names the evidence and any decision of the owner. The builder stops if a square is missing or listed twice, so nothing is forgotten.
3. **Build** (`tools/build_map_pack.py ROM --publish`, into the mock database). The builder draws each planned square from the game's own filler land file with the textures of the area it belongs to, through the same renderer as the rest of the map (`reference/02-drawing.md`), and writes `docs/terrain-report.md`: every square, what the game has there, what it is now and why.
4. **Look** (`reference/04-checks.md`): the whole overview with square numbers over it, then full-size crops of every kind of boundary (forest against a route's trees, rock against rock of another colour, snow, coast). Fix by changing a region, never by painting over the build.
5. **Record** the owner's decisions in `.claude/skills/add-game/reference/11-ui-conventions.md`, the game's notes (`docs/games/<id>.md`) and `TODO.md`, and give the owner the live command (`tools/publish_map.py --with-edits`, after `--import-edits-from soullink` so their editor edits come along). Back the live map up first (`tools/map_pack_backup.py export <version>`).

## Rules of thumb that held for Platinum

- **The game's filler type is evidence, not an order.** Its forest filler (land file 173) and rock filler (175) say what the designers meant; its water filler comes in several kinds (174 deep sea, 176 inland, 177 snow country, 179 north-east) that tell you which sea or lake a square was drawn as, but designers also filled holes inside the land with water where nobody can see. Where the game's water filler conflicts with the Town Map and with the places around it, the Town Map and the owner win, and the region's `why` says so.
- **Mountains connect.** A route that leaves a mountain by its north side (Route 216 from Mt. Coronet) needs mountain between them: no water gap, no forest.
- **A mountain's rock takes the colour of its area.** The same rock filler drawn with Stark Mountain's textures is dark volcanic rock; with Route 217's it is a snowfield; with Eterna's it is Coronet's pink. So a region's `skin` is the named area it belongs to.
- **Trees take the colour of their area, and sit on the game's grid.** Forest filler drawn with the neighbouring route's textures is the route's own trees; drawn through the world renderer its trees stand on the same 16-pixel lattice, so no tree is off-centre and no seam shows. Snow has no filler of its own: copy the game's snow trees onto the lattice they stand on (`snowTrees`).
- **Coasts are straight at square edges.** The game's own are too. Do not invent shorelines; if one looks wrong, the region boundary is wrong.
- **Squares that are named stay the game's.** Only filler and gaps are decided. A named square that looks wrong is a builder bug, not a region.
- **Every square of the grid has a picture** (the sea too), so the map editor can paint any of them.

## Other map defects found along the way (check for them on a new game)

- **Two markers for one shop.** A building with two outdoor doors, or two copies of the same interior (Platinum's Pokémon League has two buildings whose side rooms are identical, only the lobby has the clerk), gives one shop marker each. The shop table (`SHOP_MAPS`) must name the one interior that has the clerk (a person with the shop script, 10201 in Platinum).
- **Areas with several entrances** (Mt. Coronet, Eterna Forest): the pack stores one marker per area (`area.at`). See `TODO.md` for the design to carry several (a list of entrances, one primary).
- **Matrix coordinates are not pack coordinates.** The pack's squares count from the top-left of the part of the matrix that has land (Platinum: 5 rows down), and a player's location uses the matrix's tiles (`pack.origin`). When reading the matrix directly, subtract `left` and `top` before comparing with the pack.

Files: `tools/terrain_analysis.py`, `tools/town_map.py`, `tools/build_map_pack.py` (`terrain_regions`, `snow_trees`, `write_terrain_report`, `render_world(plan=...)`), `tools/data/layout_<game>.json`, `docs/terrain-report.md`, `docs/MAP_EDITOR.md`.
