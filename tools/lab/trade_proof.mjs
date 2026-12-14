// The proof behind Phase 3 of docs/MULTIPLAYER_PLAN.md: a Pokémon written into a PC box by memory reaches the game's own save file (and a fresh game loads it) only if the game's
// "the boxes changed" flag is set too. Writes a copy of party member 1 into box 1 slot 1, saves through the game's own menu, then boots a new game from the file it made.
//   SOULLINK_ROM=... SOULLINK_STATE=... node tools/lab/trade_proof.mjs [flag|noflag]
import { boot, BIT } from "./nds.mjs";

const mode = process.argv[2] === "noflag" ? "noflag" : "flag";
const K = (name) => 1 << BIT[name];
const BASE_POINTER = 0x02101d2c, SAVE_FROM_POINTER = 0xcff4, PC = 0xcf30, PARTY = 0xa0, FULL_SAVE_REQUIRED = -8;

const game = await boot();
game.frames(90);
const save = game.u32(BASE_POINTER) + SAVE_FROM_POINTER;
const clone = game.peek(save + PARTY, 136);
game.poke(save + PC, clone);
if (mode === "flag") game.poke(save + FULL_SAVE_REQUIRED, new Uint8Array([1, 0, 0, 0]));

// Menu (X), Save (fifth entry), then A through the questions until the game has written everything and cleared its own flag.
const tap = (name, wait) => { game.frames(3, K(name)); game.frames(wait, 0); };
game.frames(3, K("x")); game.frames(40, 0);
for (let i = 0; i < 4; i++) tap("down", 14);
for (let i = 0; i < 40; i++) tap("a", 90);
const file = game.save();

const fresh = await boot({ save: file, state: null });
let found = null;
for (let i = 0; i < 600 && !found; i++) {
  fresh.frames(3, i % 2 ? K("a") : K("start")); fresh.frames(20, 0);
  const pointer = fresh.u32(BASE_POINTER);
  if (pointer < 0x02000000 || pointer >= 0x023f0000) continue;
  const at = pointer + SAVE_FROM_POINTER;
  if (Buffer.from(fresh.peek(at + 0x98, 8)).toString("hex") === "0600000001000000") found = Buffer.from(fresh.peek(at + PC, 136));
}
const kept = !!found && Buffer.compare(found, Buffer.from(clone)) === 0;
console.log(`${mode}: new game loaded: ${!!found}; box 1 slot 1 holds the written Pokémon: ${kept}`);
process.exit(kept === (mode === "flag") ? 0 : 1);
