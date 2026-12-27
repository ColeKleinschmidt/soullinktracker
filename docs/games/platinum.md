# Pokémon Platinum

- Game id: `platinum`
- Game codes and regions seen: `CPUE` (US English, revision byte 10). The owner's copy is named "Platinum Version (Europe)" but its header says `CPUE`; trust the header. No other region tested yet.
- Program fingerprint `62c52631578e605daabbb08b9e2584b270b73a2d`, the one the in-game features were checked on. Two files have it: the official US revision 1 dump, and the owner's other US copy (header revision byte 10; `slot`, `op_demo`, `land_data`, `scr_seq` and `pl_msg` differ, the program is identical). Renegade Platinum is `53573893fc40e8a228c6844e63ab1f878c1b4c82`: not checked, so refused. The original US release (revision 0) has not been seen, so it is refused too.
- Generation and engine family: Generation 4. Diamond/Pearl share nearly every format; HeartGold/SoulSilver share the Pokémon, text and model formats.
- Based on: vanilla.
- Decompilation and sources: pret/pokeplatinum (structs and constants), PKHeX `SAV4Pt` and `PK4` (save and Pokémon formats), PokeAPI (baseline data, special encounters), Bulbapedia (oracle for encounters, trainers, items).
- Status: supported; everything below is in use on the site. Last updated December 2026.

## Files

| What | Path / place | Row size × count | Status |
|---|---|---|---|
| Map header table | ARM9, found by shape (`map_headers`) | 24 bytes × 593 | verified |
| Map count | `fielddata/maptable/mapname.bin` | 16 bytes × 593 (internal names) | verified |
| Matrices | `fielddata/mapmatrix/map_matrix.narc` | matrix 0 is the overworld; its used part is 30 × 25 squares, 480 with pictures | verified |
| Land data | `fielddata/land_data/land_data.narc` | header of 4 u32 (2048, buildings, model, BDHC sizes) | verified |
| Area data / textures / buildings | `fielddata/areadata/area_data.narc`, `area_map_tex/map_tex_set.narc`, `area_build_model/areabm_texset.narc`, `build_model/build_model.narc` | | verified |
| Events | `fielddata/eventdata/zone_event.narc` | signs 20 B, people 32 B, warps 12 B, triggers 16 B, each list after a u32 count | verified |
| Scripts | `fielddata/script/scr_seq.narc` | 1124 files; ground items in 404, hidden items' shared script in 408 | verified |
| Wild encounters | `fielddata/encountdata/pl_enc_data.narc` | 424 bytes each | verified |
| Species stats | `poketool/personal/pl_personal.narc` | held items at 12/14, abilities at 22/23 | verified (those fields) |
| Learnsets | `poketool/personal/wotbl.narc` | u16 move + level << 9, end 0xFFFF | verified |
| Moves | `poketool/waza/pl_waza_tbl.narc` | 16 bytes × 471 | verified (467 moves vs the baseline; differences are baseline errors) |
| Items | `itemtool/itemdata/pl_item_data.narc` | | expected, not read yet |
| Trainers | `poketool/trainer/trdata.narc`, `trpoke.narc` | 20 bytes × 928; parties 8 to 108 bytes | verified |
| Trainer pictures | `poketool/trgra/trfgra.narc` | 5 files per class | verified |
| Place names | `msgdata/pl_msg.narc`, bank with Twinleaf Town, Route 201, Mystery Zone | line = met location | verified |
| Item names | `msgdata/pl_msg.narc`, bank of 400 to 600 lines, line 1 "Master Ball" | line = item number | verified |
| Trainer classes / names | `msgdata/pl_msg.narc`: the bank under 300 lines with "Lass" and "Youngster" / the bank with 928 lines incl. "Roark" | | verified |
| Hidden item table | ARM9 0xea378 | 8 bytes × 257 (numbers 0 to 283) | verified |
| Egg moves | overlay 5, 0x29222 | markers 20000 + species then moves, ends 0xFFFF; 198 species | verified (Bulbasaur, Eevee, Riolu) |
| TM and HM moves | ARM9 0xf0bfc | 100 × u16 (92 TMs, 8 HMs) | verified (TM24 Thunderbolt, TM27 Return) |
| Berry patch table | overlay 57, 0x220 | 4 bytes × 118 | verified (berry); count meaning unknown |
| Type chart | overlay 16, 0x33b94 (the app still uses the hand-written `GEN4_CHART` in `web/src/preview/battle.ts`) | 3 bytes × 111 (108, `FE FE 00`, 2 Foresight rows), ends 0xFF | verified (location and shape) |

