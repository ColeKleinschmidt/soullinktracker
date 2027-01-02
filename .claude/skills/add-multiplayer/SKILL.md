---
name: add-multiplayer
description: Make playing together inside the game work for any DS game or ROM hack - the partner drawn in your game, following Pokemon, meeting, looking at each other's party in the game's own screens, trading and trade evolution, the in-game menus - the way it was built and proved on Platinum. Use when adding or changing any of these for any game, when a new game or hack reaches multiplayer, or when an in-game feature is off, misplaced, laggy or broken.
---

# Playing together in the game

What a player gets: their partner walking about in their own game, a Pokémon following each of them, pressing A beside the partner for a menu that looks like the game's, the partner's party in the game's own screens, and trading with the game's own save, animation and evolution. Built and proved on Platinum (US); this skill is how to have it on every other game.

The one idea: **our page runs the game, so it can read and write the game's memory.** Everything is one of three things:

1. **Drawn over the picture** (partner, followers, name plate, our menus). Nothing is written; a save cannot be harmed.
2. **The game's own screen, fed borrowed data** (their party, an offer's summary, the trade animation). Written for a moment, put back to the byte.
3. **A write into the save** (the trade itself). Checked whole before the first byte.

Needs first: the game boots in our browser core and the reader finds its save and position there (`add-game` phase 2).

## Rules that hold for every game

