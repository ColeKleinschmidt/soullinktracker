# To do

Open items are `[ ]`. Finished ones are ticked `[x]` and stay until the owner clears them (git history has the rest).

**Adding a game or a ROM hack is not tracked here.** The process, its gates and the list of Platinum-only places in the code are in the skills: [add-game](.claude/skills/add-game/SKILL.md) (with a reference file for each phase), [find-rom-data](.claude/skills/find-rom-data/SKILL.md) and [add-rom-hack](.claude/skills/add-rom-hack/SKILL.md). Each game's own open gaps are in `docs/games/<id>.md` (Platinum: [docs/games/platinum.md](docs/games/platinum.md)).

## Main next task: Pokémon pages, so the site replaces all documentation

The owner wants to click any Pokémon and see everything about it **in this game or ROM hack**, so nobody opens a wiki. Hacks change base stats, types (Renegade Platinum's Luxray is Electric/Dark), abilities, learnsets, evolutions, TMs and moves, so every value must come from the game's own data, not from the vanilla baseline (`tracker/data/gen4.json`, built from PokeAPI) and not from fixed type lists.

**What a Pokémon page shows (one per species, per game):**
- [x] Name, picture, types (the game's, with any change from vanilla marked), abilities (and hidden ability in Gen 5), base stats as bars with the total, catch rate, growth rate, egg groups, base experience, held items it may carry.
- [x] Level-up moves with the level each is learned, TMs it can learn, HMs it can learn, egg moves, and each move's type, category, power, accuracy and PP (a move opens its page on the Moves tab).
- [x] Its evolution line with the method of each step.
- [x] Where to catch it: every area, method, time, level range and odds (from the map pack), plus gifts, statics and trades. Click an area to open it on the map.
- [x] For a ROM hack: **changes from vanilla**, highlighted (built; not yet proven on a real hack, see below).
- [x] If you own one (the "Yours" card): your own Pokémon's facts under it (level, nature, ability, IVs, EVs, moves), so the individual and the species sit together.

**Where it opens from:**
1. [x] Clicking any single Pokémon in the party or the PC shows that Pokémon's page. Clicking a *linked pair* keeps its current pair breakdown, and each side of the pair has a button to open its species page.
   - [x] The same from the Journal (the fallen) and the Team Builder (each Pokémon's picture).
2. [x] In the Trainers tab, clicking one of a trainer's Pokémon opens its page with that trainer's set (moves, item, ability) at the top.
3. [x] In the encounter map's area lists, clicking a wild Pokémon opens its page.
4. [x] A new **Pokémon tab after the PC**: search by name, type, ability, move, or the place it is found, filter by type, and open any species' page. This is the replacement for a Pokédex site.
5. [x] **Items and Moves tabs** beside it (same search and filters; a move's page lists every Pokémon that learns it as a table).

**Done so far (iteration 1):**
- `tools/build_dex.py` reads every Pokémon's base stats, types, abilities, catch rate, growth, egg groups, held items, EV yield, level-up moves, TM and HM compatibility and evolutions, and every move's type, category, power, accuracy and PP, out of the ROM (Platinum). Checked against the vanilla baseline: all 493 species' names, types and base HP match; move differences are the baseline's own mistakes (listed in `docs/games/platinum.md`).
- It is stored in the map pack as `dex` (about 320 KB) by `build_map_pack.py` and `update_trainers.py`.
- `web/src/preview/Pokedex.tsx`: the Pokémon page (stats as bars, types, abilities, level-up moves, TMs and HMs, evolutions with methods, where to find it) and a **Pokémon tab after the PC** with search by name, number, type, ability, move or place and a type filter.
- It opens from: a trainer's Pokémon card (with that trainer's moves, item and ability), an encounter list row, a pair's sheet (each side), and the tab.

**Still to do, in order:**
1. [x] **Open it from the Journal and the Team Builder too** (done with the party and the PC: a Pokémon opens its page, a linked pair keeps its sheet).
2. [ ] **Hack changes (built, not yet tried on a real hack)**: building a hack's pack with `--vanilla <vanilla ROM>` (`build_map_pack.py` and `update_trainers.py`) stores `dex.changes` (`diff_dex` in `build_dex.py`), and a Pokémon the hack changed gets an **Updates** tab beside Details (types, base stats, abilities, catch rate, exp, EVs, held items, gender, growth, egg groups, friendship, evolution, moves added and removed by level, TM and egg, and changed moves it learns). Tested with an edited copy of the vanilla dex; needs a real hack ROM (Renegade Platinum) to prove it. Idea: a "changed in this hack" filter on the Pokémon tab.
3. [ ] **Make the rest of the app use the ROM data** instead of `tracker/data/gen4.json`: the tracker's own Pokémon descriptions (`tracker/game_data.py`), type chips and washes, the Team Builder's weaknesses (types per species from the game), and `pack.species` (name, family, types only for species in the pack).
4. **Polish**:
   - [x] Abilities' descriptions (the game's numbers, short wording, outside-battle effects from the game's code), move descriptions and effects (the game's text banks), egg moves.
   - [x] Pickup, Honey Gather and one-hit KO lists from the game; pseudo-legendary cards; item and move pages as tabs.
   - [x] Forms (Deoxys, Wormadam, Giratina, Shaymin, Rotom): a chooser on the Pokémon's page switches its stats, types, abilities, moves and picture (`dex.forms`, from the form entries after the Egg and the Bad Egg in the personal data).
   - [x] Pictures of Pokémon a hack redrew: read from the game's own files (`pl_pokegra`) and compared with a hash of each vanilla picture; only the changed ones are stored in the pack (`dex.ownSprites`) and the site draws those instead of PokeAPI's. **Not tried on a real hack** (the vanilla game has none): needs Renegade Platinum.
   - [x] An item's page (what it does and costs, where it is sold and lies, who holds it, what evolves with it, the move a TM teaches) and the shop lists (`dex.shops`, from the program); the Items tab says how many shops sell each item and finds items by shop.
   - [x] Shops on the map: a marker on each shop's door opens its stock, and each area lists its shops (`pack.shops`, `ShopSheet.tsx`).
   - [ ] The same pages for HeartGold/SoulSilver and Black/White when those games are added (their data layouts differ: forms, shops and pictures are read from Platinum's tables).
   - [x] A tracked Pokémon's own form (Deoxys's, Rotom's, Giratina's, Wormadam's, Shaymin's; an Unown's letter, Burmy's cloak, Cherrim, Shellos and Gastrodon's sea) (2026-12-09): the party, PC, pop-ups and pages draw it (`pictureName` in `web/src/lib/sprites.ts`, checked against PokeAPI's files, still, shiny and animated, and the Platinum set) and its page opens on its form with its base stats (`startForm`). Not done: Arceus's plates (its type follows its plate, which the tracker's types ignore); the game's own form names for the cosmetic ones (a letter's page shows no picker).
