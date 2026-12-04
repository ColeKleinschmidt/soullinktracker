# To do

## Main next task

- [ ] **Make the Lua script not break DeSmuME's speed-up button.** With the script loaded, the emulator's fast-forward button barely works. Find what in the script (its per-frame work, how often it reads memory or writes files, or how it registers its callbacks) caps the speed, and fix it without losing data or adding lag. Test with the speed-up held down in a real game.
  - Step 1 written, untested in DeSmuME: `lua/soullink_reader.lua` now uses `emu.registerafter` (no `frameadvance` loop) and reads the PC one box per frame. Needs a real test with speed-up held; if it still misbehaves, do step 2 (read memory from outside).
  - Research done (docs/RESEARCH_SPEEDUP_AND_LINKCABLE.md): `emu.frameadvance()` in DeSmuME runs the frame loop inside the script and DeSmuME's maintainer says any Lua slows fast-forward (issue #861). Plan: first switch to `emu.registerafter` with the PC read spread over many frames and chunked byte conversion; if that is not enough, read the emulator's RAM from outside DeSmuME (no Lua).
  - Link Cable (linkcable.app) already offers shared-world play and its own Soul Link in a browser; see the same doc for what combining with it could and couldn't mean.

## Requested features

- [ ] **Level caps, set automatically.** Import each game's gym and Elite Four caps and move to the next one as badges are earned.
  - Needs badges read from game memory. The Lua script already copies the trainer block that likely holds them; check against a real save.
  - ROM hacks need their own cap lists: allow importing one.
  - Today the cap is typed in by hand on the Rules page.
- [ ] **Trainers tab, and the level cap at the top of the party screen.** Shown when the level cap rule is on.
  - Done: the reader sends the game's event flags and the tracker stores each player's beaten trainer numbers (`defeated`: flag 1360 + trainer number, found with `lua/save_dump.lua` and confirmed on two fights). Check it on a few more trainers, including a gym leader.
  - Next: read every trainer's party and levels from the game file into the map pack, keep an ordered milestone list per game (gym leaders, Elite Four, champion; hacks bring their own), and show the next unbeaten milestone's highest level as the cap.
  - The tab lists trainers with their parties, so nobody looks them up elsewhere.
- [ ] **ROM hack support for types.** Use the hack's own species data (for example, Clefairy as Fairy).
  - Types, moves, abilities, base stats and the type chart need a per-game data set chosen by the run, with a way to import one.
  - Team Builder currently uses the Generation 4 chart with no Fairy type.
- [ ] **DeSmuME mode.** A narrow layout that sits at the side of the screen next to the emulator.
  - Start from the mini window. A browser Picture-in-Picture window can stay on top, but may not appear over exclusive fullscreen.
  - Must not cause lag in other games.
- [ ] **In-depth encounter map.** Started: the game's overworld drawn from a map pack, zoom and drag, areas, wild tables (grass by time, swarm, radar, surf, rods), search, filters and a Missed button.
  - Map packs are built once per game version with `tools/build_map_pack.py` and shared by everyone. Next: let the first player of an unknown hack build its pack in their browser (without uploading the ROM), and decide who may publish packs.
  - Match a player's game to its pack by fingerprint (Renegade Platinum shares vanilla's game code).
  - Views inside caves and buildings; better building shapes and terrain art.
  - Gifts, statics, trades, honey trees, Great Marsh and Trophy Garden dailies, Feebas.
  - Live "you are here" markers, and detecting missed encounters automatically.
  - HeartGold, SoulSilver, Black, White and their sequels.
