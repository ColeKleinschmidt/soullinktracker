# Meeting, our menus, and their party in the game's own screens

All paths are under `web/src/emulator/`.

## Meeting (`meet.ts`)

A while next to the partner and facing them (or on their tile), or a click on their figure. Only on the idle field: an A pressed in one of the game's own menus belongs to the game. The name plate shows the blue A badge when you can.

## Our menus (`inGameMenu.ts` decides, `ui.ts` draws, `useInGameMenu.ts` joins them)

- Drawn by the worker on the top screen in the game's pixels. While one is up the buttons go to the page and the game gets none; held buttons stay ours until let go.
- Every size and colour is **measured from the game's own screen** (Platinum: Start menu and a person's message box). For a new game, capture its menu and message box in the lab and measure; `ui.ts`'s constants are Platinum's and need to become per game.
- Read from the player's file: the font (`gameFont.ts`, table `font`; Gen 4: 16×16 glyphs, 2 bits a pixel; `tools/make_char_codes.py` for the letter codes), the Start menu's icons and cursor with their animations (`menuArt.ts`, table `menu_art`), party icons (`pokemonIcons.ts`, table `icons`).
- Sounds are the game's own, drawn by us from its sound archive (`sdat.ts`, table `sounds`; owner, 2026-12-18: "the sound effects you are using for them are not from in-game"): the game's sound program plays them itself and the page cannot ask it, so `sdat.ts` reads the SDAT in the game file (sequences, banks, waves), steps through a sequence as the game's sound program does (192 steps a second, tempo ticks, notes, volume and bend, attack/decay/release, the IMA-ADPCM waves, the noise machine) and draws it into samples that `sfx.ts` mixes in. Which sequence is which sound is in the table (Platinum: open the Start menu `SEQ_SE_DP_WIN_OPEN`, move the cursor `SEQ_SE_DP_SELECT78`, choose and go back `SEQ_SE_DP_SELECT`, which the decompilation calls SE_CONFIRM; the names are in the archive's own name block, so a new game's table is names, not numbers). It was checked against the real game: run the headless core from the same state with and without the button pressed, subtract the two recordings, and lay the sequence's drawing over what is left (`sdatLab.test.ts`; the opening sound and the cursor agree to about half a decibel, the choose sound to about two, which comes from notes of one pitch overlapping). Found that way, not in the documentation: a note follows its track's volume and bend only while the key is held; and a note fades about 0.8 times as slowly as the archive's number says. A game without the table gets short tones (`sfx.ts` `render`).

## Their party, shown by the game (`partyView.ts` `LookController`, `curtain.ts`)

The game's party and summary screens read the party out of memory. So: ask the partner's page for their party, write it over ours while those screens are up, put ours back.

The order, and why each step is there:

1. Their party arrives (1 count byte + 236 bytes each) and is checked whole (`checkParty`: size, checksums, species, battle half). The game's screens believe what they read.
2. The controller takes the keys, opens the Start menu and moves to POKéMON, **reading the picture** to find the cursor.
3. It writes the party **only after it has seen the cursor on POKéMON** (Save also stops the field, so "the field stopped" proves nothing), then presses A, and keeps the keys until it sees the party screen. Anything else: put back, close with B.
4. A on a Pokémon goes straight to its summary (the submenu is answered unseen; SUMMARY is its first entry). A is swallowed where the summary would reorder moves.
5. When the field is back for a few frames, **our party and our bag** are written back to the byte (the party screen's Item menu can change the bag).

While theirs is in memory (`swapped`): no tracker reading, no follower reading, no save state; loading a state ends the look first. **Anything new that copies or reads the game must respect `swapped`.**

The player sees only the game's screens: the driving happens behind a curtain that fades as the game does (to black in six steps, held until the next screen is steady), with the hidden frames run as fast as they go. The game's sound goes down over the same 200 ms and comes back over it (`audioFade.ts`; a hard cut was heard as a click, "the audio freezes for a bit and gets a bit distorted", owner 2026-12-18), and while the curtain is black the speakers get silence for the time that really passed. The submenu (SWITCH, SUMMARY, ITEM, CANCEL) is kept from the player from its first drawn frame: its list is on the screen two frames before its dialog box, so hiding waits for the list alone (`submenuShowing`), and only answering it waits for the whole of it (`submenuOpen`); the lab's `seen` list uses the strict check.

**For a new game this is the most per-game code in the feature:** `readStartMenu`, `partyCursor`, `topIsBlack`, `bottomIsBlue`, `switchingMoves` and their colours and positions are Platinum's screens. Capture the new game's screens in the lab (`partyViewLab.test.ts`), measure, and move these behind a per-game spec; do not edit Platinum's numbers in place.
