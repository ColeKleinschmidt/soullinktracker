# Phase 8: trainers, key battles, level caps and defeated flags

Goal: the Trainers screen lists every trainer with their team (moves, items, abilities) and where they stand; the key trainers (the ones the story will not let you past) are in story order; the level cap follows the next unbeaten key trainer; beating a trainer in the game marks them beaten on the site.

## Reading trainers: `read_trainers()` in `tools/build_map_pack.py`

### Files (Gen 4)

- `poketool/trainer/trdata.narc`: one 20-byte record per trainer (Platinum: 928). Used fields: byte 0 flags (bit 0: the party lists moves; bit 1: the party lists held items), byte 1 trainer class, byte 3 party size. (Check the rest against the decompilation's trainer struct: items the trainer uses, AI flags, double battle flag.)
- `poketool/trainer/trpoke.narc`: one file per trainer, `party size` entries of equal size (the size depends on the flags). Each entry: byte 0 difficulty (IVs), byte 1 high nibble the ability slot, u16 level at +2, u16 species at +4 (low 10 bits; the form is in the high bits), then the held item (u16) if flag bit 1, then four moves (u16 each) if flag bit 0.
- When moves are not listed, the Pokémon has the last four moves it learns by its level (`learned_moves` from `wotbl.narc`).
- The ability is the species' ability in the slot the entry names (personal bytes 22 and 23); when no slot is named (vanilla Platinum names none), the personality value decides, which always gives the first ability (see "Natures and abilities" below).
- Trainer class names and trainer names come from message banks found by content (phase 1): classes contain "Lass" and "Youngster"; names have exactly as many lines as `trdata.narc` has files and contain "Roark".
- Class pictures: `poketool/trgra/trfgra.narc`, five files per class (tiles `RGCN`, palette `RLCN`, cells `RECN`, animations `RNAN`, and a fifth `RGCN` of 6448 bytes, the same for every class: an 80 x 80 picture in the scrambled form a Pokémon's front picture has, so it decodes with the same forward key as `pokemon_front` (the "noise" of 2026-12-02 was this file read unscrambled); a second 80 x 80 frame follows it, which is empty for most classes and a second pose for a few; where the game shows it is not known, and nothing here uses it); `tools/nds_sprites.py` assembles them into a battle sprite and a head icon, saved as `trainers/<class>.png` and `-icon.png` in the pack's pictures.
- **Intros** (2026-12-29; the animation is in the NANR, which the first attempt never read). 25 classes (the rival, the leaders, the Elite Four, the champion, Cyrus, and a few more; Team Galactic's commanders stand still) have more than one cell in the cell file and a larger tile file (3248 bytes is one picture; up to 35248 bytes is a dozen cells). The animation file's first animation is one cell held forever (the pose they rest in); its second plays once (kind 1) as a list of [cell, sixtieths of a second]. Layout: `KNBA` body = u16 sequences, u16 frames, u32 sequence offset, u32 frame offset, u32 frame-data offset; a sequence is `<HHHHII` (frames, 3 unread words, kind, first frame's offset into the frame array); a frame is `<IHH` (offset into the frame data, length, 0xBEEF); frame data begins with the u16 cell number. A cell's objects can be turned left-right and top-bottom (attribute 1 bits 12 and 13) and name a palette row (attribute 2 bits 12 to 15), which the first-cell reader ignores. `nds_sprites.class_animation` returns one sheet of every cell (same size, trimmed to what any draws) and `{n, w, h, rest, play, v}` (`rest` is the intro's last cell, which the picture stays on: the first animation's idle cell differs from it for 20 of the 25; `v` hashes the sheet for its address); `build_map_pack.trainer_animations` puts the facts in `pack.trainers.anims` (by the game's class number) and the sheets in the pack's pictures as `trainers/<class>-anim.png`. `update_trainers.py` writes both without a full build. The page plays it in `web/src/preview/TrainerIntro.tsx`.

### Where each trainer stands

A trainer on the map is a person whose script is 3000 + the trainer number (field 3 of the person record is 1 for trainers). The builder records the area of every such person. Some trainers appear in several areas (rematch copies, double spots); those go to `docs/trainer-review.md`.

### Key trainers (Platinum's hand-made tables)

**What counts as a key trainer (owner's rule): a fight you are forced to take part in to progress the story, whether or not you have to win it.** The first Barry fight is the example: losing it is allowed (you black out and the story goes on), but you cannot skip it, so it is a key trainer. Fights you can walk away from, rematches, post-game fights, and fights where the rival is your partner (Spear Pillar and Fight Area multi battles) are not.

The story's blocking battles are found by class: `KEY_CLASSES` (Leader, Elite Four, Champion, Commander, Galactic Boss). Trainer numbers from `FIRST_REMATCH` (850) up are rematches and post-game, except those in `EXTRA_KEY_IDS` (913, Cyrus's first battle). Many key battles start from scripts, not from a person standing on the map, so their place is given by hand: `SCRIPTED_PLACES` (trainer number to place) and `KEY_PLACES` (gym leader or Elite Four name to place). `DOUBLE_BATTLES` (first trainer to partner) merges tag battles into one sheet. `PLACE_LABELS` gives long names. `EXTRA_MARKERS` adds map markers for gyms and the like (placed beside the town, nudged by pixels).

**Milestones** (the key trainers in story order) are sorted by their strongest Pokémon's level, then number. This was right for Platinum; check it for each game, and if the order is wrong, add an explicit order table rather than adjusting levels.

**Rivals (decided: the story-blocking fights are key trainers).** Platinum's rival (Barry by default; the player can rename him, the trainer-name text holds a placeholder "Cedric", so the builder names him `RIVAL_NAME`) is trainer class 63, named "Rival" in the pack. Each of his fights comes in **three versions**, one per starter he may have (Turtwig's line, Chimchar's, Piplup's, in that order); the game gives him the starter that beats the player's. `RIVAL_FIGHTS` in `build_map_pack.py` lists, by place, the three trainer numbers of each fight that blocks the story: Route 201 (850 to 852, Lv 5, one Pokémon), Route 203 (247 to 249), Route 209 (470 to 472), Pastoria City (473 to 475), Canalave City (476 to 478), the Pokémon League (479 to 481, before Victory Road and the Elite Four). Only the first number of each is a milestone; the pack's `trainers.variants` maps it to all three. The app shows the version the player will meet (`versionFor` in `trainerLinks.ts`: Barry's starter is the one after the player's in the list) and treats the fight as beaten when any version's flag is set (`beatenWith`). Rematches and post-game fights (the Fight Area 607, 619, 620, 923 to 925; the Survival Area 837 to 842, 871 to 873) block nothing and are not key trainers.
  - **His name is the player's:** the game asks the player to name their rival and keeps it in the save (Platinum: `save + 0x27E8`, 16 bytes of 8 two-byte characters, from PKHeX's `SAV4Pt`). The reader sends it as `rival`, the server stores it with the save, and the app shows it in place of the default `RIVAL_NAME` through `withRival` / `useRivalPack`. A reader older than this sends no name and the default shows. Find each game's rival name offset in PKHeX's save class (`RivalName`).
  - How the places were found: a script starts a trainer battle with the opcode `e5 00 <trainer u16>`; `rom_probe.py ROM find e500<number as little-endian hex>` finds the script file, and the file's number is a map header's field 3, which names the place. Route 201's fight uses another command, so its place is set from a walkthrough.
  - **Confirmed by [Bulbapedia's list of Barry's Platinum teams](https://bulbapedia.bulbagarden.net/wiki/Barry_(game)/Platinum)**: its "first" to "sixth" battles are exactly Route 201, 203, 209, Pastoria City, Canalave City and the Pokémon League (plus a multi battle at Spear Pillar and one at the Fight Area, and weekend battles at the Survival Area, none of which block). It says of the first battle "winning this battle is not mandatory": you black out if you lose but the story continues. The owner's rule is that it is still a key trainer, since the fight itself is mandatory. Because losing is allowed, **the defeated flag may never be set**. `beatenWith` in `trainerLinks.ts` therefore counts a rival fight as done once any later key trainer is beaten, so the level cap never sticks on it. It does not say whether the others can be lost; assume the same.
  - Not checked in the game: that each of the six is unskippable (forced). They are scripted fights on the story path.
  - Each new game needs its own `RIVAL_FIGHTS` equivalent (HeartGold/SoulSilver's Silver, Black/White's Cheren and Bel). Decide the list with the owner.

For a new game: make a per-game version of each table above (classes such as "Rocket Executive" for HeartGold/SoulSilver, "Team Plasma" and the Seven Sages for Black/White), and keep each entry commented with who it is.

## Natures and abilities of trainer Pokémon (Generation 4: not random)

A trainer's Pokémon do not roll a nature. The game works out the personality value (`TrainerData_BuildParty` in the decompilation) and the nature is that value modulo 25: seed the game's random number generator (`seed = seed * 0x41C64E6D + 0x6073`) with the Pokémon's **difficulty byte (the first byte of its party entry) + level + species + the trainer's number**, step it once for **each number of the trainer's class** (taking the top 16 bits of the seed each time; with class 0 the first sum itself), shift that up a byte and add **120 for a female trainer class or 136 for any other** (`trainer_personality()` in `tools/build_map_pack.py`). The class genders are a one-byte-per-class table in the main program (`class_genders()`, found by how it starts; Platinum EU 0xF0714, all 105 entries equal to the decompilation's). The ability follows the same value: an even value (always, since both 120 and 136 are even) gives the Pokémon its **first ability**, unless a hack names a slot in the high half of the party entry's second byte. The pack stores the nature number as the sixth value of each trainer Pokémon, and the abilities of every trainer Pokémon. Verified against the decompilation's code, not yet against a live fight: check one fight in the game (the opponent's summary shows nature and ability) when a game is added or a hack changes its battle code.

## Defeated flags (from the save)

Each trainer has a "defeated" event flag. In Platinum it is flag 1360 + the trainer number (`TRAINER_FLAG_BASE`), in the save's event flags at save + 0xFEC, 286 bytes (2288 flags). The reader copies those bytes (phase 2), `tracker/platinum.py` `defeated_trainers()` turns them into trainer numbers, and the screens use them.

Find the base for a new game the way Platinum's was found: dump the save before and after beating one trainer (`lua/save_dump.lua`, `tools/request_dump.py before`, beat them, `tools/request_dump.py after`), run `tools/diff_save_dumps.py before.bin after.bin`, and the flipped bit is that trainer's flag. One more trainer confirms the base. The decompilation's flag constants (`FLAG_TRAINER_...` or the trainer flag macro) give it directly if available.

## Remembering the winning party

When a snapshot shows trainer flags that were not set in the previous reading, `TrackerService._apply` in `tracker/service.py` keeps the party as it is at that moment (`beaten_with`, a map from trainer number to a short list: key, species, nickname, level, shiny, egg, gender, form, types, held item, ability, nature, hp, moves) in the save's document. Never on a player's first reading (that only shows what was beaten before the tracker came), so old fights have no record. The run view sends it as `beaten_with` for each player; the Trainers screen shows it with `Victory.tsx`. For a fight with versions the record is under the version fought, and `wonWith` in `trainerLinks.ts` finds it from any version. Each player's own record is kept with their own save, so a partner's team is whatever they had when they won.

## The rival's name for each player

Each player names their own rival, and the app shows each player the name from their own save (`state.players.mine.rival`); the partner's name for their rival is never shown on your screen. A player whose reader does not send it sees the default.

## Level caps

`web/src/preview/levelCap.tsx`: the cap is the highest level of the next key trainer you have not beaten (`nextBigTrainer` walks `milestones` and skips defeated ones). With `rules.levelCapAuto` off there is no cap. Nothing here is game-specific, as long as the pack's `milestones` and the save's defeated flags are right.

## Teams shown

`trainers.names` in the pack holds, for the moves, items and abilities used, their names, and for moves their type, category and power (from the game data). The Trainers screen (`web/src/preview/Trainers.tsx`) and `TrainerParts.tsx` show them; the Elite Four and Champion get special banners (`isTop`).

## Checking

1. Every gym leader, Elite Four member and the champion: team, levels, moves, items and abilities against Bulbapedia (or the hack's trainer docs).
2. `milestones` in story order.
3. Read `docs/trainer-review.md` and fix or confirm each flagged place.
4. In the game, beat one trainer and check the site marks them beaten and, for a key trainer, moves the cap.

## Gate

Key trainers' teams match the oracle, milestones are in story order, defeated flags verified in game, the review list is empty or every entry is explained in the notes.