- [ ] **PC: look at a Pokémon's stats without linking.** Selecting a Pokémon in the PC now starts linking it, so its stats can't be read. Give it a way to open the stats, and keep linking as a separate action.
- [ ] **Map fixes asked for, not started.**
  - Cave entrances on the map have a strange black border: redraw them to blend with the ground around them.
  - Solaceon still shows as underwater, and so does the Valor Lakefront area: the water rule is catching land there.
  - Several markers for one area, such as Mt. Coronet, which has many entrances: let an area hold more than one marker, in the map editor and in the "show on the map" buttons.
  - Items on the map. Started: the 324 items lying on the ground are read from the game (item balls: the object's script picks one of the short item scripts), shown as pictures on the map once zoomed in, each kind on its own switch (items, Poké Balls, TMs, HMs, berries, key items), and listed in an area's "Items here". Live data needs `tools/update_trainers.py ... --database soullink` run once.
    - Hidden items: their 260 spots now show on the map (Hidden kind, an Itemfinder picture) but which item each holds is still unknown. The 262 spots are in the map data (BG events of type 2, script 8000+n, so n picks the item), but the item table isn't found. Searched arm9 and all 122 overlays for tables of (item, amount) entries (strides 3 to 8) with no match; the only tables that turned up were berries (overlay 57) and unrelated data. Scripts 8000+ aren't in scr_seq (file 405 is empty), so the game must read a built-in table, probably in a different layout (or the amount is stored apart from the item). Next idea: find the code that reads script ids 8000+ and follow its table pointer.
    - Not done: hidden items (see above), berry patches, items people give you, items in shops, and items inside caves and buildings have no spot on the overworld (they only show in the area's list).
    - Also: mark an item as taken (by hand or from the bag), and give items inside buildings their own spot.
- [ ] **Map editor follow-ups** (see [docs/MAP_EDITOR.md](docs/MAP_EDITOR.md)). It is built but has not been tried in a browser yet.
  - Carry edits across a pack rebuild instead of redoing them.
  - Edit areas and markers (their places, names) as well as pictures.
  - Add squares where the pack has none, and edit a game's own tile sheet source.
  - Tested only by hand so far; add automated checks for the document logic (undo, fill, copy).
- [ ] **Revisit the map and make it perfect.** A full pass over the Platinum map pack, then the same bar for every new game.
  - Check every area's marker sits on its entrance or the middle of its ground (Oreburgh Gate's door is unconfirmed).
  - Leftover small water slivers beside the Coronet rock; the Great Marsh sits in the sea behind Pastoria's gate and borrows water from three named squares.
  - Lakes and ponds were changed to draw over the game's sea texture: compare them with the game.
  - Clouds around Spear Pillar and the copied forest trees are stand-ins for what the game draws.
  - Tall-grass patches and other scenery that is not in the texture sets.
  - Views inside caves and buildings.

- [ ] **Any region must work.** Make the live reader find the save by its structure instead of a US memory address, and test it in DeSmuME (including for lag).

## Friendlier sign-in, invites and setup

Found by reading the code, not yet built:

- [ ] **Reconnecting the game folder on every visit.** The folder is remembered, but Chrome drops its read permission when the page reloads, so a click is needed each time.
  - Tell players to choose "Allow on every visit" in Chrome's prompt (Chrome 122+), and say so in the Reconnect prompt.
  - Make the reconnect one obvious button, shown the moment the page opens, not buried in the Run page.
  - Consider the app being installable (PWA), and a helper that doesn't need the browser to read the folder.
- [ ] **Discord sign-in after logging out.** The 30-day session cookie already keeps people signed in. After a log out Discord shows its approval screen again. Ask Discord to skip it for people who already approved (`prompt=none`), falling back to the normal screen.
  - Keep people signed in longer, and extend the session while they use the site.
  - Say what logging out does, and offer "log out of this device" separately from switching account.
- [ ] **Inviting a partner.** Replace the typed invite code with a link to send (and a code as a fallback), and show who has joined and whether their game is connected.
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

## Supporting other games and ROM hacks

The new screens read everything game-specific from one profile per game
([web/src/preview/games.ts](web/src/preview/games.ts)): type chart, PC size, logo, map and sprites.
Still tied to Platinum:

- [ ] Reader addresses and game check: `lua/soullink_reader.lua` and `tracker/platinum.py` only accept US Platinum. Choose them by game code.
- [ ] Pokémon decoding: `tracker/pk4.py` is Generation 4. Black, White and their sequels need their own decoder (different party size, PC layout and encryption details; check against real saves).
- [ ] Game data: one data file per game instead of `tracker/data/gen4.json`, which a hack can override (species types, stats, moves, abilities).
- [ ] Rules in code: Team Builder's ability effects, full HP formula and the Generation 4 move categories need to come from the game's data.
- [ ] Type labels and colors: add art for types Platinum lacks, such as Fairy.
- [ ] Black/White and Black 2/White 2 profiles: 24 boxes, their own chart, logo and map.

## Making the new design real

The design preview runs on a mock database. None of this is on the live site yet.

- [ ] Review and approve the design, then replace the live site's screens with it.
- [ ] Run switching: the live site allows one run per player.
- [ ] Automatic linking: call `same_place_pairs` (tracker/links.py) when new game data arrives, and remember pairs a player unlinked.
- [ ] Falls: mark pairs automatically when new game data arrives (`who_fell_first` in tracker/links.py), with the Memorial undo.
- [ ] Save run rules and memorial records.
- [ ] Ask for the rules when a run is created, and link nothing until they are agreed.
- [ ] Deploy the tracker's new data: friendship, move types and categories, and full HP for boxed Pokémon.
- [ ] Check friendship and boxed HP against a real game.
- [ ] Decide whether to ship the official game logo on the public site (it's Nintendo's trademark).

## Earlier open items

- [ ] Measure what causes lag while another game is running.
- [ ] Limit the database login to what the site needs.
- [ ] Confirm the old database password that was in the code is disabled.
- [ ] Storage limits for each account.
