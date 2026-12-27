# Trading

Page: `web/src/emulator/` `tradeStorage.ts` (the writes), `tradeScene.ts` (the animation), `tradeController.ts` (the steps), `pokemonBytes.ts`, `pokedex.ts`. Server: `tracker/trades.py`.

## The write (table `trade`)

- Gen 4: the party is `{capacity, count, 6 × 236 bytes}` in the save's normal block; the PC is `{currentBox, 18 boxes × 30 × 136}` in the boxes block. A Pokémon's encryption is keyed by itself, so it moves between saves as it is.
- **The game saves the boxes block only when `SaveData.fullSaveRequired` is set** (Platinum: the word 8 bytes below the save). A write by memory must set it, or a boxed Pokémon is lost at the next save. No checksum is ours: the game's save does its own.
- An empty box slot is not zeros but an encrypted empty Pokémon: copy one.
- A save *state* proves nothing (it holds memory). Prove with the game's own save file and a new game from it, with a control run without the flag: `tools/lab/trade_proof.mjs`.
- The arriving Pokémon takes the party place of the one given, as the game's trades do; friendship 70, ball capsule off, entered in the Pokédex (and what it evolves into).
- **From a PC box (the owner's override, 2026-12-27: the game's own trades are party-only).** A boxed Pokémon is 136 bytes with no battle half. The offer carries the box form plus a party form the sender builds (`partyForm.ts` `partyFormOf`: level from experience through the species' growth table, stats `((2*base+IV+EV/4)*level/100)+5` with the nature's ×110/100 and ×90/100, HP `+level+10`, Shedinja 1, status 0, mail blanked with the game's own blank and capsule zeros; numbers from the game's `pl_personal.narc` / `pl_growtbl.narc`, named in the reader table's `personal` block, with the form files of Deoxys, Wormadam, Giratina, Shaymin, Rotom). **The receiving page never trusts the sender's battle half**: for a box destination it writes only the 136 bytes; for the scene it rebuilds the party form from the box form. A box give is swapped into the same box slot (`tradeBox`, `fullSaveRequired` set, no can-battle check, bounds and duplicate checks as for the party). Refused: Mail-holders (the game refuses to box them), data the page has no tables for. Shaymin Sky becomes Land and its ability is recomputed (`forBox`, what `PCBoxes_TryStoreBoxMonAt` does). PP is filled up on deposit as the game does (`BoxPokemon_RestorePP`: each known move to its first PP plus a fifth of it for each PP Up, three at most; first PP read from the move table named in the `personal` block, byte 6 of a 16-byte record, checked on the real ROM). Proof: `boxTradeLab.test.ts` compares the rebuilt battle half to the game's own (a party Pokémon and five forged trade evolvers) and runs whole trades through the game's save menu and a new game from the file. The server cannot tell party from box.
- **A new game needs**: its personal and growth tables (the `personal` block), its box layout, and a check of the battle-half rebuild against the game's own withdraw or evolution (the lab test does it).
- **Safe moment:** the field system's task is empty and the field map is running (`GameReader.fieldIdle`): no menu, message, battle or other screen.

## Two players, all or nothing (`trades.py`, nothing per game but the Pokémon format)

offer → both confirm the same pair → prepare (each page checks, writes nothing) → commit (each takes a state, writes, reports) → done, or both roll back.

- The server refuses an offer that is not in the sender's own last snapshot or does not decode (a party or box Pokémon, which the server cannot tell apart; an Egg is allowed, proved on the real game in `tradeSceneLab`).
- Keys are held a few seconds between check and write. A page that leaves mid-commit rolls the partner back after 20 s.
- Then **each game is saved through its own menu** (`LookController.save`), believed only when the save memory really changed; saved again if something evolved.
- The tracker records a traded Pokémon as traded, never as fallen or released. Open owner question: whether a soul link should follow it (today it is paused with the first owner).

## The game's own animation and evolution (table `scene`)

Nothing new is run. Two of the game's own field tasks are pointed, by writing memory, at **copies** of the two Pokémon:

- the in-game (NPC) trade's task: fade out, unload the map, trade animation, load, fade in (Platinum `FieldTask_ProcessNPCTrade`);
- the wireless trade's task: its step that checks for a trade evolution and runs `Evolution_Begin` on a Pokémon that is in no party, swapped in while the animation plays.

Rules that make it safe:

- Each routine's first 16 bytes must match the table before anything is done; otherwise the trade goes ahead without the scene.
- The copies live in memory the game never uses (Platinum `0x023C8000`, above every heap), and the scene refuses to start unless it is all zero. **For a new game find such a stretch and prove it**: fill it with a pattern, then walk, open the menus, bag and Pokédex, and trade with an evolution; the pattern must be untouched.
- Both tasks free their data when they end, which the copies must not be: take the task out of the field system before either gets there.
- The player's party is not touched by the scene; the result is copied into the slot afterwards (`keepShown`).

For a new game: find the two tasks in its decompilation, confirm the addresses and bytes in that exact file, and watch their state numbers in the lab (`tradeSceneLab.test.ts`). The technique (start any field task by writing memory) works for other scenes too.
