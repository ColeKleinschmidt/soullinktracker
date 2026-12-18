// Makes the two games for a local two-player test from ONE saved state of yours: the state of the game standing somewhere outdoors (a packed .slstate, from the player's Saves
// dialog: Export). Run it headless, with the game file:
//   SOULLINK_ROM=<game file> node --experimental-strip-types tools/two_player/make_states.mjs <your .slstate> [<folder to write to>]
// It writes, in the folder (default: the test folder):
//   jeff.slstate   Jeff's game: trainer JEFF with an ID of his own, a Kadabra (not nicknamed, so a trade evolution renames it) in the party and a boxed Starly, with identities nothing of yours shares
//                  (a trade of a copy of one's own Pokémon is refused: "your game could not take the trade").
//   owner.slstate  the owner's stand-in (for owner_trade.mjs): your game with a second party Pokémon, a Bidoof made from your first, so a trade can offer the second place.
// The states are the game's own memory, so they hold the game's data: they are not committed (the repository ignores *.slstate).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DIR } from "./lib.mjs";
import { boot } from "../lab/nds.mjs";
import { blockOrder, checksum, crypt } from "../../web/src/emulator/pokemonBytes.ts";

const [, , packedPath, outArg] = process.argv;
if (!packedPath) { console.error("usage: node --experimental-strip-types tools/two_player/make_states.mjs <your .slstate> [<folder>]"); process.exit(2); }
const out = resolve(outArg ?? DIR).replaceAll("\\", "/");
mkdirSync(out, { recursive: true });

// Where the game keeps things: the reader table of the game (Platinum's here; another game gives its own table).
const table = JSON.parse(readFileSync(new URL(`../data/reader_${process.env.GAME ?? "platinum"}.json`, import.meta.url), "utf8"));
const hex = (text) => Number(text);
const BASE_POINTER = hex(table.base_pointer), SAVE_FROM_POINTER = hex(table.save_from_pointer);
const TRAINER = hex(table.fields.trainer[0]), PARTY_HEADER = hex(table.fields.party_header[0]), PARTY = hex(table.fields.party[0]), PC = hex(table.fields.pc[0]);
const PARTY_SLOT = hex(table.trade.party_slot_bytes);

// The game's letters: A-Z then a-z, ended by 0xFFFF.
const name = (text, units) => {
  const bytes = Buffer.alloc(units * 2, 0xff);
  [...text].forEach((c, i) => {
    const code = /[A-Z]/.test(c) ? 299 + c.charCodeAt(0) - 65 : /[a-z]/.test(c) ? 325 + c.charCodeAt(0) - 97 : null;
    if (code === null) throw new Error(`no letter code for "${c}"`);
    bytes.writeUInt16LE(code, i * 2);
  });
  return bytes;
};

/** The same Pokémon as another one: a new PID (so a new identity), and optionally another species, nickname, trainer ID and original trainer. Party bytes beyond 136 are kept. */
function rekey(source, { pid, species, nickname, tid, sid, ot }) {
  const mon = Buffer.from(source);
  const oldPid = mon.readUInt32LE(0);
  const plain = Buffer.from(crypt(mon.subarray(8, 136), mon.readUInt16LE(6)));
  const from = blockOrder(oldPid), to = blockOrder(pid);
  const blocks = Buffer.alloc(128);
  for (let l = 0; l < 4; l++) plain.copy(blocks, to[l] * 32, from[l] * 32, from[l] * 32 + 32);
  const [a, b, c, d] = to.map((n) => n * 32);
  if (species) blocks.writeUInt16LE(species, a);
  if (tid !== undefined) { blocks.writeUInt16LE(tid, a + 4); blocks.writeUInt16LE(sid, a + 6); }
  if (nickname) {
    name(nickname, 11).copy(blocks, c);
    blocks.writeUInt32LE((blocks.readUInt32LE(b + 0x10) & 0x7fffffff) >>> 0, b + 0x10); // not nicknamed: shown under its species' name
  }
  if (ot) name(ot, 8).copy(blocks, d);
  const sum = checksum(blocks);
  mon.writeUInt32LE(pid, 0);
  mon.writeUInt16LE(sum, 6);
  Buffer.from(crypt(blocks, sum)).copy(mon, 8);
  if (mon.length >= 236) Buffer.from(crypt(crypt(source.subarray(136, 236), oldPid), pid)).copy(mon, 136);
  return mon;
}

// The packed state: "SLSTATE1", the length of a label, the label, then the core's own state.
const packed = readFileSync(packedPath);
if (packed.toString("latin1", 0, 8) !== "SLSTATE1") { console.error("not a packed .slstate"); process.exit(2); }
const labelLength = packed.readUInt32LE(8);
const label = packed.subarray(12, 12 + labelLength);
const rawPath = `${out}/base.raw`;
writeFileSync(rawPath, packed.subarray(12 + labelLength));

async function make(file, change) {
  const game = await boot({ state: rawPath });
  game.frames(90);
  const save = game.u32(BASE_POINTER) + SAVE_FROM_POINTER;
  const first = Buffer.from(game.peek(save + PARTY, PARTY_SLOT));
  change(game, save, first);
  game.frames(2);
  const size = game.core._stateSave(0);
  const at = game.core._stateGetPointer(0);
  const raw = game.core.HEAPU8.slice(at, at + size);
  const head = Buffer.alloc(12);
  head.write("SLSTATE1", 0);
  head.writeUInt32LE(label.length, 8);
  writeFileSync(`${out}/${file}`, Buffer.concat([head, Buffer.from(label), Buffer.from(raw)]));
  console.log(file, "written", raw.length);
}

const TID = 0x2b51, SID = 0x8c3e;
await make("jeff.slstate", (game, save, first) => {
  // The trainer: the name is 8 letters at +0, the ID and the secret ID at +16.
  const trainer = Buffer.from(game.peek(save + TRAINER, 0x20));
  name("JEFF", 8).copy(trainer, 0);
  trainer.writeUInt32LE((TID | (SID << 16)) >>> 0, 16);
  game.poke(save + TRAINER, trainer);
  game.poke(save + PARTY, rekey(first, { pid: 0x5eed0001, species: 64, nickname: "KADABRA", tid: TID, sid: SID, ot: "JEFF" }));
  game.poke(save + PARTY_HEADER + 4, Uint8Array.of(1, 0, 0, 0)); // one in the party
  game.poke(save + PC, rekey(first.subarray(0, 136), { pid: 0x5eed0002, species: 396, nickname: "STARLY", tid: TID, sid: SID, ot: "JEFF" }));
});
await make("owner.slstate", (game, save, first) => {
  game.poke(save + PARTY + PARTY_SLOT, rekey(first, { pid: 0x7a11beef, species: 399 }));
  game.poke(save + PARTY_HEADER + 4, Uint8Array.of(2, 0, 0, 0)); // two in the party
});