5. [ ] **Do Renegade Platinum** as the proof that hack support works.

Follow `.claude/skills/add-game/reference/11-ui-conventions.md` for the look (one-line filters, None then All, game pictures, no floating panels that push things).

## Next tasks after that

- [x] **Confirm the Lua script no longer breaks DeSmuME's speed-up button.** The owner confirmed it works: `lua/soullink_reader.lua` uses `emu.registerafter` and reads the PC one box per frame instead of driving the frame loop. If it ever misbehaves again, read the emulator's memory from outside DeSmuME with no Lua (see [docs/RESEARCH_SPEEDUP_AND_LINKCABLE.md](docs/RESEARCH_SPEEDUP_AND_LINKCABLE.md)).
- [ ] **Any region must work.** Make the live reader find the save by its structure instead of a US memory address, and test it in DeSmuME (including for lag). Only `CPUE` works today.

## Requested features

- [x] **DeSmuME mode** (built, to try beside a real DeSmuME): the DeSmuME button squeezes the app into the left of the window, with 1x, 2x or 3x room for the emulator on the right (Settings, Display). It replaced the floating Mini window. Not tried: staying on top of an emulator in exclusive fullscreen (a browser window cannot), and snapping the browser window to the left half automatically (a page cannot move its own window).
- [ ] **Encounter map, still to do.**
  - Let the first player of an unknown hack build its pack in their browser (without uploading the ROM), and decide who may publish packs. Match a player's game to its pack by fingerprint (Renegade Platinum shares vanilla's game code).
  - [x] Views inside caves and buildings (done: the rooms, see Sub-maps below). Still: better building shapes and terrain art.
  - [x] The partner's live marker (done: see Partner on the map, live). Still: your own marker (the site shows only the partner's), and detecting missed encounters automatically.
  - Feebas spots.
