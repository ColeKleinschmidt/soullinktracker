# What every square of the map is

Written by `tools/build_map_pack.py` from `terrain` in `tools/data/layout_<game>.json` (and what it reads from the game). Squares that have a map of their own are drawn as the game draws them. Every other square is given a ground by a region of the layout file, with the reason for it; change a region there (or paint the square in the map editor) and rebuild.

## Regions

| Region | Ground | Squares | Why |
|---|---|---|---|
| Forest along the south coast, beneath Pastoria City | forest (Pastoria City, Route 212; trees conttree2) | 14 | The same forest, where it runs under the trees beneath Pastoria City and Route 212 (the second kind of tree, as there). |
| Forest along the south coast, east of Route 221 and Pal Park | forest (Route 221; trees conttree) | 4 | The owner's decision: the land east of Route 221 and Pal Park carries on as forest, all the way to the trees beneath Pastoria City, not sea. The game leaves these squares empty; the trees are those of the forest beside them (the first kind, as at Route 221). |
| Forest east of Mt. Coronet and the inner east | forest (Hearthome City, Pastoria City, Route 209, Route 210, Route 212, Route 213, Route 214, Route 215, Valor Lakefront, Veilstone City; trees conttree2) | 32 | The Town Map shows land all through the loop of Routes 210, 215, 214, 213 and 209; the game fills the gaps with lake-type water. Drawn as forest with the trees of the roads beside it. |
| Forest east of Veilstone and Spring Path | forest (Pokémon League, Route 222, Spring Path, Valor Lakefront, Veilstone City; trees conttree2) | 11 | The Town Map has land at columns 23 and 24, rows 12 to 15, east of Veilstone, and along the coast road (Route 222, row 18); forest with the neighbouring roads' trees. |
| Forest inside and east of the north-east loop | forest (Fight Area, Route 225, Route 226, Route 227, Route 228, Route 229, Route 230; trees conttree3) | 12 | The ground inside the loop of Routes 225, 226, 228 and 230 (the Town Map shows land at (20..21,6..7)) and the strip of land east of Route 228 are forest, with the trees of Routes 226 and 228. The game's own filler there is water. |
| Forest of the south-west coast | forest (Canalave City, Jubilife City, Route 218, Route 219, Route 221, Sandgem Town, Twinleaf Town, Verity Lakefront; trees conttree) | 31 | The game's own forest filler (173) round Canalave, Jubilife, Twinleaf, Sandgem and the lakes, kept as forest, with the neighbouring route's trees; (3,17) is water in the game but the Town Map has it as land between Canalave and Jubilife. |
| Forest the game draws that an earlier fill left as water or rock | forest (Fight Area, Pastoria City, Route 208, Route 210, Route 212, Route 229; trees conttree2, conttree3) | 12 | The game's own filler on each of these squares is a forest file (176 or 179: the trees of the east, or the Battle Frontier's), not water as an earlier build read it, so they are forest: (26, 7) and (26, 8) east of the Battle Frontier's lobe, (19, 9) and (18, 10) on either side of the sea inlet north of Mt. Coronet's east flank, (24, 10) and (26, 10) at the inlet's east end, (19, 22) at the south coast, and (13, 18) to (13, 22) on the east edge of Mt. Coronet's southern foot (which the Town Map's stylised highland had made rock). Drawn from the game's own files, so their trees are the kind beside them. |
| Forest west of Mt. Coronet | forest (Eterna Forest, Floaroma Town, Fuego Ironworks, Jubilife City, Route 202, Route 203, Route 204, Route 205, Sandgem Town; trees conttree) | 22 | The game's own forest filler (173) beside Eterna Forest, Route 205 and Floaroma, drawn with the neighbouring route's textures (the earlier build used the game's brighter default trees). |
| Snow forest on the north peninsula's east slope | forest (Route 210, Route 216, Route 217, Snowpoint City; trees conttree2) | 18 | The Town Map's coast runs down from Snowpoint to the south-east (land to column 12 at row 4, 13 at row 5, 14 at rows 6 and 7, 15 at row 8). Same snowy forest as the west side, since the whole peninsula is Route 216-217 country. The squares east of Route 217 (10, 3 to 6) and east of Snowpoint (12, 1 and 2) are forest in the game itself (filler 177, the snowy pine), which the owner remembered ("route 217 should have trees to the right of it"); an earlier build read 177 as water and drew a snowfield and a harbour there. (11, 4) and (11, 5) are empty in the game and continue the same forest. Drawn from the game's own files with Route 217's textures, so they are the game's own pines and line up with Route 217's. |
| Snow forest west of Route 217 and round Snowpoint | forest (Acuity Lakefront, Route 216, Route 217, Snowpoint City; trees conttree2) | 22 | The snow routes (Route 217, Acuity Lakefront, Snowpoint) are cut off at their west and north edges with the dense snowy pines still running on, so the forest continues past the picture. The game's own filler beside them is water (a separate water type, 177, drawn only here), but the Town Map shows the north peninsula about six squares wide (columns 7 to 12) with Snowpoint at its tip, and the owner asked for snow, not sea, here. Snowy trees are copied from the game's own on the lattice they stand on. Drawn with the forest filler, the snowy pines (conttree2 in Route 217's textures) of the routes beside it, so it is the game's own mesh and lines up with them. |
| Route 216's snowy cliffs and slope | own (Route 216) | 6 | The game's own snow-and-cliff squares (filler 178) hanging off Route 216's south and east edge. They are drawn as the game has them, with Route 216's textures (an earlier build turned them into green forest). |
| Iron Island's mountain | rock (Iron Island) | 3 | The game draws Iron Island as one square (3, 10): its dock, its stairs and the first terraces of the mountain, with the rock running off the top edge and the right edge of the square into nothing, because the rest of the island is inside (its caves are sub-maps). The owner's decision: finish it as a plain block, the same rock and the same square edges as every other block of the map, not a rounded island. The three squares north and east of it are the game's rock filler (175) in Iron Island's textures, so the square becomes a block of four. The block is not part of the area: choosing Iron Island outlines its own square only (the owner: the marker took up four squares instead of one). |
| Mt. Coronet's north face, under Route 216's cliffs | rock (Eterna City) | 4 | Route 216 leaves Mt. Coronet by its north side, so the mountain has to reach it: the rock the game draws round Coronet (filler 175) climbs up to the snowy cliffs of Route 216 (row 8), where the snow line starts. The game itself left row 9 empty (nothing at all), and the Town Map has highland here. Drawn with Eterna City's textures so it is Coronet's pink rock, not the white the nearest snow route would give it. |
| Mt. Coronet's north-east shoulder | rock (Celestic Town, Eterna City, Route 210, Route 211) | 14 | The rock round Mt. Coronet's north side continues east along the Town Map's highland to the coast at column 17, with Celestic Town and Route 210 below it. The game left row 9 empty and filled row 10 with its rock filler. |
| Mt. Coronet's southern foot | rock (Oreburgh City, Route 207, Route 208, Route 212) | 15 | The Town Map's highland runs down the middle to the south coast. The game filled these squares with water or left them empty because they were never seen from a route, but a mountain does not end in a lake: they are the foothills (the game's own rock filler at (10..11,18), (8..10,19..20) is already rock here). |
| Mt. Coronet's west and east flanks | rock (Celestic Town, Eterna City, Oreburgh City, Route 205, Route 206, Route 207, Route 208, Route 210, Route 211, Valley Windworks) | 21 | The game's own rock filler (175) beside the mountain's middle, kept as the game has it, and the east side's squares the game left as lake-type water that the Town Map shows as the mountain's highland (columns 13 to 16 at the foot of Coronet). |
| Rock between Solaceon Ruins and the Ruin Maniac Cave | rock (Route 214, Route 215, Solaceon Town, Veilstone City) | 8 | The owner's decision: the water between the two is mountain. Route 214 and Spring Path are rocky ledges and the Town Map marks highland here (about 65% of the squares at columns 20 and 21). The game's own rock filler already sits at (19,15) and (21,16). |
| Stark Mountain's dark rock | rock (Stark Mountain) | 18 | The mountain's flanks are the volcanic dark rock the Stark Mountain area is drawn with; the game's rock filler (175) there is the same land file drawn with the area's textures, which turns it dark. (The earlier build drew these squares in Mt. Coronet's pink rock.) The Town Map has land at columns 20 to 22, rows 1 to 4. |
| The rock outcrop in the north-east bay | rock (Route 226) | 2 | The game's own rock filler (175) at (23,6) and (23,7): the rock where the Rock Peak Ruins stand, in the middle of the bay. |
| Bay inside the north-east lobe | sea (-) | 5 | The Town Map has a bay between the lobe's two arms (Route 226 to the north, Route 230 to the south) with Rock Peak's rocks standing in it; the game's own filler there is water. |
| Eastern sea | sea (-) | 48 | East of the north-east lobe and of Route 224, the Pokémon League island and Routes 222 and 223, and east of Sunyshore: open sea (the game's own filler is deep sea, and the Town Map's coast is within a square of it). |
| Northern sea | sea (-) | 80 | North and north-east of the snow country and the north-east lobe: nothing on the Town Map, deep sea in the game's own filler. |
| Sea between Mt. Coronet and Veilstone | sea (-) | 12 | The Town Map's sea inlet between the mountain's north-east foot and the north-east lobe: the water Route 210's north coast and Route 215 look out over (the game's own filler there is lake-type water). |
| Snowpoint's harbour | sea (-) | 2 | The ship moored at the foot of Snowpoint is drawn in water, and the city is on the bay's north shore; the Town Map's lake at the top of the peninsula is the same water. East of the city the coast falls away to the sea (the game's own filler there is water). (The two squares east of Snowpoint are forest in the game and are in the east slope's forest.) |
| Southern sea | sea (-) | 37 | The coast south of Sandgem, Route 221 and the south of the main land. The Town Map's coast runs through row 23, so it is sea from row 23 down. |
| Western ocean | sea (-) | 107 | West of the Town Map's coast (it runs down column 4 to 5), where the game's own filler is deep sea (174), with Fullmoon, Newmoon and Iron islands set in it. The squares the game leaves empty are the same water. The strip of trees above Route 218 at (2, 17) and (3, 17) is water too (the owner: an unfinished tree line that almost certainly should just be water). |

## Every square

Row, then column: x runs 0 to 29, y runs 0 to 24.

| Square | The game has | Drawn as | Region |
|---|---|---|---|
| 0, 0 | nothing | sea | Western ocean |
| 1, 0 | nothing | sea | Western ocean |
| 2, 0 | nothing | sea | Western ocean |
| 3, 0 | nothing | sea | Western ocean |
| 4, 0 | nothing | sea | Western ocean |
| 5, 0 | nothing | sea | Western ocean |
| 6, 0 | nothing | sea | Western ocean |
| 7, 0 | nothing | sea | Western ocean |
| 8, 0 | forest filler (the same, the snowy pine in the snow set) | forest (Acuity Lakefront, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 9, 0 | forest filler (the same, the snowy pine in the snow set) | forest (Acuity Lakefront, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 10, 0 | forest filler (the same, the snowy pine in the snow set) | forest (Acuity Lakefront, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 11, 0 | forest filler (the same, the snowy pine in the snow set) | forest (Snowpoint City, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 12, 0 | forest filler (the same, the snowy pine in the snow set) | forest (Snowpoint City, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 13, 0 | nothing | sea | Northern sea |
| 14, 0 | nothing | sea | Northern sea |
| 15, 0 | nothing | sea | Northern sea |
| 16, 0 | nothing | sea | Northern sea |
| 17, 0 | nothing | sea | Northern sea |
| 18, 0 | nothing | sea | Northern sea |
| 19, 0 | nothing | sea | Northern sea |
| 20, 0 | nothing | sea | Northern sea |
| 21, 0 | nothing | sea | Northern sea |
| 22, 0 | nothing | sea | Northern sea |
| 23, 0 | nothing | sea | Northern sea |
| 24, 0 | nothing | sea | Northern sea |
| 25, 0 | nothing | sea | Northern sea |
| 26, 0 | nothing | sea | Northern sea |
| 27, 0 | deep-sea water filler | sea | Northern sea |
| 28, 0 | deep-sea water filler | sea | Northern sea |
| 29, 0 | deep-sea water filler | sea | Northern sea |
| 0, 1 | nothing | sea | Western ocean |
| 1, 1 | nothing | sea | Western ocean |
| 2, 1 | nothing | sea | Western ocean |
| 3, 1 | nothing | sea | Western ocean |
| 4, 1 | nothing | sea | Western ocean |
| 5, 1 | nothing | sea | Western ocean |
| 6, 1 | nothing | sea | Western ocean |
| 7, 1 | nothing | forest (Acuity Lakefront, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 8, 1 | forest filler (the same, the snowy pine in the snow set) | forest (Acuity Lakefront, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 9, 1 | Acuity Lakefront | the game's own map | - |
| 10, 1 | Acuity Lakefront | the game's own map | - |
| 11, 1 | Snowpoint City | the game's own map | - |
| 12, 1 | forest filler (the same, the snowy pine in the snow set) | forest (Snowpoint City, conttree2) | Snow forest on the north peninsula's east slope |
| 13, 1 | nothing | sea | Northern sea |
| 14, 1 | nothing | sea | Northern sea |
| 15, 1 | nothing | sea | Northern sea |
| 16, 1 | nothing | sea | Northern sea |
| 17, 1 | nothing | sea | Northern sea |
| 18, 1 | nothing | sea | Northern sea |
| 19, 1 | nothing | sea | Northern sea |
| 20, 1 | nothing | rock (Stark Mountain) | Stark Mountain's dark rock |
| 21, 1 | nothing | rock (Stark Mountain) | Stark Mountain's dark rock |
| 22, 1 | rock filler | rock (Stark Mountain) | Stark Mountain's dark rock |
| 23, 1 | rock filler | rock (Stark Mountain) | Stark Mountain's dark rock |
| 24, 1 | rock filler | rock (Stark Mountain) | Stark Mountain's dark rock |
| 25, 1 | nothing | sea | Northern sea |
| 26, 1 | nothing | sea | Northern sea |
| 27, 1 | deep-sea water filler | sea | Northern sea |
| 28, 1 | Flower Paradise | the game's own map | - |
| 29, 1 | deep-sea water filler | sea | Eastern sea |
| 0, 2 | deep-sea water filler | sea | Western ocean |
| 1, 2 | deep-sea water filler | sea | Western ocean |
| 2, 2 | deep-sea water filler | sea | Western ocean |
| 3, 2 | deep-sea water filler | sea | Western ocean |
| 4, 2 | deep-sea water filler | sea | Western ocean |
| 5, 2 | deep-sea water filler | sea | Western ocean |
| 6, 2 | nothing | sea | Western ocean |
| 7, 2 | nothing | forest (Acuity Lakefront, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 8, 2 | forest filler (the same, the snowy pine in the snow set) | forest (Acuity Lakefront, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 9, 2 | Acuity Lakefront | the game's own map | - |
| 10, 2 | Acuity Lakefront | the game's own map | - |
| 11, 2 | Snowpoint City | the game's own map | - |
| 12, 2 | forest filler (the same, the snowy pine in the snow set) | forest (Snowpoint City, conttree2) | Snow forest on the north peninsula's east slope |
| 13, 2 | nothing | sea | Northern sea |
| 14, 2 | nothing | sea | Northern sea |
| 15, 2 | nothing | sea | Northern sea |
| 16, 2 | nothing | sea | Northern sea |
| 17, 2 | nothing | sea | Northern sea |
| 18, 2 | nothing | sea | Northern sea |
| 19, 2 | nothing | sea | Northern sea |
| 20, 2 | nothing | rock (Stark Mountain) | Stark Mountain's dark rock |
| 21, 2 | nothing | rock (Stark Mountain) | Stark Mountain's dark rock |
| 22, 2 | rock filler | rock (Stark Mountain) | Stark Mountain's dark rock |
| 23, 2 | Stark Mountain | the game's own map | - |
| 24, 2 | rock filler | rock (Stark Mountain) | Stark Mountain's dark rock |
| 25, 2 | nothing | sea | Northern sea |
| 26, 2 | nothing | sea | Northern sea |
| 27, 2 | deep-sea water filler | sea | Northern sea |
| 28, 2 | Seabreak Path | the game's own map | - |
| 29, 2 | deep-sea water filler | sea | Eastern sea |
| 0, 3 | deep-sea water filler | sea | Western ocean |
| 1, 3 | Fullmoon Island | the game's own map | - |
| 2, 3 | deep-sea water filler | sea | Western ocean |
| 3, 3 | deep-sea water filler | sea | Western ocean |
| 4, 3 | Newmoon Island | the game's own map | - |
| 5, 3 | deep-sea water filler | sea | Western ocean |
| 6, 3 | nothing | sea | Western ocean |
| 7, 3 | nothing | forest (Route 217, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 8, 3 | forest filler (the same, the snowy pine in the snow set) | forest (Route 217, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 9, 3 | Route 217 | the game's own map | - |
| 10, 3 | forest filler (the same, the snowy pine in the snow set) | forest (Route 217, conttree2) | Snow forest on the north peninsula's east slope |
| 11, 3 | deep-sea water filler | sea | Snowpoint's harbour |
| 12, 3 | deep-sea water filler | sea | Snowpoint's harbour |
| 13, 3 | nothing | sea | Northern sea |
| 14, 3 | nothing | sea | Northern sea |
| 15, 3 | nothing | sea | Northern sea |
| 16, 3 | nothing | sea | Northern sea |
| 17, 3 | nothing | sea | Northern sea |
| 18, 3 | nothing | sea | Northern sea |
| 19, 3 | nothing | sea | Northern sea |
| 20, 3 | nothing | rock (Stark Mountain) | Stark Mountain's dark rock |
| 21, 3 | nothing | rock (Stark Mountain) | Stark Mountain's dark rock |
| 22, 3 | rock filler | rock (Stark Mountain) | Stark Mountain's dark rock |
| 23, 3 | Route 227 | the game's own map | - |
| 24, 3 | rock filler | rock (Stark Mountain) | Stark Mountain's dark rock |
| 25, 3 | nothing | sea | Northern sea |
| 26, 3 | nothing | sea | Northern sea |
| 27, 3 | deep-sea water filler | sea | Northern sea |
| 28, 3 | Seabreak Path | the game's own map | - |
| 29, 3 | deep-sea water filler | sea | Eastern sea |
| 0, 4 | deep-sea water filler | sea | Western ocean |
| 1, 4 | nothing | sea | Western ocean |
| 2, 4 | deep-sea water filler | sea | Western ocean |
| 3, 4 | deep-sea water filler | sea | Western ocean |
| 4, 4 | nothing | sea | Western ocean |
| 5, 4 | deep-sea water filler | sea | Western ocean |
| 6, 4 | nothing | sea | Western ocean |
| 7, 4 | nothing | forest (Route 217, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 8, 4 | forest filler (the same, the snowy pine in the snow set) | forest (Route 217, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 9, 4 | Route 217 | the game's own map | - |
| 10, 4 | forest filler (the same, the snowy pine in the snow set) | forest (Route 217, conttree2) | Snow forest on the north peninsula's east slope |
| 11, 4 | nothing | forest (Snowpoint City, conttree2) | Snow forest on the north peninsula's east slope |
| 12, 4 | nothing | forest (Snowpoint City, conttree2) | Snow forest on the north peninsula's east slope |
| 13, 4 | nothing | sea | Northern sea |
| 14, 4 | nothing | sea | Northern sea |
| 15, 4 | nothing | sea | Northern sea |
| 16, 4 | nothing | sea | Northern sea |
| 17, 4 | nothing | sea | Northern sea |
| 18, 4 | forest filler (the Battle Frontier's leafy tree) | sea | Northern sea |
| 19, 4 | rock filler | rock (Stark Mountain) | Stark Mountain's dark rock |
| 20, 4 | rock filler | rock (Stark Mountain) | Stark Mountain's dark rock |
| 21, 4 | rock filler | rock (Stark Mountain) | Stark Mountain's dark rock |
| 22, 4 | forest filler (the Battle Frontier's leafy tree) | rock (Stark Mountain) | Stark Mountain's dark rock |
| 23, 4 | Route 227 | the game's own map | - |
| 24, 4 | forest filler (the Battle Frontier's leafy tree) | rock (Stark Mountain) | Stark Mountain's dark rock |
| 25, 4 | forest filler (the Battle Frontier's leafy tree) | forest (Route 227, conttree3) | Forest inside and east of the north-east loop |
| 26, 4 | nothing | sea | Northern sea |
| 27, 4 | deep-sea water filler | sea | Northern sea |
| 28, 4 | Seabreak Path | the game's own map | - |
| 29, 4 | deep-sea water filler | sea | Eastern sea |
| 0, 5 | nothing | sea | Western ocean |
| 1, 5 | nothing | sea | Western ocean |
| 2, 5 | nothing | sea | Western ocean |
| 3, 5 | nothing | sea | Western ocean |
| 4, 5 | nothing | sea | Western ocean |
| 5, 5 | nothing | sea | Western ocean |
| 6, 5 | nothing | sea | Western ocean |
| 7, 5 | nothing | forest (Route 217, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 8, 5 | forest filler (the same, the snowy pine in the snow set) | forest (Route 217, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 9, 5 | Route 217 | the game's own map | - |
| 10, 5 | forest filler (the same, the snowy pine in the snow set) | forest (Route 217, conttree2) | Snow forest on the north peninsula's east slope |
| 11, 5 | nothing | forest (Route 217, conttree2) | Snow forest on the north peninsula's east slope |
| 12, 5 | nothing | forest (Route 217, conttree2) | Snow forest on the north peninsula's east slope |
| 13, 5 | nothing | forest (Snowpoint City, conttree2) | Snow forest on the north peninsula's east slope |
| 14, 5 | nothing | sea | Northern sea |
| 15, 5 | nothing | sea | Northern sea |
| 16, 5 | nothing | sea | Northern sea |
| 17, 5 | nothing | sea | Northern sea |
| 18, 5 | forest filler (the Battle Frontier's leafy tree) | sea | Northern sea |
| 19, 5 | Route 225 | the game's own map | - |
| 20, 5 | Survival Area | the game's own map | - |
| 21, 5 | Route 226 | the game's own map | - |
| 22, 5 | Route 226 | the game's own map | - |
| 23, 5 | Route 226 | the game's own map | - |
| 24, 5 | Route 228 | the game's own map | - |
| 25, 5 | forest filler (the Battle Frontier's leafy tree) | forest (Route 226, conttree3) | Forest inside and east of the north-east loop |
| 26, 5 | nothing | sea | Northern sea |
| 27, 5 | deep-sea water filler | sea | Northern sea |
| 28, 5 | Seabreak Path | the game's own map | - |
| 29, 5 | deep-sea water filler | sea | Eastern sea |
| 0, 6 | nothing | sea | Western ocean |
| 1, 6 | nothing | sea | Western ocean |
| 2, 6 | nothing | sea | Western ocean |
| 3, 6 | nothing | sea | Western ocean |
| 4, 6 | nothing | sea | Western ocean |
| 5, 6 | nothing | sea | Western ocean |
| 6, 6 | nothing | sea | Western ocean |
| 7, 6 | nothing | forest (Route 217, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 8, 6 | forest filler (the same, the snowy pine in the snow set) | forest (Route 217, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 9, 6 | Route 217 | the game's own map | - |
| 10, 6 | forest filler (the same, the snowy pine in the snow set) | forest (Route 217, conttree2) | Snow forest on the north peninsula's east slope |
| 11, 6 | snowy cliff ground | own (Route 216) | Route 216's snowy cliffs and slope |
| 12, 6 | snowy cliff ground | own (Route 216) | Route 216's snowy cliffs and slope |
| 13, 6 | nothing | forest (Route 217, conttree2) | Snow forest on the north peninsula's east slope |
| 14, 6 | nothing | forest (Snowpoint City, conttree2) | Snow forest on the north peninsula's east slope |
| 15, 6 | nothing | sea | Northern sea |
| 16, 6 | nothing | sea | Northern sea |
| 17, 6 | nothing | sea | Northern sea |
| 18, 6 | forest filler (the Battle Frontier's leafy tree) | sea | Northern sea |
| 19, 6 | Route 225 | the game's own map | - |
| 20, 6 | forest filler (the Battle Frontier's leafy tree) | forest (Route 225, conttree3) | Forest inside and east of the north-east loop |
| 21, 6 | forest filler (the Battle Frontier's leafy tree) | forest (Route 226, conttree3) | Forest inside and east of the north-east loop |
| 22, 6 | deep-sea water filler | sea | Bay inside the north-east lobe |
| 23, 6 | rock filler | rock (Route 226) | The rock outcrop in the north-east bay |
| 24, 6 | Route 228 | the game's own map | - |
| 25, 6 | forest filler (the Battle Frontier's leafy tree) | forest (Route 228, conttree3) | Forest inside and east of the north-east loop |
| 26, 6 | nothing | sea | Northern sea |
| 27, 6 | deep-sea water filler | sea | Northern sea |
| 28, 6 | Seabreak Path | the game's own map | - |
| 29, 6 | deep-sea water filler | sea | Eastern sea |
| 0, 7 | nothing | sea | Western ocean |
| 1, 7 | nothing | sea | Western ocean |
| 2, 7 | nothing | sea | Western ocean |
| 3, 7 | nothing | sea | Western ocean |
| 4, 7 | nothing | sea | Western ocean |
| 5, 7 | nothing | sea | Western ocean |
| 6, 7 | nothing | sea | Western ocean |
| 7, 7 | nothing | forest (Route 216, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 8, 7 | forest filler (the same, the snowy pine in the snow set) | forest (Route 216, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 9, 7 | Route 216 | the game's own map | - |
| 10, 7 | Route 216 | the game's own map | - |
| 11, 7 | Route 216 | the game's own map | - |
| 12, 7 | snowy cliff ground | own (Route 216) | Route 216's snowy cliffs and slope |
| 13, 7 | nothing | forest (Route 216, conttree2) | Snow forest on the north peninsula's east slope |
| 14, 7 | nothing | forest (Route 210, conttree2) | Snow forest on the north peninsula's east slope |
| 15, 7 | nothing | sea | Northern sea |
| 16, 7 | nothing | sea | Northern sea |
| 17, 7 | nothing | sea | Northern sea |
| 18, 7 | forest filler (the Battle Frontier's leafy tree) | sea | Northern sea |
| 19, 7 | Route 225 | the game's own map | - |
| 20, 7 | forest filler (the Battle Frontier's leafy tree) | forest (Fight Area, conttree3) | Forest inside and east of the north-east loop |
| 21, 7 | forest filler (the Battle Frontier's leafy tree) | forest (Route 230, conttree3) | Forest inside and east of the north-east loop |
| 22, 7 | deep-sea water filler | sea | Bay inside the north-east lobe |
| 23, 7 | rock filler | rock (Route 226) | The rock outcrop in the north-east bay |
| 24, 7 | Route 228 | the game's own map | - |
| 25, 7 | forest filler (the Battle Frontier's leafy tree) | forest (Route 228, conttree3) | Forest inside and east of the north-east loop |
| 26, 7 | forest filler (the Battle Frontier's leafy tree) | forest (Route 229, conttree3) | Forest the game draws that an earlier fill left as water or rock |
| 27, 7 | deep-sea water filler | sea | Northern sea |
| 28, 7 | Seabreak Path | the game's own map | - |
| 29, 7 | deep-sea water filler | sea | Eastern sea |
| 0, 8 | nothing | sea | Western ocean |
| 1, 8 | nothing | sea | Western ocean |
| 2, 8 | nothing | sea | Western ocean |
| 3, 8 | nothing | sea | Western ocean |
| 4, 8 | nothing | sea | Western ocean |
| 5, 8 | nothing | sea | Western ocean |
| 6, 8 | nothing | sea | Western ocean |
| 7, 8 | nothing | forest (Route 216, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 8, 8 | forest filler (the same, the snowy pine in the snow set) | forest (Route 216, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 9, 8 | forest filler (the same, the snowy pine in the snow set) | forest (Route 216, conttree2) | Snow forest west of Route 217 and round Snowpoint |
| 10, 8 | snowy cliff ground | own (Route 216) | Route 216's snowy cliffs and slope |
| 11, 8 | snowy cliff ground | own (Route 216) | Route 216's snowy cliffs and slope |
| 12, 8 | snowy cliff ground | own (Route 216) | Route 216's snowy cliffs and slope |
| 13, 8 | nothing | forest (Route 216, conttree2) | Snow forest on the north peninsula's east slope |
| 14, 8 | nothing | forest (Route 210, conttree2) | Snow forest on the north peninsula's east slope |
| 15, 8 | nothing | forest (Route 210, conttree2) | Snow forest on the north peninsula's east slope |
| 16, 8 | nothing | sea | Northern sea |
| 17, 8 | nothing | sea | Northern sea |
| 18, 8 | nothing | sea | Northern sea |
| 19, 8 | Fight Area | the game's own map | - |
| 20, 8 | Fight Area | the game's own map | - |
| 21, 8 | Route 230 | the game's own map | - |
| 22, 8 | Route 230 | the game's own map | - |
| 23, 8 | Route 230 | the game's own map | - |
| 24, 8 | Route 229 | the game's own map | - |
| 25, 8 | Route 229 | the game's own map | - |
| 26, 8 | forest filler (the Battle Frontier's leafy tree) | forest (Route 229, conttree3) | Forest the game draws that an earlier fill left as water or rock |
| 27, 8 | deep-sea water filler | sea | Northern sea |
| 28, 8 | Seabreak Path | the game's own map | - |
| 29, 8 | deep-sea water filler | sea | Eastern sea |
| 0, 9 | nothing | sea | Western ocean |
| 1, 9 | nothing | sea | Western ocean |
| 2, 9 | deep-sea water filler | sea | Western ocean |
| 3, 9 | deep-sea water filler | rock (Iron Island) | Iron Island's mountain |
| 4, 9 | deep-sea water filler | rock (Iron Island) | Iron Island's mountain |
| 5, 9 | nothing | sea | Western ocean |
| 6, 9 | nothing | sea | Western ocean |
| 7, 9 | nothing | forest (Eterna Forest, conttree) | Forest west of Mt. Coronet |
| 8, 9 | nothing | forest (Route 205, conttree) | Forest west of Mt. Coronet |
| 9, 9 | nothing | rock (Eterna City) | Mt. Coronet's north face, under Route 216's cliffs |
| 10, 9 | nothing | rock (Eterna City) | Mt. Coronet's north face, under Route 216's cliffs |
| 11, 9 | nothing | rock (Eterna City) | Mt. Coronet's north face, under Route 216's cliffs |
| 12, 9 | nothing | rock (Eterna City) | Mt. Coronet's north face, under Route 216's cliffs |
| 13, 9 | nothing | rock (Route 211) | Mt. Coronet's north-east shoulder |
| 14, 9 | nothing | rock (Celestic Town) | Mt. Coronet's north-east shoulder |
| 15, 9 | nothing | rock (Route 210) | Mt. Coronet's north-east shoulder |
| 16, 9 | nothing | rock (Route 210) | Mt. Coronet's north-east shoulder |
| 17, 9 | nothing | sea | Northern sea |
| 18, 9 | deep-sea water filler | sea | Northern sea |
| 19, 9 | forest filler (the Battle Frontier's leafy tree) | forest (Fight Area, conttree3) | Forest the game draws that an earlier fill left as water or rock |
| 20, 9 | forest filler (the Battle Frontier's leafy tree) | forest (Fight Area, conttree3) | Forest inside and east of the north-east loop |
| 21, 9 | deep-sea water filler | sea | Bay inside the north-east lobe |
| 22, 9 | deep-sea water filler | sea | Bay inside the north-east lobe |
| 23, 9 | deep-sea water filler | sea | Bay inside the north-east lobe |
| 24, 9 | forest filler (the Battle Frontier's leafy tree) | forest (Route 229, conttree3) | Forest inside and east of the north-east loop |
| 25, 9 | Resort Area | the game's own map | - |
| 26, 9 | forest filler (the Battle Frontier's leafy tree) | forest (Route 229, conttree3) | Forest inside and east of the north-east loop |
| 27, 9 | deep-sea water filler | sea | Northern sea |
| 28, 9 | Seabreak Path | the game's own map | - |
| 29, 9 | deep-sea water filler | sea | Eastern sea |
| 0, 10 | nothing | sea | Western ocean |
| 1, 10 | nothing | sea | Western ocean |
| 2, 10 | deep-sea water filler | sea | Western ocean |
| 3, 10 | Iron Island | the game's own map | - |
| 4, 10 | deep-sea water filler | rock (Iron Island) | Iron Island's mountain |
| 5, 10 | forest filler | forest (Eterna Forest, conttree) | Forest west of Mt. Coronet |
| 6, 10 | forest filler | forest (Eterna Forest, conttree) | Forest west of Mt. Coronet |
| 7, 10 | forest filler | forest (Eterna Forest, conttree) | Forest west of Mt. Coronet |
| 8, 10 | forest filler | forest (Route 205, conttree) | Forest west of Mt. Coronet |
| 9, 10 | rock filler | rock (Eterna City) | Mt. Coronet's north-east shoulder |
| 10, 10 | rock filler | rock (Eterna City) | Mt. Coronet's north-east shoulder |
| 11, 10 | rock filler | rock (Route 211) | Mt. Coronet's north-east shoulder |
| 12, 10 | rock filler | rock (Route 211) | Mt. Coronet's north-east shoulder |
| 13, 10 | rock filler | rock (Route 211) | Mt. Coronet's north-east shoulder |
| 14, 10 | rock filler | rock (Celestic Town) | Mt. Coronet's north-east shoulder |
| 15, 10 | rock filler | rock (Route 210) | Mt. Coronet's north-east shoulder |
| 16, 10 | rock filler | rock (Route 210) | Mt. Coronet's north-east shoulder |
| 17, 10 | rock filler | rock (Route 210) | Mt. Coronet's north-east shoulder |
| 18, 10 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 210, conttree2) | Forest the game draws that an earlier fill left as water or rock |
| 19, 10 | nothing | sea | Sea between Mt. Coronet and Veilstone |
| 20, 10 | nothing | sea | Sea between Mt. Coronet and Veilstone |
| 21, 10 | nothing | sea | Sea between Mt. Coronet and Veilstone |
| 22, 10 | nothing | sea | Sea between Mt. Coronet and Veilstone |
| 23, 10 | nothing | sea | Sea between Mt. Coronet and Veilstone |
| 24, 10 | forest filler (the Battle Frontier's leafy tree) | forest (Route 229, conttree3) | Forest the game draws that an earlier fill left as water or rock |
| 25, 10 | forest filler (the Battle Frontier's leafy tree) | forest (Route 229, conttree3) | Forest inside and east of the north-east loop |
| 26, 10 | forest filler (the Battle Frontier's leafy tree) | forest (Route 229, conttree3) | Forest the game draws that an earlier fill left as water or rock |
| 27, 10 | deep-sea water filler | sea | Eastern sea |
| 28, 10 | Route 224 | the game's own map | - |
| 29, 10 | deep-sea water filler | sea | Eastern sea |
| 0, 11 | nothing | sea | Western ocean |
| 1, 11 | nothing | sea | Western ocean |
| 2, 11 | deep-sea water filler | sea | Western ocean |
| 3, 11 | deep-sea water filler | sea | Western ocean |
| 4, 11 | deep-sea water filler | sea | Western ocean |
| 5, 11 | forest filler | forest (Eterna Forest, conttree) | Forest west of Mt. Coronet |
| 6, 11 | Eterna Forest | the game's own map | - |
| 7, 11 | Eterna Forest | the game's own map | - |
| 8, 11 | Route 205 | the game's own map | - |
| 9, 11 | Eterna City | the game's own map | - |
| 10, 11 | Eterna City | the game's own map | - |
| 11, 11 | Route 211 | the game's own map | - |
| 12, 11 | rock filler | rock (Route 211) | Mt. Coronet's north-east shoulder |
| 13, 11 | Route 211 | the game's own map | - |
| 14, 11 | Celestic Town | the game's own map | - |
| 15, 11 | Route 210 | the game's own map | - |
| 16, 11 | Route 210 | the game's own map | - |
| 17, 11 | Route 210 | the game's own map | - |
| 18, 11 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 210, conttree2) | Forest east of Mt. Coronet and the inner east |
| 19, 11 | nothing | sea | Sea between Mt. Coronet and Veilstone |
| 20, 11 | nothing | sea | Sea between Mt. Coronet and Veilstone |
| 21, 11 | nothing | sea | Sea between Mt. Coronet and Veilstone |
| 22, 11 | nothing | sea | Sea between Mt. Coronet and Veilstone |
| 23, 11 | nothing | sea | Sea between Mt. Coronet and Veilstone |
| 24, 11 | nothing | sea | Eastern sea |
| 25, 11 | deep-sea water filler | sea | Eastern sea |
| 26, 11 | deep-sea water filler | sea | Eastern sea |
| 27, 11 | Route 224 | the game's own map | - |
| 28, 11 | Route 224 | the game's own map | - |
| 29, 11 | deep-sea water filler | sea | Eastern sea |
| 0, 12 | nothing | sea | Western ocean |
| 1, 12 | nothing | sea | Western ocean |
| 2, 12 | nothing | sea | Western ocean |
| 3, 12 | nothing | sea | Western ocean |
| 4, 12 | forest filler | forest (Fuego Ironworks, conttree) | Forest west of Mt. Coronet |
| 5, 12 | forest filler | forest (Fuego Ironworks, conttree) | Forest west of Mt. Coronet |
| 6, 12 | Eterna Forest | the game's own map | - |
| 7, 12 | Eterna Forest | the game's own map | - |
| 8, 12 | rock filler | rock (Route 205) | Mt. Coronet's west and east flanks |
| 9, 12 | Eterna City | the game's own map | - |
| 10, 12 | rock filler | rock (Eterna City) | Mt. Coronet's west and east flanks |
| 11, 12 | rock filler | rock (Route 211) | Mt. Coronet's west and east flanks |
| 12, 12 | rock filler | rock (Route 211) | Mt. Coronet's west and east flanks |
| 13, 12 | rock filler | rock (Route 211) | Mt. Coronet's west and east flanks |
| 14, 12 | rock filler | rock (Celestic Town) | Mt. Coronet's west and east flanks |
| 15, 12 | rock filler | rock (Route 210) | Mt. Coronet's west and east flanks |
| 16, 12 | rock filler | rock (Route 210) | Mt. Coronet's west and east flanks |
| 17, 12 | Route 210 | the game's own map | - |
| 18, 12 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 210, conttree2) | Forest east of Mt. Coronet and the inner east |
| 19, 12 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 215, conttree2) | Forest east of Mt. Coronet and the inner east |
| 20, 12 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 215, conttree2) | Forest east of Mt. Coronet and the inner east |
| 21, 12 | deep-sea water filler | forest (Veilstone City, conttree2) | Forest east of Mt. Coronet and the inner east |
| 22, 12 | deep-sea water filler | sea | Sea between Mt. Coronet and Veilstone |
| 23, 12 | deep-sea water filler | sea | Sea between Mt. Coronet and Veilstone |
| 24, 12 | nothing | forest (Pokémon League, conttree2) | Forest east of Veilstone and Spring Path |
| 25, 12 | deep-sea water filler | sea | Eastern sea |
| 26, 12 | Pokémon League | the game's own map | - |
| 27, 12 | Route 224 | the game's own map | - |
| 28, 12 | deep-sea water filler | sea | Eastern sea |
| 29, 12 | deep-sea water filler | sea | Eastern sea |
| 0, 13 | nothing | sea | Western ocean |
| 1, 13 | nothing | sea | Western ocean |
| 2, 13 | nothing | sea | Western ocean |
| 3, 13 | nothing | sea | Western ocean |
| 4, 13 | forest filler | forest (Fuego Ironworks, conttree) | Forest west of Mt. Coronet |
| 5, 13 | Fuego Ironworks | the game's own map | - |
| 6, 13 | Route 205 | the game's own map | - |
| 7, 13 | rock filler | rock (Route 205) | Mt. Coronet's west and east flanks |
| 8, 13 | rock filler | rock (Route 206) | Mt. Coronet's west and east flanks |
| 9, 13 | Route 206 | the game's own map | - |
| 10, 13 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 11, 13 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 12, 13 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 13, 13 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 14, 13 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 15, 13 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 16, 13 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 17, 13 | Route 210 | the game's own map | - |
| 18, 13 | Route 215 | the game's own map | - |
| 19, 13 | Route 215 | the game's own map | - |
| 20, 13 | Route 215 | the game's own map | - |
| 21, 13 | Veilstone City | the game's own map | - |
| 22, 13 | Veilstone City | the game's own map | - |
| 23, 13 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Veilstone City, conttree2) | Forest east of Veilstone and Spring Path |
| 24, 13 | nothing | forest (Veilstone City, conttree2) | Forest east of Veilstone and Spring Path |
| 25, 13 | deep-sea water filler | sea | Eastern sea |
| 26, 13 | Pokémon League | the game's own map | - |
| 27, 13 | deep-sea water filler | sea | Eastern sea |
| 28, 13 | deep-sea water filler | sea | Eastern sea |
| 29, 13 | nothing | sea | Eastern sea |
| 0, 14 | nothing | sea | Western ocean |
| 1, 14 | nothing | sea | Western ocean |
| 2, 14 | nothing | sea | Western ocean |
| 3, 14 | nothing | sea | Western ocean |
| 4, 14 | forest filler | forest (Floaroma Town, conttree) | Forest west of Mt. Coronet |
| 5, 14 | Floaroma Town | the game's own map | - |
| 6, 14 | Route 205 | the game's own map | - |
| 7, 14 | rock filler | rock (Route 205) | Mt. Coronet's west and east flanks |
| 8, 14 | rock filler | rock (Route 206) | Mt. Coronet's west and east flanks |
| 9, 14 | Route 206 | the game's own map | - |
| 10, 14 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 11, 14 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 12, 14 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 13, 14 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 14, 14 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 15, 14 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 16, 14 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 17, 14 | Route 210 | the game's own map | - |
| 18, 14 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 210, conttree2) | Forest east of Mt. Coronet and the inner east |
| 19, 14 | forest filler (the kind of tree the routes east of Mt. Coronet have) | rock (Route 215) | Rock between Solaceon Ruins and the Ruin Maniac Cave |
| 20, 14 | forest filler (the kind of tree the routes east of Mt. Coronet have) | rock (Route 215) | Rock between Solaceon Ruins and the Ruin Maniac Cave |
| 21, 14 | Veilstone City | the game's own map | - |
| 22, 14 | Veilstone City | the game's own map | - |
| 23, 14 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Veilstone City, conttree2) | Forest east of Veilstone and Spring Path |
| 24, 14 | nothing | forest (Veilstone City, conttree2) | Forest east of Veilstone and Spring Path |
| 25, 14 | deep-sea water filler | sea | Eastern sea |
| 26, 14 | Route 223 | the game's own map | - |
| 27, 14 | deep-sea water filler | sea | Eastern sea |
| 28, 14 | nothing | sea | Eastern sea |
| 29, 14 | nothing | sea | Eastern sea |
| 0, 15 | nothing | sea | Western ocean |
| 1, 15 | nothing | sea | Western ocean |
| 2, 15 | nothing | sea | Western ocean |
| 3, 15 | nothing | sea | Western ocean |
| 4, 15 | forest filler | forest (Floaroma Town, conttree) | Forest west of Mt. Coronet |
| 5, 15 | Floaroma Town | the game's own map | - |
| 6, 15 | Route 205 | the game's own map | - |
| 7, 15 | Valley Windworks | the game's own map | - |
| 8, 15 | rock filler | rock (Valley Windworks) | Mt. Coronet's west and east flanks |
| 9, 15 | Route 206 | the game's own map | - |
| 10, 15 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 11, 15 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 12, 15 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 13, 15 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 14, 15 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 15, 15 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 16, 15 | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |
| 17, 15 | Solaceon Town | the game's own map | - |
| 18, 15 | Solaceon Town | the game's own map | - |
| 19, 15 | rock filler | rock (Solaceon Town) | Rock between Solaceon Ruins and the Ruin Maniac Cave |
| 20, 15 | forest filler (the kind of tree the routes east of Mt. Coronet have) | rock (Veilstone City) | Rock between Solaceon Ruins and the Ruin Maniac Cave |
| 21, 15 | forest filler (the kind of tree the routes east of Mt. Coronet have) | rock (Veilstone City) | Rock between Solaceon Ruins and the Ruin Maniac Cave |
| 22, 15 | Route 214 | the game's own map | - |
| 23, 15 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Spring Path, conttree2) | Forest east of Veilstone and Spring Path |
| 24, 15 | deep-sea water filler | forest (Spring Path, conttree2) | Forest east of Veilstone and Spring Path |
| 25, 15 | deep-sea water filler | sea | Eastern sea |
| 26, 15 | Route 223 | the game's own map | - |
| 27, 15 | deep-sea water filler | sea | Eastern sea |
| 28, 15 | nothing | sea | Eastern sea |
| 29, 15 | nothing | sea | Eastern sea |
| 0, 16 | deep-sea water filler | forest (Canalave City, conttree) | Forest of the south-west coast |
| 1, 16 | nothing | sea | Western ocean |
| 2, 16 | deep-sea water filler | sea | Western ocean |
| 3, 16 | nothing | sea | Western ocean |
| 4, 16 | forest filler | forest (Route 204, conttree) | Forest west of Mt. Coronet |
| 5, 16 | Route 204 | the game's own map | - |
| 6, 16 | forest filler | forest (Route 204, conttree) | Forest west of Mt. Coronet |
| 7, 16 | rock filler | rock (Valley Windworks) | Mt. Coronet's west and east flanks |
| 8, 16 | rock filler | rock (Route 206) | Mt. Coronet's west and east flanks |
| 9, 16 | Route 206 | the game's own map | - |
| 10, 16 | rock filler | rock (Route 206) | Mt. Coronet's west and east flanks |
| 11, 16 | rock filler | rock (Route 207) | Mt. Coronet's west and east flanks |
| 12, 16 | rock filler | rock (Route 208) | Mt. Coronet's west and east flanks |
| 13, 16 | rock filler | rock (Route 208) | Mt. Coronet's west and east flanks |
| 14, 16 | Hearthome City | the game's own map | - |
| 15, 16 | Hearthome City | the game's own map | - |
| 16, 16 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Hearthome City, conttree2) | Forest east of Mt. Coronet and the inner east |
| 17, 16 | Route 209 | the game's own map | - |
| 18, 16 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 209, conttree2) | Forest east of Mt. Coronet and the inner east |
| 19, 16 | forest filler (the kind of tree the routes east of Mt. Coronet have) | rock (Solaceon Town) | Rock between Solaceon Ruins and the Ruin Maniac Cave |
| 20, 16 | nothing | rock (Route 214) | Rock between Solaceon Ruins and the Ruin Maniac Cave |
| 21, 16 | rock filler | rock (Route 214) | Rock between Solaceon Ruins and the Ruin Maniac Cave |
| 22, 16 | Route 214 | the game's own map | - |
| 23, 16 | Spring Path | the game's own map | - |
| 24, 16 | Spring Path | the game's own map | - |
| 25, 16 | deep-sea water filler | sea | Eastern sea |
| 26, 16 | Route 223 | the game's own map | - |
| 27, 16 | deep-sea water filler | sea | Eastern sea |
| 28, 16 | nothing | sea | Eastern sea |
| 29, 16 | nothing | sea | Eastern sea |
| 0, 17 | forest filler | forest (Canalave City, conttree) | Forest of the south-west coast |
| 1, 17 | Canalave City | the game's own map | - |
| 2, 17 | forest filler | sea | Western ocean |
| 3, 17 | deep-sea water filler | sea | Western ocean |
| 4, 17 | forest filler | forest (Jubilife City, conttree) | Forest west of Mt. Coronet |
| 5, 17 | Route 204 | the game's own map | - |
| 6, 17 | forest filler | forest (Route 203, conttree) | Forest west of Mt. Coronet |
| 7, 17 | forest filler | forest (Route 203, conttree) | Forest west of Mt. Coronet |
| 8, 17 | rock filler | rock (Oreburgh City) | Mt. Coronet's west and east flanks |
| 9, 17 | Route 207 | the game's own map | - |
| 10, 17 | Route 207 | the game's own map | - |
| 11, 17 | rock filler | rock (Route 207) | Mt. Coronet's west and east flanks |
| 12, 17 | Route 208 | the game's own map | - |
| 13, 17 | Route 208 | the game's own map | - |
| 14, 17 | Hearthome City | the game's own map | - |
| 15, 17 | Hearthome City | the game's own map | - |
| 16, 17 | Route 209 | the game's own map | - |
| 17, 17 | Route 209 | the game's own map | - |
| 18, 17 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 209, conttree2) | Forest east of Mt. Coronet and the inner east |
| 19, 17 | nothing | forest (Route 209, conttree2) | Forest east of Mt. Coronet and the inner east |
| 20, 17 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Valor Lakefront, conttree2) | Forest east of Mt. Coronet and the inner east |
| 21, 17 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 214, conttree2) | Forest east of Mt. Coronet and the inner east |
| 22, 17 | Route 214 | the game's own map | - |
| 23, 17 | Spring Path | the game's own map | - |
| 24, 17 | Spring Path | the game's own map | - |
| 25, 17 | deep-sea water filler | forest (Spring Path, conttree2) | Forest east of Veilstone and Spring Path |
| 26, 17 | Route 223 | the game's own map | - |
| 27, 17 | deep-sea water filler | sea | Eastern sea |
| 28, 17 | deep-sea water filler | sea | Eastern sea |
| 29, 17 | nothing | sea | Eastern sea |
| 0, 18 | forest filler | forest (Canalave City, conttree) | Forest of the south-west coast |
| 1, 18 | Canalave City | the game's own map | - |
| 2, 18 | Route 218 | the game's own map | - |
| 3, 18 | Route 218 | the game's own map | - |
| 4, 18 | Jubilife City | the game's own map | - |
| 5, 18 | Jubilife City | the game's own map | - |
| 6, 18 | Route 203 | the game's own map | - |
| 7, 18 | Route 203 | the game's own map | - |
| 8, 18 | Oreburgh City | the game's own map | - |
| 9, 18 | Oreburgh City | the game's own map | - |
| 10, 18 | rock filler | rock (Route 207) | Mt. Coronet's southern foot |
| 11, 18 | rock filler | rock (Route 207) | Mt. Coronet's southern foot |
| 12, 18 | deep-sea water filler | rock (Route 208) | Mt. Coronet's southern foot |
| 13, 18 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 208, conttree2) | Forest the game draws that an earlier fill left as water or rock |
| 14, 18 | Route 212 | the game's own map | - |
| 15, 18 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest east of Mt. Coronet and the inner east |
| 16, 18 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 209, conttree2) | Forest east of Mt. Coronet and the inner east |
| 17, 18 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 209, conttree2) | Forest east of Mt. Coronet and the inner east |
| 18, 18 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 209, conttree2) | Forest east of Mt. Coronet and the inner east |
| 19, 18 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Valor Lakefront, conttree2) | Forest east of Mt. Coronet and the inner east |
| 20, 18 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Valor Lakefront, conttree2) | Forest east of Mt. Coronet and the inner east |
| 21, 18 | Valor Lakefront | the game's own map | - |
| 22, 18 | Valor Lakefront | the game's own map | - |
| 23, 18 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Valor Lakefront, conttree2) | Forest east of Veilstone and Spring Path |
| 24, 18 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Spring Path, conttree2) | Forest east of Veilstone and Spring Path |
| 25, 18 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 222, conttree2) | Forest east of Veilstone and Spring Path |
| 26, 18 | Sunyshore City | the game's own map | - |
| 27, 18 | Sunyshore City | the game's own map | - |
| 28, 18 | deep-sea water filler | sea | Eastern sea |
| 29, 18 | nothing | sea | Eastern sea |
| 0, 19 | forest filler | forest (Canalave City, conttree) | Forest of the south-west coast |
| 1, 19 | forest filler | forest (Canalave City, conttree) | Forest of the south-west coast |
| 2, 19 | forest filler | forest (Verity Lakefront, conttree) | Forest of the south-west coast |
| 3, 19 | forest filler | forest (Route 218, conttree) | Forest of the south-west coast |
| 4, 19 | Jubilife City | the game's own map | - |
| 5, 19 | Jubilife City | the game's own map | - |
| 6, 19 | forest filler | forest (Route 203, conttree) | Forest west of Mt. Coronet |
| 7, 19 | forest filler | forest (Route 203, conttree) | Forest west of Mt. Coronet |
| 8, 19 | rock filler | rock (Oreburgh City) | Mt. Coronet's southern foot |
| 9, 19 | Oreburgh City | the game's own map | - |
| 10, 19 | rock filler | rock (Oreburgh City) | Mt. Coronet's southern foot |
| 11, 19 | nothing | rock (Oreburgh City) | Mt. Coronet's southern foot |
| 12, 19 | nothing | rock (Route 212) | Mt. Coronet's southern foot |
| 13, 19 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest the game draws that an earlier fill left as water or rock |
| 14, 19 | Route 212 | the game's own map | - |
| 15, 19 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest east of Mt. Coronet and the inner east |
| 16, 19 | nothing | forest (Route 209, conttree2) | Forest east of Mt. Coronet and the inner east |
| 17, 19 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Pastoria City, conttree2) | Forest east of Mt. Coronet and the inner east |
| 18, 19 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Pastoria City, conttree2) | Forest east of Mt. Coronet and the inner east |
| 19, 19 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Pastoria City, conttree2) | Forest east of Mt. Coronet and the inner east |
| 20, 19 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 213, conttree2) | Forest east of Mt. Coronet and the inner east |
| 21, 19 | Valor Lakefront | the game's own map | - |
| 22, 19 | Valor Lakefront | the game's own map | - |
| 23, 19 | Route 222 | the game's own map | - |
| 24, 19 | Route 222 | the game's own map | - |
| 25, 19 | Route 222 | the game's own map | - |
| 26, 19 | Sunyshore City | the game's own map | - |
| 27, 19 | Sunyshore City | the game's own map | - |
| 28, 19 | deep-sea water filler | sea | Eastern sea |
| 29, 19 | nothing | sea | Eastern sea |
| 0, 20 | forest filler | forest (Verity Lakefront, conttree) | Forest of the south-west coast |
| 1, 20 | Verity Lakefront | the game's own map | - |
| 2, 20 | Verity Lakefront | the game's own map | - |
| 3, 20 | forest filler | forest (Verity Lakefront, conttree) | Forest of the south-west coast |
| 4, 20 | forest filler | forest (Jubilife City, conttree) | Forest of the south-west coast |
| 5, 20 | Route 202 | the game's own map | - |
| 6, 20 | forest filler | forest (Route 202, conttree) | Forest west of Mt. Coronet |
| 7, 20 | nothing | forest (Route 203, conttree) | Forest west of Mt. Coronet |
| 8, 20 | rock filler | rock (Oreburgh City) | Mt. Coronet's southern foot |
| 9, 20 | rock filler | rock (Oreburgh City) | Mt. Coronet's southern foot |
| 10, 20 | rock filler | rock (Oreburgh City) | Mt. Coronet's southern foot |
| 11, 20 | nothing | rock (Oreburgh City) | Mt. Coronet's southern foot |
| 12, 20 | nothing | rock (Route 212) | Mt. Coronet's southern foot |
| 13, 20 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest the game draws that an earlier fill left as water or rock |
| 14, 20 | Route 212 | the game's own map | - |
| 15, 20 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest east of Mt. Coronet and the inner east |
| 16, 20 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest east of Mt. Coronet and the inner east |
| 17, 20 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest east of Mt. Coronet and the inner east |
| 18, 20 | Pastoria City | the game's own map | - |
| 19, 20 | Pastoria City | the game's own map | - |
| 20, 20 | Route 213 | the game's own map | - |
| 21, 20 | Route 213 | the game's own map | - |
| 22, 20 | Route 213 | the game's own map | - |
| 23, 20 | deep-sea water filler | sea | Eastern sea |
| 24, 20 | deep-sea water filler | sea | Eastern sea |
| 25, 20 | deep-sea water filler | sea | Eastern sea |
| 26, 20 | deep-sea water filler | sea | Eastern sea |
| 27, 20 | deep-sea water filler | sea | Eastern sea |
| 28, 20 | deep-sea water filler | sea | Eastern sea |
| 29, 20 | nothing | sea | Eastern sea |
| 0, 21 | forest filler | forest (Verity Lakefront, conttree) | Forest of the south-west coast |
| 1, 21 | Verity Lakefront | the game's own map | - |
| 2, 21 | Verity Lakefront | the game's own map | - |
| 3, 21 | Route 201 | the game's own map | - |
| 4, 21 | Route 201 | the game's own map | - |
| 5, 21 | Sandgem Town | the game's own map | - |
| 6, 21 | forest filler | forest (Sandgem Town, conttree) | Forest west of Mt. Coronet |
| 7, 21 | nothing | forest (Sandgem Town, conttree) | Forest of the south-west coast |
| 8, 21 | nothing | forest (Route 221, conttree) | Forest of the south-west coast |
| 9, 21 | nothing | forest (Route 221, conttree) | Forest of the south-west coast |
| 10, 21 | nothing | forest (Route 221, conttree) | Forest of the south-west coast |
| 11, 21 | nothing | rock (Oreburgh City) | Mt. Coronet's southern foot |
| 12, 21 | nothing | rock (Route 212) | Mt. Coronet's southern foot |
| 13, 21 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest the game draws that an earlier fill left as water or rock |
| 14, 21 | Route 212 | the game's own map | - |
| 15, 21 | Route 212 | the game's own map | - |
| 16, 21 | Route 212 | the game's own map | - |
| 17, 21 | Route 212 | the game's own map | - |
| 18, 21 | Pastoria City | the game's own map | - |
| 19, 21 | Pastoria City | the game's own map | - |
| 20, 21 | Route 213 | the game's own map | - |
| 21, 21 | Route 213 | the game's own map | - |
| 22, 21 | Route 213 | the game's own map | - |
| 23, 21 | deep-sea water filler | sea | Southern sea |
| 24, 21 | nothing | sea | Southern sea |
| 25, 21 | nothing | sea | Southern sea |
| 26, 21 | nothing | sea | Southern sea |
| 27, 21 | nothing | sea | Southern sea |
| 28, 21 | nothing | sea | Southern sea |
| 29, 21 | nothing | sea | Southern sea |
| 0, 22 | forest filler | forest (Verity Lakefront, conttree) | Forest of the south-west coast |
| 1, 22 | forest filler | forest (Verity Lakefront, conttree) | Forest of the south-west coast |
| 2, 22 | forest filler | forest (Twinleaf Town, conttree) | Forest of the south-west coast |
| 3, 22 | Twinleaf Town | the game's own map | - |
| 4, 22 | forest filler | forest (Twinleaf Town, conttree) | Forest of the south-west coast |
| 5, 22 | Route 219 | the game's own map | - |
| 6, 22 | forest filler | forest (Route 219, conttree) | Forest of the south-west coast |
| 7, 22 | forest filler | forest (Route 221, conttree) | Forest of the south-west coast |
| 8, 22 | forest filler | forest (Route 221, conttree) | Forest of the south-west coast |
| 9, 22 | forest filler | forest (Route 221, conttree) | Forest of the south-west coast |
| 10, 22 | forest filler | forest (Route 221, conttree) | Forest of the south-west coast |
| 11, 22 | nothing | forest (Route 221, conttree) | Forest of the south-west coast |
| 12, 22 | nothing | rock (Route 212) | Mt. Coronet's southern foot |
| 13, 22 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest the game draws that an earlier fill left as water or rock |
| 14, 22 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest east of Mt. Coronet and the inner east |
| 15, 22 | deep-sea water filler | forest (Route 212, conttree2) | Forest east of Mt. Coronet and the inner east |
| 16, 22 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest east of Mt. Coronet and the inner east |
| 17, 22 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Route 212, conttree2) | Forest east of Mt. Coronet and the inner east |
| 18, 22 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Pastoria City, conttree2) | Forest east of Mt. Coronet and the inner east |
| 19, 22 | forest filler (the kind of tree the routes east of Mt. Coronet have) | forest (Pastoria City, conttree2) | Forest the game draws that an earlier fill left as water or rock |
| 20, 22 | deep-sea water filler | sea | Southern sea |
| 21, 22 | deep-sea water filler | sea | Southern sea |
| 22, 22 | deep-sea water filler | sea | Southern sea |
| 23, 22 | deep-sea water filler | sea | Southern sea |
| 24, 22 | nothing | sea | Southern sea |
| 25, 22 | nothing | sea | Southern sea |
| 26, 22 | nothing | sea | Southern sea |
| 27, 22 | nothing | sea | Southern sea |
| 28, 22 | nothing | sea | Southern sea |
| 29, 22 | nothing | sea | Southern sea |
| 0, 23 | nothing | sea | Western ocean |
| 1, 23 | nothing | sea | Western ocean |
| 2, 23 | forest filler | forest (Twinleaf Town, conttree) | Forest of the south-west coast |
| 3, 23 | forest filler | forest (Twinleaf Town, conttree) | Forest of the south-west coast |
| 4, 23 | deep-sea water filler | sea | Western ocean |
| 5, 23 | Route 220 | the game's own map | - |
| 6, 23 | Route 220 | the game's own map | - |
| 7, 23 | Route 221 | the game's own map | - |
| 8, 23 | Route 221 | the game's own map | - |
| 9, 23 | Route 221 | the game's own map | - |
| 10, 23 | forest filler | forest (Route 221, conttree) | Forest of the south-west coast |
| 11, 23 | nothing | forest (Route 221, conttree) | Forest along the south coast, east of Route 221 and Pal Park |
| 12, 23 | nothing | forest (Route 221, conttree) | Forest along the south coast, east of Route 221 and Pal Park |
| 13, 23 | nothing | forest (Route 212, conttree2) | Forest along the south coast, beneath Pastoria City |
| 14, 23 | nothing | forest (Route 212, conttree2) | Forest along the south coast, beneath Pastoria City |
| 15, 23 | nothing | forest (Route 212, conttree2) | Forest along the south coast, beneath Pastoria City |
| 16, 23 | nothing | forest (Route 212, conttree2) | Forest along the south coast, beneath Pastoria City |
| 17, 23 | nothing | forest (Route 212, conttree2) | Forest along the south coast, beneath Pastoria City |
| 18, 23 | nothing | forest (Pastoria City, conttree2) | Forest along the south coast, beneath Pastoria City |
| 19, 23 | nothing | forest (Pastoria City, conttree2) | Forest along the south coast, beneath Pastoria City |
| 20, 23 | nothing | sea | Southern sea |
| 21, 23 | nothing | sea | Southern sea |
| 22, 23 | nothing | sea | Southern sea |
| 23, 23 | nothing | sea | Southern sea |
| 24, 23 | nothing | sea | Southern sea |
| 25, 23 | nothing | sea | Southern sea |
| 26, 23 | nothing | sea | Southern sea |
| 27, 23 | nothing | sea | Southern sea |
| 28, 23 | nothing | sea | Southern sea |
| 29, 23 | nothing | sea | Southern sea |
| 0, 24 | nothing | sea | Western ocean |
| 1, 24 | nothing | sea | Western ocean |
| 2, 24 | nothing | sea | Western ocean |
| 3, 24 | nothing | sea | Western ocean |
| 4, 24 | deep-sea water filler | sea | Western ocean |
| 5, 24 | deep-sea water filler | sea | Western ocean |
| 6, 24 | deep-sea water filler | sea | Western ocean |
| 7, 24 | deep-sea water filler | sea | Western ocean |
| 8, 24 | forest filler | forest (Route 221, conttree) | Forest of the south-west coast |
| 9, 24 | forest filler | forest (Route 221, conttree) | Forest of the south-west coast |
| 10, 24 | forest filler | forest (Route 221, conttree) | Forest of the south-west coast |
| 11, 24 | nothing | forest (Route 221, conttree) | Forest along the south coast, east of Route 221 and Pal Park |
| 12, 24 | nothing | forest (Route 221, conttree) | Forest along the south coast, east of Route 221 and Pal Park |
| 13, 24 | nothing | forest (Route 212, conttree2) | Forest along the south coast, beneath Pastoria City |
| 14, 24 | nothing | forest (Route 212, conttree2) | Forest along the south coast, beneath Pastoria City |
| 15, 24 | nothing | forest (Route 212, conttree2) | Forest along the south coast, beneath Pastoria City |
| 16, 24 | nothing | forest (Route 212, conttree2) | Forest along the south coast, beneath Pastoria City |
| 17, 24 | nothing | forest (Route 212, conttree2) | Forest along the south coast, beneath Pastoria City |
| 18, 24 | nothing | forest (Pastoria City, conttree2) | Forest along the south coast, beneath Pastoria City |
| 19, 24 | nothing | forest (Pastoria City, conttree2) | Forest along the south coast, beneath Pastoria City |
| 20, 24 | nothing | sea | Southern sea |
| 21, 24 | nothing | sea | Southern sea |
| 22, 24 | nothing | sea | Southern sea |
| 23, 24 | nothing | sea | Southern sea |
| 24, 24 | nothing | sea | Southern sea |
| 25, 24 | nothing | sea | Southern sea |
| 26, 24 | nothing | sea | Southern sea |
| 27, 24 | nothing | sea | Southern sea |
| 28, 24 | nothing | sea | Southern sea |
| 29, 24 | nothing | sea | Southern sea |
