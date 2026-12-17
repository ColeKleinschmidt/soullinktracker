# Meeting, our menus, and their party in the game's own screens

All paths are under `web/src/emulator/`.

## Meeting (`meet.ts`)

A while next to the partner and facing them (or on their tile), or a click on their figure. Only on the idle field: an A pressed in one of the game's own menus belongs to the game. The name plate shows the blue A badge when you can.

## Our menus (`inGameMenu.ts` decides, `ui.ts` draws, `useInGameMenu.ts` joins them)

- Drawn by the worker on the top screen in the game's pixels. While one is up the buttons go to the page and the game gets none; held buttons stay ours until let go.
- Every size and colour is **measured from the game's own screen** (Platinum: Start menu and a person's message box). For a new game, capture its menu and message box in the lab and measure; `ui.ts`'s constants are Platinum's and need to become per game.
- Read from the player's file: the font (`gameFont.ts`, table `font`; Gen 4: 16×16 glyphs, 2 bits a pixel; `tools/make_char_codes.py` for the letter codes), the Start menu's icons and cursor with their animations (`menuArt.ts`, table `menu_art`), party icons (`pokemonIcons.ts`, table `icons`).
- Sounds are made by us (`sfx.ts`): the game's own are played by its sound program, which the page cannot ask.

## Their party, shown by the game (`partyView.ts` `LookController`, `curtain.ts`)

The game's party and summary screens read the party out of memory. So: ask the partner's page for their party, write it over ours while those screens are up, put ours back.

The order, and why each step is there:

1. Their party arrives (1 count byte + 236 bytes each) and is checked whole (`checkParty`: size, checksums, species, battle half). The game's screens believe what they read.
2. The controller takes the keys, opens the Start menu and moves to POKéMON, **reading the picture** to find the cursor.
3. It writes the party **only after it has seen the cursor on POKéMON** (Save also stops the field, so "the field stopped" proves nothing), then presses A, and keeps the keys until it sees the party screen. Anything else: put back, close with B.
4. A on a Pokémon goes straight to its summary (the submenu is answered unseen; SUMMARY is its first entry). A is swallowed where the summary would reorder moves.
5. When the field is back for a few frames, **our party and our bag** are written back to the byte (the party screen's Item menu can change the bag).

While theirs is in memory (`swapped`): no tracker reading, no follower reading, no save state; loading a state ends the look first. **Anything new that copies or reads the game must respect `swapped`.**

The player sees only the game's screens: the driving happens behind a curtain that fades as the game does (to black in six steps, held until the next screen is steady), with the hidden frames run as fast as they go, silently.

**For a new game this is the most per-game code in the feature:** `readStartMenu`, `partyCursor`, `topIsBlack`, `bottomIsBlue`, `switchingMoves` and their colours and positions are Platinum's screens. Capture the new game's screens in the lab (`partyViewLab.test.ts`), measure, and move these behind a per-game spec; do not edit Platinum's numbers in place.