- [x] **Where to get everything (2026-12-09; audit of 2026-12-07):** done: (1) **prizes**: the Game Corner's 19 prizes (coins) and the Battle Frontier's exchange (41 items, Battle Points, two counters: items and TMs) are shops with markers, read from the main program by shape (`prize_shops`), checked against the decompilation; TM10, 44, 58, 68, 74, 75 and TM04, 08, 61, 73 now have a source. (2) **key items**: the Old Rod (Route 218's gate) and Good Rod (Route 209) are found by a script pattern the builder missed (the count set after a message), the Pal Pad is a hand-written gift (`tools/data/item_sources_platinum.json`), and the other twelve (Loot Sack, Rule Book, Point Card, Seal Bag, Red Chain, Oak's Letter, Member Card, Azure Flute, S.S. Ticket, Contest Pass, Magma Stone, Secret Key) cannot be had in Platinum (Bulbapedia: unobtainable, Diamond and Pearl only, or an ended Wi-Fi giveaway): their pages say why (`pack.noSource`). (3) **gifts with no spot**: eleven of the thirteen are placed where the script starts (a person, a sign or a trigger tile, following jumps back: `starter_of`), and TM65 is Fantina's in the gym; Calcium was never a gift (an accessory's number) and is gone. (4) hidden items have their pickup flag (730 + number; the tracker now reads 730 to 1359). (5) a traded Pokémon's held item is listed on the item's page; no gift Pokémon holds one. (6) Condominiums 4F, the Wi-Fi Plaza Entrance and the D/P Great Marsh are offered as rooms in their place's panel (they were all along). **Not done:** Sandgem's TM27 (given by a cutscene script that no tile starts) and the Pal Pad have no marker; the items nothing explains (the fossils, the rarer berries, the Mulch, Mail, Griseous Orb, Soul Dew...) still say "Nothing in this game's data says where this item can be had". The owner publishes the map for it to reach the live site.
- [x] **Owner's round after the interiors went in (2026-12-07):** done: the Old Chateau's flag opens its front hall (parts open by their own entrance, not the room with the most items); Rotom's Room has no marker on the overworld (a room of the Team Galactic Eterna Building); Mt. Coronet's "Includes" are plates with the places' own scenery on one line; the panel beside the map has jump headers (Pokémon, Items, Shops, People, Buildings); the buildings list is a column; rooms are a picker with arrows when there are more than six (no sideways scrollbar); parts' flags stand where they make sense (`layout.submaps.markers`: Spear Pillar at the summit, Iceberg Ruins by Route 216's cave mouth, the Great Marsh north of the Observatory Gate); the grammar of names (Grandma Wilma's House...); the Move Relearner, the Move Deleter and the five Move Tutors are on the map as figures, in the search and in the panel (`pack.people`); Ruin Maniac Cave and Maniac Tunnel are one cave (Route 214's one door, three stages by Unown forms seen), now one pin. **Not done:** the Day Care couple (shared scripts, script numbers 9500 and up) and the Name Rater and fossil reviver (their commands also appear in scripts that are not theirs); people are not in the map editor (their places come from the game); rooms the game's list names "DP_..." (the Hearthome and Eterna gyms' "DP Gym ..." rooms, "DP Great Marsh") are in the room lists like any other: whether Platinum ever shows them is not checked.
- [x] **Rotom's room art and map performance (2026-12-08):** Rotom's room has a Rotom icon and a plate of its own; the map's markers are a memoised layer moved by one transform, changes are made once for each frame, the canvas is not made again for each frame, and pixel pictures are paths (`tools/browser_check/map_profile.mjs` measures it; the notes are in `11-ui-conventions.md`). **Not done:** the map's detail pictures are still drawn square by square on every frame (a drag at a town's zoom draws about seventy images; an offscreen copy to move would save that); the overview picture is 3840 by 3200 and is decoded on the page's own thread; the panel beside the map is built again whenever the page's state changes (every sample of the partner's position), which a memo of its parts would save.
- [x] **People use the game's sprites; item cards equal width (2026-12-08):** `pack.people` has `sprite` and `facing`, the pictures are `npc_<sprite>.png` cut from the ROM; the figure I drew is gone. The room button of an item no longer narrows its card. Not done: the nurses, shopkeepers and other people of the game are not drawn on the map (only the people worth looking for); the same cut would draw them (`overworld_sheet` takes any kind of person).
- [x] **Move rows breathe on hover, Rotom's plate has his picture, the people's notes read the same, Spear Pillar's platform is in the middle of Mt. Coronet (2026-12-08).** Not done: the terraces of Spear Pillar's mountain (its slopes, round the platform) are not drawn on the overworld, only the platform.
- [x] **Move rows sway and shine, Spear Pillar's whole mountain top is on the rock, the Hall of Origin is gone, Rotom's name is written properly (2026-12-08).** Not done: the terraces' outer edge where they meet the plain rock is cut at the picture's edge (not noticeable yet; the game's own slope would run on).
- [x] **Move rows' gradient oscillates, held-item names are never cut off (2026-12-08).** The move-row hover is now the pixel gradient itself swinging (128 pictures of it in a sheet made when the browser is idle, stepped at 40 a second, see `11-ui-conventions.md`), not two copies sliding past each other. Held-item names in the map's wild-Pokémon lists are written in full (a name that does not fit wraps) and so are the PC profile card, the PC hover summary and the Journal's fallen pairs. Then the same day: parts (Spear Pillar, Distortion World, Old Chateau and the rest) are chosen first and opened from their card like every other place; any place with a doorway has a square marker (Eterna Forest's was round); an evolution line's Pokémon move on hover. Then: going to the map (or Items, Moves, Trainers) closes every open window, not only the one it was clicked in; a roaming Pokémon (Mesprit, Cresselia, the three birds) has a roaming row on its page (the builder now keeps the roaming conditions, so the live site shows the level but not when it starts until the next map is published). Not done: roamers are not shown on the map itself; other `truncate`d names in the item cards' "Held by" chip (it shows Pokémon names and has the full list as its tooltip), and the Pickup dialog's rows.
- [ ] **Items, still to do.** (Shops are done: see the item page.) Hidden items' own pickup flag (the base of `HIDDEN_ITEM_FLAGS_START` is not found yet; they and handed-over items are ticked by hand), and the bag as another way to know. Notes for the 59 handed-over items Bulbapedia's lists do not settle (add by hand in `tools/data/item_notes.json`). (Items inside buildings have their own spot now, in the room's picture.) The Old Rod and Good Rod gifts (their scripts use another pattern). What the berry patch count means.
- [ ] **Map fixes asked for.**
  - [x] Route 217 and Snowpoint have trees to their east (the game's own file 177; an earlier fill read it as water and drew a snowfield), and twelve more squares of the game's forest files 176 and 179 are forest again; the trees east of Mt. Coronet and by the Battle Frontier are those places' own kinds; snow is one colour; Iron Island is finished as a block of four squares of the same rock (the owner rejected a rounded island); items, shop badges and cave dots sit on the ground they mark (`rise`).
  - [x] **Sub-maps / rooms** (built): every map that is not on the overworld, houses and shops included, is a picture (`pack.submaps`, `sub_<matrix>.png`) named from the game ("1F", "B1F", "Mart"), shown in the map panel in place of the overworld (`SubMapView`, `RoomBar`); choosing a place you can go inside raises a card (`EnterCard`) with a button for each part (Spear Pillar...); entrance dots and the main marker go in by the door they stand on and arrive on the tile you would (one door shape `[x, y, map, ax, ay]`, `tools/map_rooms.py`); the side panel follows the room (its wild table, its items). Not done: the editor cannot touch a sub-map; the parent's pin does not show what was caught in its parts; the buildings of towns and routes have markers (`pack.buildings`) but the editor cannot move them; a double click on a marker opens its interior.
  - [ ] **Owner's call: the overworld's see-through textures.** Rooms use the game's own alpha (the lake in Lake Verity's room appeared); the overworld keeps the old, nearly invisible alpha it was approved with. Turning the game's on (`game_alpha=True` in the overworld's `render_world`) makes ponds more solid, shows glass roofs (Amity Square's gate), seaside foam and small trees the game draws. Compare with `tools/map_lab.py square X Y --game-alpha`.
  - [x] Bridge shadows over nothing (Route 225, Route 215...) fall on ground now; water shadows (Route 210) stay. Routes that bend (209, 210, 212, 224) are marked in the bend's square.
  - [ ] 19 of the game's own squares have rows of trees a tile off its lattice (the build's output lists the count): left, because moving only the rows broke the single trees and shadows beside them. Route 225's west edge, Route 229's east edge, Spring Path and Snowpoint's east shore end in straight cuts at a square's edge: not made whole. The partner's marker is not lifted by the ground's height (needs heights in the pack).
  - [x] Cave entrances had a strange black border: the mouth's faces had vertex colour 0 in seven squares, now lit like Eterna's (`light_cave_mouths`).
  - [x] Solaceon showed as underwater on the live site. **Cause: the live site's map was an older drawing.** The current builder draws Solaceon right (byte for byte what it drew before this report), but the live pack (`c79e8154...`) had 134 squares drawn by an older version, Solaceon's among them. Fixed by rebuilding into the preview database with the site's edits kept; **the owner still has to copy it to the site: `tools/publish_map.py --with-edits`.** The Valor Lakefront's small blue hole in the forest was not looked at again.
  - [x] Several markers for one area (Mt. Coronet, Victory Road, Wayward Cave, Ravaged Path, Floaroma Meadow and Oreburgh Gate): done. `area.at` stays the main marker and `area.entrances` lists the other doors (`entrances` in `tools/build_map_pack.py`, only for a place with wild or special encounters and no ground of its own; doors under 6 tiles apart are one). `MapView` draws each as a small square dot in the place's colour that selects the place (while it is chosen, searched for or pointed out, and from zoom 2 up), and a search or a pick from the list brings the main marker and every entrance into view together (`fitSpots`). The editor's Markers tool drags each by its own handle, saved in `map_markers` as `<area>:<n>`; a rebuild keeps a moved entrance only if it is still the same door. Not done: a list of the doors in the area's panel that centres the map on each; places with their own ground (Eterna Forest) are outlined whole and have no dots at their gates.
- [x] **PC: look at a Pokémon's stats without linking.** Done: the middle panel's Pokémon opens its page (with a "Yours" card and a separate "Link it…" button), and the pop-up on any Pokémon shows its stats and moves.
- [ ] **Map editor follow-ups** (see [docs/MAP_EDITOR.md](docs/MAP_EDITOR.md)). It has not been tried much in a browser.
  - Edit areas and markers (their places, names) as well as pictures.
  - [x] Add squares where the pack has none: done, every square of the grid now has a picture (the sea and the squares the game leaves empty too), so any of them can be painted. Still to do: edit a game's own tile sheet source.
  - Add automated checks for the document logic (undo, fill, copy).
- [ ] **Tidy the site's design to its art direction** ([docs/ART_DIRECTION.md](docs/ART_DIRECTION.md), "Known loose ends"): delete the unused older dark interface (`web/src/styles.css`, `App.tsx`, parts of `components/`), fix `color-scheme` in `web/index.html`, give menu tiles, slots and map pins a pressed state, and gate hover-only motion with `@media (hover: hover)`.
- [ ] **Revisit the map and make it perfect** (Platinum first; the same bar for every new game).
  - [x] The empty squares were all drawn as sea; now every one has a region with a reason in `terrain.regions` of `tools/data/layout_platinum.json`, drawn from the game's own filler squares with each area's textures (dark rock round Stark Mountain, snow north of Route 216, Coronet joined to Route 216, route-coloured trees on the game's grid): see [docs/MAP_EDITOR.md](docs/MAP_EDITOR.md), the `map-terrain` skill and `docs/terrain-report.md`. **Worked out from the game's filler kinds, its Town Map and the owner's words, not from the real game's world: the owner should look over the coasts and the forest/rock split and change a region (or paint a square) where it is wrong, then copy it to the site: `tools/publish_map.py --with-edits`.**
  - Check every area's marker sits on its entrance or the middle of its ground (Oreburgh Gate's door is unconfirmed).
  - Leftover small water slivers beside the Coronet rock; the Great Marsh sits in the sea behind Pastoria's gate and borrows water from three named squares.
  - Lakes and ponds were changed to draw over the game's sea texture: compare them with the game.
  - Clouds around Spear Pillar and the copied forest trees are stand-ins for what the game draws.
  - Tall-grass patches and other scenery that is not in the texture sets.

## Check in the game (Platinum)

- [ ] Trainers' defeated flags on more trainers, including a gym leader and each of Barry's six fights, and that each of those six really blocks the story.
- [ ] The rival's name: load a save where he is not called Barry and check the site shows the name from the save (the reader reads it from `save + 0x27E8`; players need the newest reader script).
- [ ] The 48 trainers in `docs/trainer-review.md` whose place needs a look.
- [ ] Friendship and boxed Pokémon HP against a real game.
- [ ] Pokémon decoding compared field by field with summary screens, and encounters compared with a wiki for a sample of areas (record the areas in `docs/games/platinum.md`).

## Friendlier sign-in, invites and setup

Found by reading the code, not yet built:

- [ ] **Reconnecting the game folder on every visit.** The folder is remembered, but Chrome drops its read permission when the page reloads, so a click is needed each time.
  - [x] Tell players to choose "Allow on every visit" in Chrome's prompt (Chrome 122+): said on the Run page and in the Reconnect banner.
  - [x] The reconnect is one obvious button in a banner shown the moment the page opens, not buried in the Run page.
  - [ ] Consider the app being installable (PWA), and a helper that doesn't need the browser to read the folder.
- [x] **Discord sign-in after logging out.** Done: sign-in asks Discord to skip its approval screen (`prompt=none`) and falls back to the normal screen when Discord says it needs one (`consent_required`, `interaction_required`, `login_required`); the account menu's "Switch account" asks for the full screen on purpose (`/api/login?switch=1`).
  - [x] Sessions last 90 days and are extended while people use the site (`accounts.player`, the cookie is re-set by `/api/me`).
  - [x] The account menu says what logging out does, with "Log out" (this device) separate from "Switch account".
- [x] **Inviting a partner with a link.** Done: a run's invite is a link (`/?join=CODE`, copied from Settings, Run); opening it asks you to sign in with Discord if needed, then shows which run it is for and asks before joining (`JoinInvite.tsx`, `POST /api/runs/peek`). The code stays as a fallback, and the join box on the set-up page takes a pasted link or a code.
  - [ ] Show who has joined and whether their game is connected, on the Run page.
- [ ] **Easier setup: one helper instead of Lua + folder.** Researched in [docs/SETUP_FLOW.md](docs/SETUP_FLOW.md): a small Windows helper that reads DeSmuME from outside (proved by `tools/direct_read_test.py`) and sends to the site, paired with the account by a code or a named download. Open: code signing, pairing, the guided screen. Long term: DeSmuME in the browser.
- [x] **Partner on the map, live** (built and checked against a running game; see docs/SETUP_FLOW.md). The reader follows a pointer chain to the player's map object and writes a 37-byte `position.json` twice a second, the page forwards it to the server's memory (never the database), and the partner's map glides the marker. **Owner steps to see it: the newest `soullink_reader.lua` for both players, and `tools/update_trainers.py <ROM> --database soullink` (adds `pack.maps` and `pack.origin`).**
  - [x] The speed-up key with the new reader: the owner confirmed it works.
  - [ ] Try it with two real players on the site.
  - [ ] Show where the partner is in the area panel ("Your partner is here"), and a button that centres the map on them. (Done already: their marker on the map, and a dot on their room in the room bar.)
  - [ ] The same position for other games (the method is in the add-game skill, phase 2).
- [ ] **Run setup as one guided path.** Create or join, then the rules, then connect the game, then a "you're ready" screen, with each step showing what is done and what is left.

## How collaboration works

- [ ] **Decide and write down how two players share the app**, then build to match. Open questions:
  - **Joining:** how a partner is invited, and what happens if one leaves, is replaced or returns.
  - **Who can change what:** links, rules, fallen pairs and blame are shared. Should changing them need both players to agree, or just tell the other?
  - **Live updates:** how quickly each side sees the other's party, PC and changes, and what is shown when a partner is away or their game data is old.
  - **Clashes:** what happens when both change the same thing at once, or one undoes what the other did.
  - **History:** whether every change records who made it, so it can be seen and undone.
  - **Notifications:** what is worth telling a partner (a death, a new link, a rule change), and where it appears.
  - **Privacy:** what a partner may see of your game, and whether any of it can be hidden.
  - **More than two players:** whether runs with three or more are ever wanted, since links and rules assume two today.

## Making the design real

- [x] Run switching: a player may be in up to 3 runs at once (`MAX_RUNS` in `tracker/accounts.py`, enforced on the server, never only in the page). The run list in the top bar switches between them; at three it says so instead of offering another. Before deploying this, run `tools/drop_run_index.py --database soullink` once (see the database recipe below), or the database still refuses a second run.
- [ ] Decide whether to ship the official game logo on the public site (it's Nintendo's trademark).

## Earlier open items

- [ ] Measure what causes lag while another game is running.
- [ ] Limit the database login to what the site needs. Use **two Atlas users**, never `atlasAdmin` or "read and write to any database":
  - **The website's user** (the `MONGODB_URI` on Render), limited to the `soullink` database and to the one cluster ("Restrict Access to Specific Clusters"). Best is a custom role (Database Access, Custom Roles) with these privileges:
    - On `saves`, `users`, `sessions`, `runs`, `links`, `run_extras`, `map_overrides`, `map_markers`: Find, Insert, Update, Remove, CreateIndex (the server creates its indexes each time it starts). Add ListIndexes on `runs` so it can see whether the old one-run-per-player index is still there (without it the site still works once `tools/drop_run_index.py` has been run).
    - On `map_packs` and `map_pictures`: Find only. The site never writes them, so a leaked Render secret cannot change the map data; only your tools do.
    - Nothing else: no DropCollection, DropIndex, DropDatabase, RenameCollection, user or cluster actions, and no other database (not `soullink_mock`).
    - If the Atlas tier will not let you make a custom role, use the built-in `readWrite` on `soullink` only. It is simpler and allows more (dropping collections).
  - **The tools user** (only in your local `.env`, never on Render): `readWrite` on `soullink` and `soullink_mock`. It is used by `update_trainers.py`, `build_map_pack.py`, `publish_map.py`, `publish_example.py`, `seed_mock_run.py`, `preview_server.py` and `drop_run_index.py`, which write the map packs.
  - Also: restrict network access to Render's outbound addresses if the plan lists fixed ones (otherwise Atlas needs `0.0.0.0/0` and the password does all the work), and rotate both passwords if either was ever pasted anywhere.
- [ ] Confirm the old database password that was in the code is disabled.
- [ ] Storage limits for each account.

**Added since (Items and Moves tabs, Pokédex extras):**
- [x] `ItemsTab.tsx` and `MovesTab.tsx` (menu icons: a Potion and a TM disc) are searchable like the Pokémon tab; a move opens a page that lists every Pokémon learning it; a Pokémon's moves (page, hover pop-up, PC middle panel) open that move. Still to do: the same two tabs for other games.
- [x] Choosing a place on the map draws that place's items on it at once.
- Browser-checked by script this round (a Chrome driven over the DevTools protocol; see `screenshot-layout-checks` in memory): the Pickup dialog (fits, rows link to the Items tab, TM named with its move), the Moves tab sort headings and the learner table, the hover pop-up (stays open when the mouse moves onto it; a move click opens the Moves tab), the "Yours" card, the home card without a team preview.
- [x] Ability words are in `tools/ability_words.py`; Pickup's and Honey Gather's tables, the one-hit KO list and pseudo-legendaries are read from the game (see `04-game-data.md`). Seen in a browser: the Pickup dialog, the Evolution panel, the trainer cards. Not yet seen: the non-combat ability toggle's text on a Pokémon that has one, and the other abilities' links (one-hit KO, drain).

- [x] **Items on the map: notes, picked up, shops on one screen.** Done: a note under items that need one ("Coupon 1: obtained from the Clown located between Poké Mart and Pokémon Center...", from Bulbapedia, 214 of 800 items, 46 of the 105 handed over); an item you have is greyed with a green check in the area list and the item page and is not drawn on the map; items on the ground tick themselves from the game's own flag, the rest by a tick box; every shop window fits one screen (columns, no scrolling at 1280 by 720).

- [x] Gift and egg Pokémon say how to get them (14 in Platinum, from Bulbapedia and a few by hand).
- [ ] **Gift Pokémon's held items.** A script gives a Pokémon with its own held item (`ScrCmd_GivePokemon`, third argument); the website shows none for gifts and eggs until the scripts are read.
