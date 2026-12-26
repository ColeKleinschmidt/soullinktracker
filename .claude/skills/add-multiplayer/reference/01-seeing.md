# Seeing each other: the camera, the line, the partner, the followers

All paths are under `web/src/emulator/` unless they say otherwise.

## 1. The view (`partner.ts` `readView`, table `position` + `overlay`)

- Chain: `base_pointer` → `+position.field_system` = FieldSystem. From it: `position.location` (map id), `position.avatar` → `position.map_object` (x, z, facing: 0 up, 1 down, 2 left, 3 right), `overlay.camera` → eye, target, up, field of view (sin, cos), aspect.
- `overlay.object_pos` is the player's exact position between tiles (fixed point); `avatar_state` is 0 walking, 1 bike, 2 surf.
- A tile is 16 world units. `project()` turns a world point into a screen pixel. Platinum's proof: a mark on all 29 objects of Jubilife fell on their feet, and the player on (128, 96).
- **Read the camera before running the frame**: the picture follows memory by one frame (`lagLab.test.ts`).
- **The player's place is the camera's target**, not their memory position (memory is a frame ahead on every other frame, which shows as jitter: `heroLockLab.test.ts`). When the camera is more than 0.6 tile away it is a cut-scene: use memory.
- Finding a new game's offsets: the decompilation's `FieldSystem`, `MapObject`, `PlayerAvatar` and camera structs, then the marks test.

## 2. The line (`room.ts`, `tracker/rooms.py`)

Nothing here is per game, except that the server limits a party message to Gen 4's size (`LOOK_HEX_MAX`).

- One WebSocket per page while a game is played; the sign-in decides who the partner is, another site's origin is refused, messages are size and rate limited, all in memory.
- The position is looked at every 33 ms and sent on change (at most every 45 ms, a heartbeat every 4 s), with the exact x/z, the page's clock and the frame number.
- The receiver plays it back 90 to 260 ms late, in between samples (`TimedTrack`), so walking, running, bike and Fast Forward look as they were and an uneven line does not stutter.
- No word for 12 s: the partner is gone. A dropped line is reopened.

## 3. Drawing over the game (`core.worker.ts` `drawOverlays`, `partnerFigure.ts`)

- **The partner's pictures** come from the player's file (`playerSprites.ts`, table `sprites`: Platinum's `mmodel.narc`, `pl_boy01c` / `pl_girl01c`; 32 pictures of 32×32: walk then run, four to a way). Idle is the third; half of each tile stands, half shows a step, feet alternating. Top-left is the feet's point minus (15, 27).
- **Hidden like a game object** (`occlusion.ts`, `layers.ts`; needs our core patch `emulator/patches/soullink-depth.patch`, which exports the 3D's depth and colour layer):
  - depth = a + b/w, fitted each frame from ground tiles; keep the last good fit (tall grass and trees hide the ground);
  - a person's picture is 13.3 units nearer than their feet, hiding margin 3.5 (measured on Platinum: **measure again** per game);
  - a pixel that differs from the 3D layer is the game's 2D (menu, message): draw nothing there;
  - the picture on show goes with the 3D of the frame before (`LayerKeeper`); without this walking "glitches".
- **Lit like the game** (`tint.ts`): the ratio of the screen to the player's own picture from the file, a few times a second, eased. No `sprites` table means no lighting.
- **Fades and warps:** follow the screen's fade; hide for 220 ms after a map change; nothing is drawn while the field is not running (battle, party screen).
- **Doors against borders:** `open_world.maps` lists the maps of the one outdoor grid (from the map pack's maps). Crossing between two of them is walking; any other change, or a jump over 3 tiles, is a warp.
- The shadow is the game's own shape, measured off the screen (`drawShadow`), and differs by facing.

## 4. Following Pokémon (`followerArt.ts`, `spriteBounds.ts`, `partner.ts` `Trail` / `followPlace`)

- Who follows: the first party Pokémon that can battle, read from memory every 250 ms so a swap shows at once.
- One tile back **on the path the owner walked**, at the owner's speed, with the path's height. It faces the way it last walked; it looks at you while you talk to it, and **answers with its own cry** (the game's recording, drawn from its sound archive: the sequence `SEQ_PV001` played with the bank of the species' number; `sdat.ts` `cry`, the table's `sounds.cry`; drawn a moment after the Pokémon is first seen so that no hitch is heard while talking; the menu's opening sound is not played for it) and **hops only by its mood** (`emotes.ts` `hopsFor`). In a screen fade (doors, the Start menu to the party screen) it is dimmed with the screen: while the picture is faded the cover test against the 3D layer has a slack that grows with the colour (`layers.ts`), since the faded colours come in steps of 8 and are off the ideal by up to 18.
- Through a door it is hidden until the owner has walked 0.4 tile, then stands in the doorway until they are a tile on. **Going into a door it takes the step after its owner and is gone into it** (the owner, 2026-12-18: "make the pokemon follow me through the door"; before, it stood alone in front of the door for half a second): the game hides the player's picture when they have stepped onto the door's tile (the HIDE bit, bit 9, of the player's map object's status word, MAP_OBJ_STATUS_HIDE: `overlay.object_status` / `object_hide` in the table, `View.hidden`; measured on Platinum: set the frame the step ends, about 45 frames before the map changes), and `followPlace` then walks the Pokémon the last tile in a walk's time (`Trail.hiddenFor`) and draws it no more. The other player's Pokémon does the same (the owner, 2026-12-26: "make Jeff's pokemon follow him through doors too"): the position line carries the bit as `hid` (0 or 1: `RoomPosition`, `rooms.py` `parse_message`/`position_message`, the relay in `server.py`; it also makes a same-place position count as new, so it is said at once), `TimedTrack` keeps it with each sample and plays it back with the walk (`PartnerMotion.hidden`), and the worker gives it to `partnerTrail.push` as it does `view.hidden` for the player's own.
- **The other player's height and the map-change tile** (the owner, 2026-12-26, in the Pokémon Center with Jeff on its stairs: "his sprite shoots up super high randomly after he goes up", "his kadabra sprite is clipping through the left side… same with the drop shadow"): (1) the game says tile 0, 0 for the moment a door or stair changes the map, and that was sent on as a place: the figure flashed far up the screen. A page now says nothing until there is a real tile, and the receiving page ignores a 0, 0 (an older page). (2) The partner was drawn at the *player's own* height (`view.height`), so on a ramp or stair it sank into the ground (the game's depth hid its feet and shadow) or floated. The line now carries the figure's height as `hy` (the game's units, 2 decimals; `RoomPosition`, `rooms.py`, `TimedTrack` plays it back with the walk, `PartnerMotion.height`), and the figure, its shadow and its Pokémon are drawn at it; an older page that says no height gets the player's own, as before. Not seen on a real stair yet: checked by unit tests only.
- **Three sheet shapes** in pokeemerald-expansion: six 32×32 pictures (most), eight 32×32 (21 species with their own right-facing pictures: never mirror those), six 64×64 (12 big species). Cut by the sheet's height (`sheetCut`, `followerFrame`); centre each on what is drawn (`frameCentres`).
- The species → folder table is `followerFolders.json` (`tools/make_follower_table.py`), national numbers 1 to 493.
- Talking: `followerTalk.ts` (what it says, by fondness, health, status, item, type, level, hour) and `emotes.ts`.
- Drawn only while the owner walks or runs (not bike or surf).
