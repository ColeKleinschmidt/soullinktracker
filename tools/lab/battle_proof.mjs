// Gate 1 of Phase 4 in docs/MULTIPLAYER_PLAN.md (battling): a battle against a party we wrote starts, is played and ends by pointing one of the game's own field tasks at data, with no
// game code called at a moment of our choosing; the field comes back and the player's save is the same.
//   SOULLINK_ROM=... SOULLINK_STATE=... node tools/lab/battle_proof.mjs [win|lose]
// "win": the opponent's Pokemon has 1 HP. "lose": ours has. The keys are A pressed over and over (the first move every turn). Exits 0 when the result is the expected one, the game
// is on the field again with no task, and every page of the save is the same as before apart from the bytes the game's own clock changes (found by a control run of as many frames).
// What it does, in the game's own terms (US rev 1 addresses, from the decompilation, found by tools described in docs/MULTIPLAYER_PLAN.md):
//   - FieldTask_Encounter (0x02050B30) is the game's own "a trainer wants to battle": the swirl, unload the map, run the battle application, reload the map, fade in. It is pointed at a
//     FieldBattleDTO we wrote in a free stretch of memory (0x023C8000, the one the trade scene uses) and put in the field system's task slot, as the trade scene does.
//   - Its last steps would copy the result into the save and free the data, so once it has started the battle (its state is 3) it is pointed at the wireless trade's task in its idle
//     state, and when the battle is over (the result word in the data is set) at the in-game trade's task in the state that reloads the map (and fades in); at its last state it is
//     pointed at the idle task again and taken out of the field system's slot.
//   - battleType 0x80000081 is BATTLE_TYPE_FRONTIER | BATTLE_TYPE_TRAINER | BATTLE_TYPE_DEBUG: the game's own switches for "no experience, no prize money, no records or journal
//     entry" (frontier) and "nothing copied back into the save" (debug, encounter.c UpdateFieldSystemFromDTO).
import { boot, BIT } from "./nds.mjs";

const mode = process.argv[2] === "lose" ? "lose" : "win";
const K = (name) => 1 << BIT[name];
const BASE_POINTER = 0x02101d2c;
const SCRATCH = 0x023c8000, SIZE = 0x4000;
const NPC_TASK = 0x0206c680, WIRELESS_TASK = 0x0203dbf0, ENCOUNTER_TASK = 0x02050b30;
const w32 = (v) => Uint8Array.of(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);

// Offsets in the scratch memory.
const TASK = 0x000, ZERO = 0x020, ENC = 0x040, NPC = 0x080, WIRELESS = 0x0c0, DTO = 0x200, TINFO = 0x400, OPTIONS = 0x480, BAGCURSOR = 0x4c0, SUBSCREEN = 0x500, CAPTURE = 0x520;
const PARTY = 0x600, PARTY_STRIDE = 0x5a0, CHATOT = 0x1d00, CHATOT_STRIDE = 0x400, BAG = 0x2d00, DEX = 0x3500, RECORDS = 0x3900, SENT = 0x3b00, RECV = 0x3c00, TRAINER = 0x3d00;
// The save's pages we copy (ids from savedata.h).
const PAGE = { player: 1, party: 2, bag: 3, pokedex: 7, records: 20 };

/** The game's party half of a Pokemon is encrypted with its personality value: used to set a Pokemon's hit points. */
const crypt = (mon) => {
  const out = mon.slice();
  let seed = (mon[0] | (mon[1] << 8) | (mon[2] << 16) | (mon[3] << 24)) >>> 0;
  for (let o = 0x88; o < 0xec; o += 2) {
    seed = (Math.imul(seed, 0x41c64e6d) + 0x6073) >>> 0;
    const key = seed >>> 16;
    out[o] ^= key & 255;
    out[o + 1] ^= key >> 8;
  }
  return out;
};
const withHp = (mon, hp) => {
  const plain = crypt(mon);
  plain[0x8e] = hp & 255;
  plain[0x8f] = hp >> 8;
  return crypt(plain);
};

