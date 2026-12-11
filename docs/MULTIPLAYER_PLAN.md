# Plan: multiplayer

Written 2026-12-11, after the browser emulator and save states. Nothing here is built. Facts that were not checked say **verify**.

**What "multiplayer" means here (assumed; the first question below checks it).** Two or more players of one run *playing together in the game itself*: seeing each other walk about, meeting, trading and battling, as [Link Cable](https://linkcable.app) does for Platinum. The tracker already follows two players of a run (party, position, links); this is about the *game* reacting to the other player. Because the game now runs in our own page ([emulator/README.md](../emulator/README.md)), the page owns the machine: it can read and **write** the emulated RAM with no helper, no antivirus and no permission, and it can send the other player what their game needs.

## What we already have

| Piece | Where | Why it matters |
| --- | --- | --- |
| The game in a page worker, RAM readable *and writable* (`getSymbol(7)`, 4 MB) | `web/src/emulator/core.worker.ts` | A partner's character, an item or a Pokémon can be put into the game by ordinary code |
| A reader that decodes the party, position, map, flags | `web/src/emulator/gameReader.ts`, `tools/data/reader_*.json` | What the other player's game needs to be told is mostly what we already read |
| The partner's position and state, uploaded and polled | `/api/position`, `/api/partner/position`, `/api/partner/state`; `web/src/lib/position.ts`, `sync.ts` | A two-player room and a position feed exist; position goes up 2 times a second |
| Runs, invites, players | `tracker/accounts.py`, `runview.py` | The room *is* the run: no new sign-in, no lobby |
| Save states | `web/src/emulator/states.ts` | Test every step below on a copy of a moment, and put the game back after a bad write |
| A hook that runs game code while the game idles | `onArm9Halt` in Link Cable's JIT patch, a no-op in `emulator/stubs.cpp` | Calling a game function (open a text box, start a battle) is possible; see Phase 2 |
| A written plan for the partner in the game (levels 1 to 3) | [HELPER_AND_INSTALL_PLAN.md](HELPER_AND_INSTALL_PLAN.md), "The partner in your own game" | Written for the helper; the page replaces the helper, the steps stand |

Two rules from the project stand: **nothing runs near every frame** (a write a few times a second, on the worker's own timer, never in the frame loop), and **the owner's decision that our code is our own**: build from the public decompilation (pret/pokeplatinum), not from Link Cable's closed page code.

## Three ways to make two games meet

| | What it is | Good | Catch |
| --- | --- | --- | --- |
| **A. In the world** (Link Cable's way) | The page puts the partner's character into your game as an extra object on your map (position, direction, walking sprite, followers), and a panel or the game's own text opens when you face them | Works at any internet speed; no timing; the games do not have to be in step; one code path for 2 to 8 players | Each thing (trade, battle) is its own piece of work; the game does not know the partner is real |
| **B. Real wireless** | DeSmuME can emulate the DS's wireless chip and has an *ad-hoc* mode that talks over sockets between instances (`AdhocCommInterface` in `wifi.cpp`, **verify** it is in the pinned build). Replace its socket by a bridge to the page (a WebRTC data channel) and the game's own Union Room, trade, battle and Underground just run | The real thing: every wireless feature of the game, no per-feature work, any hack | The DS's wireless is timing-tight (packets and acks within milliseconds); over the internet it may not hold. Both emulators must run at the same speed (no Fast Forward while linked). Never tried in a WebAssembly build. A spike decides |
| **C. Hand-over by memory** | Trades and battles done by the page: write the other player's Pokémon into a box or party (trade), or a team into a battle, with the game's data structures | Works without B; fits soul link (the tracker already decodes every Pokémon) | Writing a Pokémon means its checksum, its encryption and the save's own checksum; a mistake corrupts a save (states and the undo make testing safe, players still need a warning); a link battle needs the battle engine to take a foreign team (Link Cable manages it; **verify** how) |

**Recommendation:** build **A** first (it is what players feel as "multiplayer" and everything else hangs on it), run a **short spike on B** beside it (two days: do two browser cores talk ad-hoc over a data channel in a test page?), and do **C** only for what B cannot (if B works, trade and battle come for free).

## The transport

- **Presence and offers go through the site's server**, over one **WebSocket per player per run** (`/ws/run/<run>`, the session cookie as the key, the run's two players only; Render supports WebSockets, **verify** on the plan in use). Messages are small typed JSON (position 4 times a second, an offer, an answer), size- and rate-limited and **checked on the receiving page** (a partner must never be able to make our page write anything but a character into the game). It replaces the polling of `/api/partner/position` for the game; the tracker pages keep using what they use now.
- **Only if B works: WebRTC data channels** between the players' pages, with the same WebSocket as the signalling. A direct channel is needed for wireless-level packets; a relay (TURN) is needed behind some networks and costs money by the gigabyte: decide it when B is proven, not before.
- **Nothing of the game leaves the page except what is needed**: a position, a look, a party summary, an offer. Never the game file; never a save (the existing rules).

## Phases (each ends with something to look at; none touches the live database)

**Phase 0: the room.** The WebSocket, the presence of each player of a run ("in the game on Route 204", "paused", "not in the game"), shown beside their name on the Run page; tests with made-up players (extend `tools/simulate_partner.py` to speak it). *Check:* two pages of one run see each other come and go in a second.

**Phase 1: see each other (level 1 of the old plan).** The partner's character stands where they are, when you are on the same map: one spare object slot of the map's object table, written 2 to 4 times a second with their tile, direction and walking sprite (`PLAYER_M`/`PLAYER_F` from their gender, already known); removed when either of you leaves the map. A **proof comes first**, on a state, with the owner's go or no-go (the questions in the old plan, all testable now with save states): a free slot on every map (including inside buildings and in the Underground), the object is drawn and the game keeps it, **a save made with the decoy present is byte for byte the same as one without** (the decoy must never reach the save; checked by saving twice in the browser and comparing the `.dsv`), no crash on a map change, a battle, a menu, or at 4x. If the proof fails: an overlay drawn on the page's canvas over the game (level 0), which needs the camera and the tile-to-pixel map (verify; Platinum's overworld is a 3D camera). *Check:* two real players on one map see each other walk; save, quit, reload: both saves are clean.

**Phase 2: meet.** Walk up to the partner and press A: the page sees your facing and the A key (the key state is in RAM, **verify** where) and opens **our** panel beside the game: their party, what they carry, buttons to offer a trade or a battle. The game's own text box ("Hello!") is a later extra: it needs a script the game already has that reads a buffer we fill, or a call through `onArm9Halt` (**verify**; the old plan's level 3). *Check:* press A beside a partner and the panel shows their real party.

**Phase 3: trade.** One Pokémon each way, agreed on both sides, **recorded in the run's links** (a trade is a soul-link event: the linked pair follows the Pokémon). If B works, this phase is the game's own trade screen and the tracker only reads what happened. If not, route C: write the received Pokémon into the first free box slot (never the party mid-battle), recompute the Pokémon's and the save block's checksums, and tell the trader's page to remove theirs. Needs the Pokémon structure and checksums per game (the reader already knows the layout). *Check:* trade on a state, reload, both parties and boxes are right and the game does not report a corrupt save.

**Phase 4: battle.** A link battle needs both teams in one battle engine: the options are (1) B, the game's own link battle; (2) ask the game to start a *trainer battle* whose "trainer" team is the partner's party, written into the opponent party RAM before the battle starts, with the partner's page sending their moves as the opponent's choices (this is Link Cable's behaviour; **verify** the opponent AI can be replaced by input; it likely needs a call into the game's battle code, hence `onArm9Halt`); (3) a battle-only mode: both pages run the same battle from the same two teams and seed, with inputs exchanged (deterministic; the DS's battle engine is, **verify**). Choose after the Phase 3 knowledge. *Check:* a battle between two real players ends the same on both screens.

**Phase 5: more than two players: not wanted.** The owner's decision (2026-12-11): **a run has at most 2 players**, so `MAX_PLAYERS = 2`, the one-partner code and the two-sided pages stay as they are, and nothing here needs a partner switcher, a players list or a second decoy slot. The old plan's "More than two players" section in [HELPER_AND_INSTALL_PLAN.md](HELPER_AND_INSTALL_PLAN.md) is dropped with it.

**Alongside, once:** a per-game table for everything A and C write (object table address, slot count, sprite ids, Pokémon block layout), in `tools/data/` beside the reader tables, so a new game or hack (the `add-game` skill) gets multiplayer by filling a table, not by new code.

## Risks

- **Corrupting a save.** Every write into the game is tested on a copy first; the Saves window's undo and the automatic states are the safety net; the first versions write nothing that the save can hold (Phase 1) and the first that can (Phase 3) says what it is doing and keeps the game's own save apart until the trade is confirmed.
- **Breaking soul link rules.** Trades and battles can change a run's story. The tracker records them (a trade is a link event); whether a run allows them is the run's rule (a switch in Settings, Rules: **off by default**, owner's decision), as with save states.
- **Lag.** Position goes at 4 times a second, written on a timer, never per frame; the decoy is a static object nobody moves each frame. Measure frame time with and without a partner on the same machine before shipping.
- **Games and hacks that lay things out differently.** Everything above is per game; Platinum first, the table makes the rest additive. Hacks that move the object table need the `add-rom-hack` checks.
- **Mobile and Fast Forward.** B cannot work with one side fast-forwarding; A can. A linked game needs the speed locked to normal (the page says so).
- **Browsers.** WebRTC and WebSocket work in Chrome, Edge, Firefox and Safari; **verify** on a Mac, as the emulator itself is still untried there.

## What the owner needs to decide

1. **Is this the multiplayer meant** (see, meet, trade, battle in the game)? The "three or more players" reading is closed by the answer to 4 (two per run).
2. **What first**: seeing each other (Phase 1), or trade and battle (Phases 3 and 4)? Recommended: seeing each other, because the rest builds on the room and the decoy.
3. **The wireless spike (B)**: go? Two days, and it may remove Phases 3 and 4 entirely.
4. ~~Players per run~~: **answered, 2026-12-11: up to 2 players per run.**
5. **Rules**: trades and battles off by default, with a Rules switch (recommended), or on?