- **Never add an object to the game.** The game writes every object in use into the player's save.
- **Never call game code at a moment of our choosing.** The overworld has no safe idle point (measured). To make the game do something, press its buttons or point one of its own field tasks at data.
- **No lag** (the owner's first rule). Only drawing happens per shown frame; everything else is on a timer. Watch `Stats.cost`.
- **Every write goes through `ownReader`** (null when the lock below is off), and a write to the save waits for `fieldIdle()`.
- **The partner's data is never trusted**: the server checks it, then the receiving page checks it again before writing.
- **Our own code**, from the public decompilations (pret), not from Link Cable's page code.
- **Never ship the game's art.** It is read from the player's own file while they play; following Pokémon are loaded from pokeemerald-expansion (credited on the site's legal page) and not stored. The owner's exceptions, each asked for by them: the start page's Home picture is a frame of the game (`tools/landing_shots.mjs --rom --state`, a made-up player), and the supported games are their box covers.
- Never write "Platinum only" in the interface.

## What the owner has decided (applies to every game)

- Interacting happens **in the game**, never in an app dialog, and looks like the game: its real font, icons, box shapes and fades. Measure the real screen; do not imitate from memory.
- Their party opens **straight to the party screen**, and nothing of theirs can be moved or changed.
- **Trading is exactly the game's own**, trade evolution included. On by default; a run's rules can switch it off. One owner override (2026-12-27): a Pokémon can also be given **from a PC box** (the game's own trades are party-only); see `reference/03-trading.md`.
- Their party and the trade menu open **from anywhere** on the idle field (key T, or the link button in the strip), not only beside them.
- The partner is seen **with no lag and no collision**; a run has **up to 2 players**; speed-up keeps working for both.
- Following Pokémon behave as in **HeartGold/SoulSilver**: one tile back on the owner's path, turning only when walking, looking at you when talked to. Talking to one is lively (twelve bubbles and movements, never the same twice running) and has the game's lock: the player is held, the words come out a letter at a time, nothing closes them before 1.2 s, no spamming.
- **Everything measured on a game's screens, windows or sprites is in its table, never in the code** (the owner, 2026-12-27: "all things should be on a per game spec and be dynamic, nothing hardcoded to one game"): the `look`, `ui`, `figure` and `features` blocks. Only the DS's own facts (two 256 by 192 screens, 60 frames a second, memory at 0x02000000) and the Generation 4 Pokémon format are in code.
- The game's own party screen shows the **level cap** and its summary the **link** (the Pokémon this one is linked with), as plates over the bottom screen; the partner's Pokémon show yours.
- The action-button badge is **blue**. No real DS wireless. Battles were asked for on 2026-12-27 ("battling with your soul link partner like jeff"): the plan's Phase 4, built step by step behind a feasibility check; defaults: single battle, levels as they are, no experience, nothing kept or written to the save, nothing in it counts in the run; fast text and the battle scene off by default (owner, 2026-12-27), set in the battle's own Options copy, never the player's saved options. The page's side is `web/src/emulator/battleScene.ts` (the game's own trainer-battle task pointed at data, the partner's side given the link battle's clients, their words written into the battle's message ring; proved with two real games side by side in `battleSceneLab.test.ts`); the plan's Phase 4 has every address, the rule that the battle type keeps its FRONTIER bit (never clear it: it skips disobedience and the bag), the numbering of menus per player, and what each lab proof found. A game gets battles by a `battle` block in its table, behind the program lock. **The turn clock (owner, 2026-12-28: "add the per-turn timer and make sure the players can see the timer"):** a turn gives each player 60 s (`TURN_MS` in `web/src/emulator/battleClock.ts`, one number) to choose, counted from the game's first question to them and **not from each menu**, the guest's 60 s first and the host's after (measured in the lab: on the host's page the game asks the host either together with the guest or only once the guest has chosen, on the guest's page always together, so a clock started by what a page sees would start the host's earlier on the guest's page than on the host's own and one page would call off a player whose own page had not begun counting) (going FIGHT, B, FIGHT, B is still choosing: only a final answer, a move or a Pokémon to send out, stops a side's clock; a faint's replacement is a turn for the one side asked); it runs on each page from its own scene's `asked`/`decided` events in wall time (Fast Forward and a paused game do not change it; a worker timer looks once a second, never the frame loop), a player's own page calls the battle off at 0 and the partner's page 5 s later for a side that has not (so a page that is paused or changed cannot hold the other), with a code (`turn:<battler>`) that each page words for itself ("You took too long to choose..." / "{partner} took too long..."), and the game is put back as for any call-off; running out is **a call-off, not a loss** (nothing counts in the run either way). It is **drawn in the game** on the top screen's top right in the look of the level-cap plate (`drawClock` in `ui.ts`, `clock_top` and `clock_inset` in the table's `ui.plates`): "Your move 0:45" while the player is choosing, "Jeff's move 0:37" while they are waited for. The server's 150 s idle call-off stays as the backstop. **The server and the page (2026-12-27):** `tracker/battles.py` (`BattleDesk`: challenge, accept, one `start` to both, answers relayed by menu number, hashes compared, abort for both) and the rule `partnerBattles`; in the page the partner's menu has **TRADE, PARTY, BATTLE, CANCEL** (BATTLE reads "BATTLE !" while their challenge waits, and the menu opens by itself on a challenge when the game is free), each player's party is made like the PC makes it (`battleParty.ts`: full health, PP full, no Eggs), what comes from the other page is checked whole before the game gets it, a snapshot is taken before the scene begins and **put back if it fails or the site calls it off before the result**, steps are never queued (a lost word means the battle cannot go on), and a state can be neither kept, loaded nor undone from the start until the game is back on the field. `tools/two_player/battle_check.mjs full|abort` is the two-browser gate for it. Open: the icon of BATTLE is TRADE's (the game has none), and a data-file fingerprint exchange.
- **The partner's notice** (owner, 2026-12-28: "please do the notification tabs now and make them look exactly like they would belong in the game"): when the partner is waiting on the player (a battle challenge that has come, an offer of theirs that the player's own offer does not meet) the game draws a tab on the top screen's top right in the link plate's look with the menu's own TRADE or BATTLE icon, "Jeff wants to battle!" / "Jeff offers a trade!" and the key as the second line ("Press T to answer"), drawn only while the game is free (never over its Start menu, party screen or a battle: it slides in when the game becomes free), rings once at arrival with the game's own sound and, in a background page, says it in the browser tab's title. The pure part is `web/src/emulator/partnerNotice.ts` (`noticeFor`, `NoticeTab`: what, when, the slide and the ring gap) and `titleAlert.ts`; `useInGameMenu.ts` works the notice out from the controllers (so a challenge or offer needs no menu open: both arrive on the live line), tells the worker (`session.setNotice`, message `notice`), and drops it once the menu has been opened for it (every notice seen is remembered, so one does not come back after another has come and gone); the worker draws it with `drawNotice` (`ui.ts`) after the menus and plates, reads whether the field is free on the screen watch's timer (only while a notice is waiting) and never draws at a frame what it does not need to. Numbers: `ui.plates.notice_top`/`notice_inset` and the sound `sounds.sequences.notice` in the table. Proved on the two-player rig (`battle_check.mjs notice`, `noticetrade`: Jeff's game busy with its own Start menu, Ash challenges or offers; no tab over the Start menu while it is open, the tab comes in when it is closed, the key opens the menu on it and the tab goes; a challenge does not open the menu while busy, an offer never does; the tab's presence is asserted by a pixel test, the look by pictures). Not done: the sound heard by the owner.

Record new decisions here and in `add-game`'s `11-ui-conventions.md`.

## The lock: on only for programs that were checked

A hack keeps its base game's four-letter code but may keep everything somewhere else. So the in-game features are on only when the fingerprint of the game's **program** (both processors' code, the overlay tables, every overlay; not the data files) is listed under `programs.checked` in `tools/data/reader_<game>.json`. Code: `web/src/emulator/rom.ts` (`programPrint`), `core.worker.ts` `load` (`together`). Get a file's fingerprint with `.venv/Scripts/python -X utf8 tools/rom_probe.py ROM program`.

- Any other file is still played and tracked; nothing is drawn or written, and the page says so. Such a player still joins the live room (the tracker's map needs their position), so a partner on a checked file sees their figure but cannot see their party or trade with them.
- A copy that differs only in data (words, maps, a data-only randomizer, a trimmed dump) keeps the features. A hack or randomizer that patches the program is refused until checked.
- **Add a fingerprint last**, after every piece below passes on that file.

## The pieces, in order

| # | Piece | Table block in `reader_<game>.json` | Reference | Gate |
|---|---|---|---|---|
| 1 | The camera and the view | `position`, `overlay` | [01-seeing.md](reference/01-seeing.md) | A mark drawn on every person of a town lands on their feet |
| 2 | The partner over the line and on screen | `sprites`, `figure`, `open_world` | 01 | Two browsers: walk, run, doors, map borders; hidden behind trees and menus |
| 3 | Following Pokémon | none (art by species number) | 01 | Follows exactly, in and out of doors, a big one and an asymmetric one |
| 4 | Our menus and meeting | `font`, `menu_art`, `icons`, `sounds` | [02-menus-and-party.md](reference/02-menus-and-party.md) | Side by side with the game's own menu |
| 5 | Their party in the game's screens | `trade.field_task`, `trade.field_running_map` | 02 | Every summary page; own party and bag byte-identical after |
| 6 | The trade write | `trade`, `scene.pokedex` | [03-trading.md](reference/03-trading.md) | Survives the game's own save and a new game from that file |
| 7 | The trade animation and evolution | `scene` | 03 | An evolving trade, an Everstone, then the game still saves |
| 8 | Prove it all, then unlock | `programs` | [04-verify.md](reference/04-verify.md) | The checklist there |

A piece a game cannot have yet is left out of its table: each reader of a block treats a missing block as "off".

## Other games

Only Platinum is proved. Everything below is a starting expectation, **not tested**.

- **Diamond / Pearl:** the same engine family (pret/pokediamond). Expect the same shapes at other addresses: find every number again.
- **HeartGold / SoulSilver:** pret/pokeheartgold. The game has its **own following Pokémon**, so ours are off for the player themself: put `"followers": true, "own_follower": false` in its `features` block. The owner decided (2026-12-27: "draw the partner's follower for HG/SS runs, yes") that the partner's follower is still drawn, behind the partner's figure, on the other player's screen; the player's own is the game's (the worker draws and asks for no cry of the player's, and A on a Pokémon behind you is the game's own). `"followers": false` (or leaving it out) draws none of ours and the Controls window does not offer the setting. Not tried on a real HG/SS file. Its main menu is used by touch, so the menu driving in step 5 has to be written for it (the `look` block holds numbers, not a different way of driving).
- **Black / White, B2W2:** a different engine and Pokémon format (the server's trade check is Gen 4's `pk4.py`); the follower table stops at species 493. Plan each piece as new work.
- **ROM hacks:** if the program fingerprint equals a checked one, nothing to do but look at art the hack replaced. If it differs, run every gate on the hack before adding it.

## Keeping this skill current

Anything learned or decided about playing together goes here in the same change: a number measured, a trap hit, a piece added, a game proved. `docs/MULTIPLAYER_PLAN.md` holds the history and the reasoning; do not copy it here.