async function battle() {
  const g = await boot();
  g.frames(60);
  const field = g.u32(g.u32(BASE_POINTER) + 0x1c);
  const saveData = g.u32(field + 0xc);
  const pageAt = (i) => saveData + 0x14 + g.u32(saveData + 0x2002c + 16 * i);
  const pageSize = (i) => g.u32(saveData + 0x20028 + 16 * i);
  const pages = [];
  for (let i = 0; i < 40; i++) { const s = pageSize(i); if (s && s < 0x40000) pages.push([i, Buffer.from(g.peek(pageAt(i), s))]); }
  if (Buffer.from(g.peek(SCRATCH, SIZE)).some((b) => b)) throw new Error("the memory for the battle is not empty");

  const block = new Uint8Array(SIZE);
  const put = (at, v) => block.set(w32(v), at);
  const putBytes = (at, bytes) => block.set(bytes, at);
  const copyPage = (page, at, max) => putBytes(at, g.peek(pageAt(page), Math.min(pageSize(page), max)));
  copyPage(PAGE.bag, BAG, 0x800);
  copyPage(PAGE.pokedex, DEX, 0x400);
  copyPage(PAGE.records, RECORDS, 0x200); // the battle adds to this copy, so it must be one
  const player = g.peek(pageAt(PAGE.player), 0x34);
  putBytes(OPTIONS, player.subarray(0, 4));
  const info0 = player.slice(4, 36); // TrainerInfo: 32 bytes after the options
  const info1 = info0.slice();
  const name = [0x134, 0x149, 0x14a, 0x14a, 0xffff, 0xffff, 0xffff, 0xffff]; // "Jeff" in the game's characters
  name.forEach((c, i) => { info1[2 * i] = c & 255; info1[2 * i + 1] = c >> 8; });
  info1[24] ^= 1; // the other gender
  putBytes(TINFO, info0);
  putBytes(TINFO + 0x20, info1);
  const partySave = g.peek(pageAt(PAGE.party), 8 + 6 * 236);
  putBytes(PARTY, partySave);
  const mon = partySave.slice(8, 8 + 236);
  put(PARTY + PARTY_STRIDE, 6); put(PARTY + PARTY_STRIDE + 4, 1);
  putBytes(PARTY + PARTY_STRIDE + 8, mode === "win" ? withHp(mon, 1) : mon);
  for (const i of [2, 3]) put(PARTY + PARTY_STRIDE * i, 6);
  if (mode === "lose") putBytes(PARTY + 8, withHp(mon, 1));

  // The FieldBattleDTO, laid out as include/field_battle_data_transfer.h declares it (4-byte pointers and enums).
  put(DTO + 0x00, 0x80000081);
  for (let i = 0; i < 4; i++) put(DTO + 0x04 + 4 * i, SCRATCH + PARTY + PARTY_STRIDE * i);
  put(DTO + 0x1c, 10000); // trainerIDs[1]: the id the game's own frontier battles use for "the messages are the sentences in the data"
  const trainer = (nameWords, sentenceType) => {
    const t = new Uint8Array(52); // TrainerHeader (20), name (16), win and lose sentences (8 each)
    t[3] = 1; // one Pokemon
    nameWords.forEach((c, i) => { t[20 + 2 * i] = c & 255; t[21 + 2 * i] = c >> 8; });
    for (const o of [36, 44]) { t[o] = sentenceType; for (const w of [o + 4, o + 6]) { t[w] = 0xff; t[w + 1] = 0xff; } }
    return t;
  };
  const infoName = Array.from({ length: 8 }, (_, i) => info0[2 * i] | (info0[2 * i + 1] << 8));
  putBytes(DTO + 0x28, trainer(infoName, 3));
  putBytes(DTO + 0x28 + 52, trainer(name, 3));
  for (let i = 0; i < 4; i++) put(DTO + 0xf8 + 4 * i, SCRATCH + TINFO + 0x20 * i);
  put(DTO + 0x108, SCRATCH + BAG);
  put(DTO + 0x10c, SCRATCH + BAGCURSOR);
  put(DTO + 0x110, SCRATCH + DEX);
  for (let i = 0; i < 4; i++) put(DTO + 0x118 + 4 * i, SCRATCH + CHATOT + CHATOT_STRIDE * i);
  put(DTO + 0x130, SCRATCH + OPTIONS);
  put(DTO + 0x134, SCRATCH + CAPTURE);
  put(DTO + 0x144, SCRATCH + RECORDS);
  put(DTO + 0x150, 6); // the battle's background: indoors
  put(DTO + 0x154, 9); // its ground: a building
  put(DTO + 0x168, 1); put(DTO + 0x16c, 1);
  put(DTO + 0x19c, 0x12345678); // the seed of the battle's random numbers
  put(DTO + 0x1b8, SCRATCH + SUBSCREEN);
  // The Encounter the task reads: no result pointer, the intro effect (the frontier's) and the battle music (the trainer's, 1119), and the data.
  put(ENC + 0x04, 29); put(ENC + 0x08, 1119); put(ENC + 0x10, SCRATCH + DTO);
  // The in-game trade task's data, as web/src/emulator/tradeScene.ts writes it: only its map reload and fade-in run.
  put(NPC + 0x04, 4);
  put(NPC + 0x0c, SCRATCH + SENT); put(NPC + 0x10, SCRATCH + RECV); put(NPC + 0x14, SCRATCH + TRAINER); put(NPC + 0x1c, 1); put(NPC + 0x20, pageAt(PAGE.player));
  put(WIRELESS + 0x00, 8); put(WIRELESS + 0x04, field);
  put(TASK + 0x04, ENCOUNTER_TASK | 1); put(TASK + 0x0c, SCRATCH + ENC); put(TASK + 0x18, field); put(TASK + 0x1c, SCRATCH + ZERO);

  if (g.u32(field + 0x10) !== 0 || g.u32(field + 0x68) !== 1) throw new Error("the player is not on the field with nothing open");
  g.poke(SCRATCH, block);
  g.poke(field + 0x10, w32(SCRATCH + TASK));
  const point = (task, data) => { g.poke(SCRATCH + TASK + 4, w32(task | 1)); g.poke(SCRATCH + TASK + 0xc, w32(data)); };
  let phase = "encounter", result = 0, frame = 0;
  for (; frame < 8000 && phase !== "done"; frame++) {
    if (phase === "encounter" && g.u32(SCRATCH + TASK + 8) === 3) {
      g.poke(SCRATCH + WIRELESS, w32(8)); point(WIRELESS_TASK, SCRATCH + WIRELESS); phase = "battle";
    } else if (phase === "battle" && g.u32(SCRATCH + DTO + 0x14) !== 0) {
      result = g.u32(SCRATCH + DTO + 0x14);
      g.poke(SCRATCH + NPC + 4, w32(4)); point(NPC_TASK, SCRATCH + NPC); phase = "returning";
    } else if (phase === "returning" && g.u32(SCRATCH + NPC + 4) === 5) {
      // The map is being loaded again. The encounter's own state 4 is next: it lets the map's people move again (its first state paused them) and fades in.
      g.poke(SCRATCH + TASK + 8, w32(4)); point(ENCOUNTER_TASK, SCRATCH + ENC); phase = "unpausing";
    } else if (phase === "unpausing" && g.u32(SCRATCH + TASK + 8) === 5) {
      // Its state 5 would free the data: not given the chance.
      g.poke(SCRATCH + WIRELESS, w32(8)); point(WIRELESS_TASK, SCRATCH + WIRELESS); phase = "fading";
    } else if (phase === "fading" && g.u32(field + 0x10) === SCRATCH + TASK) {
      g.poke(field + 0x10, w32(0)); phase = "done";
    }
    g.frames(1, phase === "battle" && frame % 60 < 4 ? K("a") : 0, 0);
  }
  g.frames(60);
  const changed = [];
  for (const [i, before] of pages) {
    const after = Buffer.from(g.peek(pageAt(i), before.length));
    for (let k = 0; k < before.length; k++) if (before[k] !== after[k]) changed.push(`${i}:${k}`);
  }
  const onField = g.u32(field + 0x10) === 0 && g.u32(field + 0x68) === 1;
  // The field is alive: the people on the map move (as many changed pixels over a stretch of frames as in a game that had no battle), the player walks, the menu opens.
  const motion = movement(g);
  const pos = () => { const object = g.u32(g.u32(field + 0x3c) + 0x30); return [g.u32(object + 0x64) | 0, g.u32(object + 0x6c) | 0]; };
  const at = pos();
  g.frames(24, K("left"), 0); g.frames(30, 0, 0);
  const walked = pos()[0] !== at[0];
  g.frames(24, K("right"), 0); g.frames(30, 0, 0);
  g.frames(4, K("x"), 0); g.frames(40, 0, 0);
  const menu = g.u32(field + 0x10) !== 0;
  g.frames(4, K("b"), 0); g.frames(40, 0, 0);
  return { phase, result, frames: frame + 60, onField, changed, motion, walked, menu };
}