## Reader

- Game code copy at `0x023FFE0C`.
- Save pointer at `0x02101D2C` (US); the save starts at `*pointer + 0xCFF4`.
- From the save start: trainer `0x68` (0x20 bytes; name 16, TID u16 at 0x10, SID at 0x12), party header `0x98` (u32 capacity 6, u32 count), party `0xA0` (6 × 236), PC `0xCF30` (18 × 30 × 136), event flags `0xFEC` (286 bytes, 2288 flags), the rival's name `0x27E8` (16 bytes; PKHeX's `SAV4Pt`; read by the reader since this change, not yet checked against a real save).
- Found with `lua/save_dump.lua` and `tools/diff_save_dumps.py`; flags by beating trainers between dumps.
- Lag: fixed by moving from a `frameadvance` loop to `emu.registerafter` with the PC read one box per frame. The owner should confirm speed-up is normal with it.
- Other regions: not tested. The pointer is expected to differ.

## Pokémon format

`tracker/pk4.py`: 136/236 bytes, PID-ordered blocks, LCRNG encryption, checksum; half-decrypted memory handled by trying both readings. Checked against pret/pokeplatinum and PKHeX and in use with real saves; a recorded field-by-field comparison with the summary screens has not been written down.

## Game data

`tracker/data/gen4.json` from PokeAPI via `tools/build_data.py` is the baseline for the tracker's own Pokémon descriptions, with the game's own data (the pack's `dex`) put over it per run (`GameData.with_dex`). The Pokémon pages read the ROM: `tools/build_dex.py` (stats, types, abilities, learnsets, TMs, evolutions, moves) is stored in the pack as `dex` and equals the baseline for all 493 species.

## Encounters

424-byte tables: grass (12 slots, swarm, day, night, radar), surf, three rods; odds per slot in `build_map_pack.py`. 63 areas have wild Pokémon, 377 species appear in the pack. No recorded area-by-area comparison with Bulbapedia yet.

## Specials

`tools/data/special_platinum.json` from PokeAPI (gifts, eggs, statics, trades, roamers, honey trees, Great Marsh and Trophy Garden daily slots): 37 areas have specials, 5 roamers. Fossils are moved to the Mining Museum. Starters: 387, 390, 393 (`STARTERS`).

## Map

- 960 × 800 tiles, all 750 squares of the grid have a picture (480 drawn from the game's models, the rest laid by the builder), 132 areas (61 on the overworld, 71 through doors).
- Hand-placed: Mt. Coronet's middle drawn as rock with its marker in the middle; markers for the eight gyms and Celestic Ruins (`EXTRA_MARKERS`); the Distortion World and the Hall of Origin named as parts of Spear Pillar (`submaps.parents`, the game reaches them by a script); Eterna Forest's two gates listed as its entrances (`multiEntrance`).
- **Rooms** (`pack.submaps`, `sub_<matrix>.png`; `tools/map_rooms.py`): 444 maps of 106 places, 256 pictures. Every named map that is not on the overworld is one, houses and shops included (maps the game names UNUSED_ or UNKNOWN_ are left out unless they hold an item or wild Pokémon); each is labelled from the game's own source names (`tools/data/map_header_names_platinum.txt`, from pret/pokeplatinum's `generated/map_headers.txt`: "1F", "B1F", "Mart"), has its own wild table (`table`) and its doors with the tile you arrive at (`[x, y, map, ax, ay]`); rooms joined by doors are a building (134 buildings, 148 doors on the overworld: each a marker), and the eight gyms and Celestic Ruins have their marker on the building's door. Lake Verity's room is the low-water map (311), the lake itself the map after it (312). Parts of other places with no overworld marker: Spear Pillar, Iceberg Ruins (in Mt. Coronet); the Hall of Origin and the Distortion World (in Spear Pillar); the Battle Tower, Factory, Castle, Arcade and Hall (in the Battle Frontier, which has one door on the Fight Area's map: they had been five markers spread round it); Old Chateau (in Eterna Forest); Amity Square (in Hearthome); the Great Marsh (in Pastoria, no longer drawn into the sea); Turnback Cave (in Sendoff Spring); Trophy Garden (in the Pokémon Mansion); Verity, Valor and Acuity Caverns (in their lakes); Rotom's Room (in the T.G. Eterna Building); Iron Ruins (in Iron Island).
- **The Hall of Origin is left off the map** (`layout.submaps.hidden`): the Azure Flute that warps you there from Spear Pillar was never given out, and nothing else leads to it, so Arceus's static encounter is not listed either. (The map is still in the ROM: 510, `HALL_OF_ORIGIN`.)
- **Route 214's cave is one cave in three stages**: one door tile (Route 214's script, `res/field/maps/route_214/scripts.s`, moves two of the three warps away): under 10 forms of Unown seen the short Ruin Maniac Cave (map 286), 10 to 25 the long one (512), 26 or more the Maniac Tunnel (513, which also reaches Solaceon Ruins). Pokémon caught in the tunnel are recorded as "Maniac Tunnel", so the two names stay two areas for the soul link; on the map they are one pin (the tunnel is a part of the cave with no marker of its own).
- **People worth looking for** (`pack.people`, `tools/map_people.py`): the Move Relearner (Pastoria City East House, a Heart Scale for any level-up move), the Move Deleter (Canalave City East House, free), and the five Move Tutors: Snowpoint City East House, Route 212 House and Survival Area North House (Shards; 8, 13 and 17 moves), Route 210's Grandma Wilma's House (Draco Meteor to a Dragon type with full friendship) and Route 228 North House (Blast Burn, Hydro Cannon, Frenzy Plant to a fully evolved starter with full friendship). The Day Care couple are not found: their scripts are shared ones.
- **Labels the game's names get wrong** are fixed in `tools/map_rooms.py` (`OWNERS`, `WORDS`, `PHRASES`): Grandma Wilma's House, Sailor Eldritch's House, the Underground Man's House, Player's/Rival's/Counterpart's House, the League's Aaron's, Bertha's, Flint's, Lucian's and the Champion's rooms, the Maid's Room, Rotom's Room, Giratina's Room, Dead End, Wi-Fi Plaza Entrance, the contest hall's two stages.
- Forest filler replaced with route trees; sea filler is the game's water pattern; mountain rock fills gaps beside Coronet.
- **The empty squares** (the 560 of 750 that have no map of their own: nothing at all, or plain filler; the other 190 are named areas and Mt. Coronet's middle) are decided by 26 regions in `terrain.regions` of `tools/data/layout_platinum.json`, each with its reason, and `docs/terrain-report.md` lists every square: 291 sea, 178 forest (the game's own forest filler wherever it has one: files 173, 176, 177 and 179 are forests of three kinds of tree, not water as an earlier version believed), 85 rock (the three squares that finish Iron Island's block; the rock between Solaceon Ruins and the Ruin Maniac Cave is the owner's decision, though the game's own filler there is forest; Mt. Coronet's rock climbs to Route 216; Stark Mountain's flanks are its dark rock), 6 snowy cliffs. The forest runs along the south coast (11 to 19, 23 and 24) and the strip above Route 218 is water, as the owner decided. There is no snowfield: the squares east of Route 217 and of Snowpoint are the snowy pines the game draws there (file 177). They are drawn from the game's own filler land files (173 forest, 175 rock, 178 snowy ground) with the textures of the area they belong to and, for forest, the kind of tree the named squares beside them draw (Platinum has three: `conttree` west of Mt. Coronet, `conttree2` east of it and in the snow, `conttree3` in the Battle Frontier and Survival Area), on the game's grid; 19 squares of the game's own have rows of trees a tile off that lattice, which the build reports and leaves. Iron Island is one square with its mountain cut off (the rest is inside): `terrain.regions` finishes it as a block of four squares of the same rock, as the owner asked. Items, shop badges and cave doors are lifted by the ground's height (the picture is tilted). Evidence: the filler kinds (173 forest, 174 deep sea, 175 rock, 176/177/179 other water, 178 snowy ground), the Town Map (`graphic/tmap_gra.narc`, member 22 the top screen's tile map, 19 its tiles, 0 its palette; lined up at scale 7.0 by 7.75, offset 20, -14, about 85%), the named areas beside each square and the owner's decisions. Method: the `map-terrain` skill.
- **One Poké Mart in the Pokémon League** (map 175, the lobby; map 173, the other League building, has copies of the side rooms but no clerk).
- Open issues in `TODO.md` (cave entrance borders, Solaceon and Valor Lakefront water). Places with several doors have entrance dots: Mt. Coronet (Routes 207 twice, 208, 211 twice, 216), Victory Road, Ravaged Path, Floaroma Meadow, Oreburgh Gate, Wayward Cave.

## Items

- On the ground: 324 (168 outdoors) via script file 404.
- Hidden: 262 spots (143 outdoors) via the ARM9 table.
- Berry patches: 118 (all outdoors).
- Given by people: 107 rows of the pack. A hand-over is `SetVar 0x8004/0x8005` then an add-item call, side by side or with a message between (the Old Rod and Good Rod). `tools/find_gift.py ROM --all --pack DB` lists the 120 the scripts hold and explains what the pack leaves out: two dead scripts (`NEVER_GIVEN`), Eterna's test menu, repeats of one item in one place; the Pal Pad's script is shared by every Pokémon Center's basement and is added by hand (`tools/data/item_sources_platinum.json`). Of the 13 that had no spot, 11 are placed by the person, trigger tile or sign that starts their script; Calcium at the Contest Hall was an accessory's number, not a gift, and Sandgem's TM27 (a cutscene) has no tile.
- Items the game's own data says nothing about (55 of them): `tools/fetch_item_ways.py --database soullink_mock` reads Bulbapedia's item pages (the Diamond, Pearl and Platinum row of the availability table). 31 have a way (the fossils, the four rocks and Rare Bone from the Underground, the mulches and four berries from the Berry Master's house on Route 208, the other berries from Amity Square, the belts from Route 221's daily item, the vending-machine drinks, the Premier Ball with ten Poké Balls bought, the Safari Ball in the Great Marsh, the Griseous Orb in the Distortion World); 24 cannot be had in Platinum itself (a trade or event item: Soul Dew, the flutes, the event berries; Cherish Ball, Storage Key and Enigma Berry by hand in `item_sources_platinum.json`). They are `pack.itemWays` and `pack.noSource`.
- Missing pictures fixed in `ITEM_FILES`: Parlyz Heal, Thunderstone, X Defend, X Special, Itemfinder, plus the camel-case names. X Special's `x-sp-atk` file was not confirmed to exist.

## Trainers

- 388 trainers placed in 65 places, 85 classes; 22 milestones.
- Key classes: Leader, Elite Four, Champion, Commander, Galactic Boss; numbers 850 and up are rematches except 913 (Cyrus at Celestic). Scripted places and double battles by hand (`SCRIPTED_PLACES`, `DOUBLE_BATTLES`).
- Defeated flag: 1360 + trainer number. The tracker keeps the party that was out when each new flag appeared (`beaten_with`).
- Rivals (Barry): the six story-blocking fights (Route 201, 203, 209, Pastoria City, Canalave City, Pokémon League) are key trainers, each with three versions by starter (`RIVAL_FIGHTS`). Post-game fights are not. Bulbapedia confirms these six as Barry's story battles; winning the first is not mandatory (fighting it is, so it stays a key trainer), so a rival fight also counts as done once a later key trainer is beaten. Not checked in the game that each is forced.
- `docs/trainer-review.md` lists 48 trainers whose place needs a look.

## Web

Home screen uses the Pokémon Center sprite (`web/src/preview/assets/pokemon-center.png`, shrunk from the owner's link) for living pairs. Profile `platinum` in `games.ts` (logo, `GEN4_CHART`, 18 × 30 PC, Platinum still sprites). Banner theme group "Pokémon Platinum".

## Known gaps

- Only `CPUE` tested; other regions' save pointer unknown.
- Game data comes from PokeAPI, not the ROM (fine for vanilla; needed for hacks and for the planned Pokémon pages; see `TODO.md`).
- Sandgem's TM27 (given by a cutscene script that no tile starts) and the Pal Pad have no marker.
- Berry patch counts not understood.
- Some trainer places need review.

## Checklist

- [x] Notes complete
- [ ] Reader works in a non-US region
- [ ] Pokémon decode compared field by field with summary screens (in use, not recorded)
- [ ] Game data extracted from the ROM (baseline only today)
- [ ] Encounters compared with an oracle, areas listed
- [x] Specials listed, starters set
- [x] Map checked
- [x] Items counted
- [ ] Every item picture confirmed (X Special unconfirmed)
- [x] Milestones ordered, defeated flags verified
- [ ] Trainer places reviewed (48 in `docs/trainer-review.md`)
- [x] Web profile
- [x] Mock run seeded
- [x] Published

## Where the player is

`Location` (pokeplatinum `FieldOverworldState.player`; PKHeX `SAV4Pt` reads map/x/z at the same place): save + 0x1280, five little-endian 32-bit numbers: map number (index of `generated/map_headers.txt` minus its line offset: line - 1), warp, x, z, facing. The field system's `location` points at it, so the map number follows every map change; x and z are only written when the game leaves the field (`FieldMap_Exit`: battle, menu), so they lag while walking. Outdoors (matrix 0) x and z are tiles of the whole overworld; elsewhere they are within the room. Checked with the dump `lua/dumps/before.bin` (map 344 = Route 203, x 240, z 750); not yet watched live in the emulator. Used by `platinum.decode_location`, `pack.maps`, `pack.origin` and the partner marker on the map.

**The live position (every step)**: from the save pointer at `0x02101D2C`: `+0x1C` FieldSystem, `+0x3C` PlayerAvatar, `+0x30` the player's MapObject (local ID 0xFF; x `+0x64`, y `+0x68`, z `+0x6C`, facing `+0x28`: 0 up, 1 down, 2 left, 3 right); the map number is the first number of the Location at FieldSystem `+0x1C`. Found 2026-12-06 with `tools/find_player_position.py`; watched for 75 s (1,475 reads) through walking, running and doors with the objects at the same addresses throughout (FieldSystem `0x229F988`, avatar `0x22A6448`, map object `0x22A1A28` in that session). Interior maps (48, 58, 198 seen) give room-local x and z. The reader writes it to `position.json` twice a second, only when it changed.

**Trade Pokémon** (`fielddata/pokemon_trade/fld_trade.narc`, 20 numbers each, species first, held item at index 15): 0 Abra (wants Machop) holds an Oran Berry; 1 Chatot (wants Buizel) a Leppa Berry; 2 Haunter (wants Meditite) an Everstone; 3 Magikarp (wants Finneon) a Lum Berry. Read 2026-12-06 from the owner's ROM; the pack's trade rows carry it as `held` and the website shows "Oran Berry 100%", not Abra's wild Twisted Spoon 5%.