/** How many pixels of the top screen change between shots taken 40 frames apart: the people on the map walking about. The first shot is skipped (the screen was just drawn). */
function movement(g) {
  const shot = () => { g.frames(1, 0, 1); const at = g.core._getSymbol(4); return Buffer.from(g.core.HEAPU8.slice(at, at + 256 * 192 * 4)); };
  const shots = [];
  for (let k = 0; k < 16; k++) { shots.push(shot()); g.frames(40); }
  let total = 0;
  for (let k = 2; k < shots.length; k++) for (let i = 0; i < shots[k].length; i += 4) if (shots[k][i] !== shots[k - 1][i] || shots[k][i + 1] !== shots[k - 1][i + 1] || shots[k][i + 2] !== shots[k - 1][i + 2]) total++;
  return total;
}

async function control(frames) {
  const g = await boot();
  g.frames(60);
  const field = g.u32(g.u32(BASE_POINTER) + 0x1c);
  const saveData = g.u32(field + 0xc);
  const pageAt = (i) => saveData + 0x14 + g.u32(saveData + 0x2002c + 16 * i);
  const pageSize = (i) => g.u32(saveData + 0x20028 + 16 * i);
  const pages = [];
  for (let i = 0; i < 40; i++) { const s = pageSize(i); if (s && s < 0x40000) pages.push([i, Buffer.from(g.peek(pageAt(i), s))]); }
  g.frames(frames);
  const changed = [];
  for (const [i, before] of pages) {
    const after = Buffer.from(g.peek(pageAt(i), before.length));
    for (let k = 0; k < before.length; k++) if (before[k] !== after[k]) changed.push(`${i}:${k}`);
  }
  g.frames(60);
  return { changed, motion: movement(g) };
}

const run = await battle();
const still = await control(run.frames);
const clock = new Set(still.changed);
const stray = run.changed.filter((c) => !clock.has(c));
const expected = mode === "win" ? 1 : 2;
const alive = run.motion >= 0.4 * still.motion;
console.log(`${mode}: phase ${run.phase}, result ${run.result} (expected ${expected}), back on the field: ${run.onField}, frames ${run.frames}, bytes of the save changed: ${run.changed.length} (${stray.length} that the game's clock did not change); the people move (${run.motion} changed pixels against ${still.motion} with no battle): ${alive}; the player walks: ${run.walked}; the menu opens: ${run.menu}`);
process.exit(run.phase === "done" && run.result === expected && run.onField && stray.length === 0 && alive && run.walked && run.menu ? 0 : 1);
