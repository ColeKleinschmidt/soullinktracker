// Gate 1 of Phase 4 in docs/MULTIPLAYER_PLAN.md (battling): a battle against a party we wrote starts, is played and ends by pointing one of the game's own field tasks at data, with no
// game code called at a moment of our choosing; the field comes back and the player's save is the same.
//   SOULLINK_ROM=... SOULLINK_STATE=... node tools/lab/battle_proof.mjs [win|lose|link|flip|rng|cross|fast|swap|abort]
// The rest of Phase 4's gates, with the same start (what the opponent is, in the game's own terms, is below the list of modes):
//   link: gate 3, the opponent's answers from data. The opponent battler gets the game's "the other machine answers" clients (the link battle's `Task_Link*`, which only acknowledge)
//         and the answers (fight, move slot 2) are written into the battle server's inbox as the game's own clients write them (the server's message ring), when the server has asked.
//   flip: gate 4, one numbering for both machines. As link, but the human plays battler 1 (the menus, the player's side of the screen) and battler 0 is the one fed from data.
//         Battler 0 is then "the host" on both machines and a speed tie, which the game breaks by index order and one random bit, comes out the same.
//   cross: gate 4 measured. One whole battle (both Pokemon at 7 hit points, both sides always the first move, so every turn is a speed tie) is played twice: as the host sees it (the
//         human is battler 0) and as the guest sees it (flipped: the human is battler 1). The two games must agree on the random state and both sides' hit points at the start of every turn,
//         on the hit points at the end, and on who won (the result word is each game's own: the side whose battler type is 0 is "us", so one is a win where the other is a loss).
//   fast: the owner's choice for partner battles: text speed fast and the battle scene (the moves' animations) off, written in the Options copy of the battle's data (the game's Options, a u16: text
//         speed in bits 0-3 (2 is fast), the battle scene in bit 7 (1 is off)). The same battle as `cross` is played with the player's own options and with these; the outcome must be the same
//         (the options do not touch the random numbers) and it should take fewer frames.
//   swap: two Pokemon each (the host's lead strong, the guest's lead at 3 hit points): the first faint makes the game ask its side for the next one (the party menu, answered with a slot)
//         and both games must still agree turn by turn. Whoever is the human answers with the keys (Right once, then A), the other side with the word from data.
//   abort: the way out of a battle that cannot go on (a partner who left, a check that failed): the game is saved just before the battle starts and put back in the middle of it; the field must
//         be alive again (people move, the player walks, the menu opens) and the save the same.
//   rng:  gate 2, the same data, seed and answers from games that differ (idle frames before, key timing, options) give the same random state at the start of every turn.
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

const mode = ["lose", "link", "flip", "rng", "cross", "fast", "swap", "abort"].includes(process.argv[2]) ? process.argv[2] : "win";
const wired = mode === "link" || mode === "flip" || mode === "rng" || mode === "cross" || mode === "fast" || mode === "swap" || mode === "abort";
const K = (name) => 1 << BIT[name];
const BASE_POINTER = 0x02101d2c;
const SCRATCH = 0x023c8000, SIZE = 0x4000;
const NPC_TASK = 0x0206c680, WIRELESS_TASK = 0x0203dbf0, ENCOUNTER_TASK = 0x02050b30;
const w32 = (v) => Uint8Array.of(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);

// Offsets in the scratch memory.
const TASK = 0x000, ZERO = 0x020, ENC = 0x040, NPC = 0x080, WIRELESS = 0x0c0, DTO = 0x200, TINFO = 0x400, OPTIONS = 0x480, BAGCURSOR = 0x4c0, SUBSCREEN = 0x500, CAPTURE = 0x520;
const PARTY = 0x600, PARTY_STRIDE = 0x5a0, CHATOT = 0x1d00, CHATOT_STRIDE = 0x400, BAG = 0x2d00, DEX = 0x3500, RECORDS = 0x3900, SENT = 0x3b00, RECV = 0x3c00, TRAINER = 0x3d00;
// The save's pages we copy (ids from savedata.h).
const CROSS_HP = 7;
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


/** Where the battle's server and clients are (US rev 1; the game's `BattleSystem` and `BattlerData`, laid out as include/struct_defs/battle_system.h and battler_data.h declare them, and
 *  checked against a running battle: the seed we wrote is at +0x244C, the battle type at +0x2C). Only the game's own memory is read and written, between frames. */
const LINK_CLIENTS = [0x02260ae5, 0x02260e79, 0x022610ed, 0x02261da9, 0x0226230d, 0x0226264d]; // Task_LinkSetCommandSelection, ...ShowMoveSelectMenu, ...ShowTargetSelectMenu, ...ShowBagMenu, ...ShowPartyMenu, ...ShowYesNoMenu
function newWire(g, { flip, delay, move, seed, slot = 2 }) {
  const them = flip ? 0 : 1; // the battler whose answers come from data
  const wire = { base: 0, swapped: false, cpos: 0, injected: 0, rngs: [], trace: [], hp: [1e9, 1e9], order: "", seen: null, pending: [] };
  const hits = () => { const ctx = g.u32(wire.base + 0x30); return ctx > 0x02000000 && ctx < 0x02400000 ? [g.u32(ctx + 0x2d8c), g.u32(ctx + 0x2e4c), g.u32(ctx + 0x2d90), g.u32(ctx + 0x2e50)] : null; }; // the battle's own copy of both Pokemon: hit points, then their maximum
  const rd16 = (a) => { const b = g.peek(a, 2); return b[0] | (b[1] << 8); };
  const find = () => {
    const ram = g.peek(0x02000000, 0x400000);
    const view = new DataView(ram.buffer, ram.byteOffset, ram.byteLength);
    for (let a = 0; a + 0x2450 < ram.length; a += 4) {
      if (view.getUint32(a, true) !== 0x80000081) continue;
      const base = a - 0x2c + 0x02000000;
      if (base === SCRATCH + DTO) continue;
      if (g.u32(base + 0x30) > 0x02000000 && g.u32(base + 0x34) > 0x02000000 && g.u32(base + 0x38) > 0x02000000 && g.u32(base + 0x244c) === seed) { wire.base = base; return; }
    }
  };
  const swap = () => {
    const b0 = g.u32(wire.base + 0x34), b1 = g.u32(wire.base + 0x38);
    if (flip) {
      g.poke(b1, g.peek(b0, 24)); // battler 1 gets the player's menus
      for (let i = 0; i < 6; i++) g.poke(b0 + 4 * i, w32(LINK_CLIENTS[i]));
      g.poke(b0 + 0x195, Uint8Array.of(1, 2)); // battler 0 is the other side of the screen and waits for another machine
      g.poke(b1 + 0x195, Uint8Array.of(0, 0));
    } else {
      for (let i = 0; i < 6; i++) g.poke(b1 + 4 * i, w32(LINK_CLIENTS[i]));
    }
    wire.swapped = true;
  };
  const inject = (word) => {
    const base = wire.base;
    let write = rd16(base + 0x23ea); // the server's message ring: where the game's own clients write their answers
    if (rd16(base + 0x23e8) === write && rd16(base + 0x23ec) === 0) { g.poke(base + 0x23e8, new Uint8Array(6)); write = 0; } // all read: start again at the front (read, write and end indices)
    if (write + 9 > 0x1000) { g.poke(base + 0x23ec, Uint8Array.of(write & 255, write >> 8)); write = 0; }
    g.poke(base + 0x228 + write, Uint8Array.of(0, them, 4, 0, word & 255, (word >> 8) & 255, 0, 0)); // to the server, from that battler, 4 bytes
    write += 8;
    g.poke(base + 0x23ea, Uint8Array.of(write & 255, write >> 8));
    wire.injected++;
  };
  const poll = (frame) => {
    const base = wire.base, write = rd16(base + 0x23f0);
    for (let guard = 0; wire.cpos !== write && guard < 40; guard++) {
      const end = rd16(base + 0x23f2);
      if (wire.cpos + 4 > 4096 || (end !== 0 && wire.cpos === end)) { wire.cpos = 0; continue; }
      const head = g.peek(base + 0x1228 + wire.cpos, 4), size = head[2] | (head[3] << 8);
      if (size > 600 || head[0] > 2) { wire.cpos = write; break; }
      if (head[1] === them && size >= 4) {
        const command = g.peek(base + 0x1228 + wire.cpos + 4, 2), asked = command[0]; // the first byte of every message is its command (a u8)
        // 0x0E: "choose what to do", 0x0F: "choose a move" (the game's battle commands for the menus)
        if (asked === 0x12) wire.pending.push([frame + delay, slot]);
        if (asked === 0x0e) { wire.rngs.push(g.u32(base + 0x2448)); wire.trace.push([g.u32(base + 0x2448), ...(hits() ?? []).slice(0, 2)]); wire.pending.push([frame + delay, 1]); }
        else if (asked === 0x0f) wire.pending.push([frame + delay, move]);
      }
      if (head[1] !== them && size >= 4) {
        const command = g.peek(base + 0x1228 + wire.cpos + 4, 2), asked = command[0]; // the first byte of every message is its command (a u8)
        if (asked === 0x12) { wire.humanParty = true; wire.partyAt = frame; } // our own player must choose the next Pokemon: the keys go to the party menu
        if (asked === 0x0e) wire.humanParty = false;
      }
      wire.cpos += 4 + size;
    }
    // Everything that was written has been read, by us and by the game: the ring starts again at the front, so it never wraps (a wrap's end mark is cleared by the game as soon as it has read that far, and a reader that was a frame late would lose its place).
    if (wire.cpos === write && write !== 0 && rd16(base + 0x23ee) === write && rd16(base + 0x23f2) === 0) { g.poke(base + 0x23ee, new Uint8Array(6)); wire.cpos = 0; }
    while (wire.pending.length && wire.pending[0][0] <= frame) inject(wire.pending.shift()[1]);
  };
  wire.step = (frame) => {
    if (!wire.base && frame % 20 === 0) find();
    if (wire.base && !wire.swapped) swap();
    if (wire.base) {
      poll(frame);
      const now = hits(); // the lowest hit points seen (nothing heals in these battles); only while both maximums are what the battle was started with
      if (now && now[2] === 28 && now[3] === 28) {
        // who was hit, in the order it happened (the battler that moved first hit the other first): so a speed tie broken differently shows
        if (wire.seen) for (const b of [0, 1]) if (now[b] < wire.seen[b]) wire.order += b;
        wire.seen = now;
        wire.hp = [Math.min(wire.hp[0], now[0]), Math.min(wire.hp[1], now[1])];
      }
    }
  };
  return wire;
}

/** In the party menu (up some frames after the game asked) the cursor is on the Pokemon that fainted: Right once (the second Pokemon is beside it), then A (to choose the next one) and A (to send it out). */
const partyKeys = (since) => (since >= 80 && since < 84 ? K("right") : (since >= 100 && since < 104) || (since >= 130 && since < 134) ? K("a") : 0);

/** The game's whole state, as the core saves it (the same call the page's save states and the trade's undo use), and putting it back. */
const grab = (g) => { const size = g.core._stateSave(0); const at = g.core._stateGetPointer(0); return g.core.HEAPU8.slice(at, at + size); };
const restore = (g, raw) => { const at = g.core._stateGetPointer(raw.length); g.core.HEAPU8.set(raw, at); return g.core._stateLoad(raw.length) === 1; };

async function battle(cfg = {}) {
  const g = await boot();
  g.frames(cfg.idle ?? 60);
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
  const options = (cfg.options ?? player.subarray(0, 4)).slice();
  if (cfg.fastOptions) options[0] = (options[0] & ~0x8f) | 2 | 0x80; // text speed fast, battle scene off; the rest as the player has it
  putBytes(OPTIONS, options);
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
  putBytes(PARTY + PARTY_STRIDE + 8, mode === "win" || mode === "link" || mode === "flip" ? withHp(mon, 1) : mon);
  for (const i of [2, 3]) put(PARTY + PARTY_STRIDE * i, 6);
  if (mode === "lose") putBytes(PARTY + 8, withHp(mon, 1));
  if (mode === "swap") {
    // the host's lead has 10 hit points, the guest's 3; each has a second Pokemon with 5
    for (const [base, lead] of [[PARTY, 10], [PARTY + PARTY_STRIDE, 3]]) { put(base + 4, 2); putBytes(base + 8, withHp(mon, lead)); putBytes(base + 8 + 236, withHp(mon, 5)); }
  }
  if (mode === "cross" || mode === "fast") { putBytes(PARTY + 8, withHp(mon, CROSS_HP)); putBytes(PARTY + PARTY_STRIDE + 8, withHp(mon, CROSS_HP)); } // both sides alike, low enough for the battle to end in a few turns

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
  put(DTO + 0x19c, cfg.seed ?? 0x12345678); // the seed of the battle's random numbers
  put(DTO + 0x1b8, SCRATCH + SUBSCREEN);
  // The Encounter the task reads: no result pointer, the intro effect (the frontier's) and the battle music (the trainer's, 1119), and the data.
  put(ENC + 0x04, 29); put(ENC + 0x08, 1119); put(ENC + 0x10, SCRATCH + DTO);
  // The in-game trade task's data, as web/src/emulator/tradeScene.ts writes it: only its map reload and fade-in run.
  put(NPC + 0x04, 4);
  put(NPC + 0x0c, SCRATCH + SENT); put(NPC + 0x10, SCRATCH + RECV); put(NPC + 0x14, SCRATCH + TRAINER); put(NPC + 0x1c, 1); put(NPC + 0x20, pageAt(PAGE.player));
  put(WIRELESS + 0x00, 8); put(WIRELESS + 0x04, field);
  put(TASK + 0x04, ENCOUNTER_TASK | 1); put(TASK + 0x0c, SCRATCH + ENC); put(TASK + 0x18, field); put(TASK + 0x1c, SCRATCH + ZERO);

  if (g.u32(field + 0x10) !== 0 || g.u32(field + 0x68) !== 1) throw new Error("the player is not on the field with nothing open");
  const before = mode === "abort" ? grab(g) : null; // for abort: the game as it is just before the battle begins
  g.poke(SCRATCH, block);
  g.poke(field + 0x10, w32(SCRATCH + TASK));
  const point = (task, data) => { g.poke(SCRATCH + TASK + 4, w32(task | 1)); g.poke(SCRATCH + TASK + 0xc, w32(data)); };
  let phase = "encounter", result = 0, frame = 0;
  const wire = wired ? newWire(g, { flip: cfg.flip ?? mode === "flip", delay: mode === "link" ? 150 : 0, move: mode === "cross" || mode === "fast" || mode === "swap" || mode === "abort" ? 1 : 2, seed: cfg.seed ?? 0x12345678 }) : null; // the word 1 is what the menus answer for the first move
  for (; frame < (cfg.limit ?? 8000) && phase !== "done"; frame++) {
    if (mode === "rng" && wire.rngs.length >= 4) return { rngs: wire.rngs };
    if (wire && phase === "battle") wire.step(frame);
    if (mode === "abort" && phase === "battle" && wire.trace.length >= 2) {
      // Something went wrong in the middle of the battle (the second turn): the game goes back to just before it began.
      if (!restore(g, before)) throw new Error("the game could not be put back");
      phase = "aborted";
      break;
    }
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
    g.frames(1, phase !== "battle" ? 0 : wire?.humanParty ? partyKeys(frame - wire.partyAt) : (frame + (cfg.keyPhase ?? 0)) % (cfg.every ?? 60) < 4 ? K("a") : 0, 0);
  }
  if (mode === "rng") return { rngs: wire.rngs };
  if (mode === "cross" || mode === "fast" || mode === "swap") return { phase, result, trace: wire.trace, hp: wire.hp, order: wire.order, frames: frame };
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
  return { phase, result, frames: frame + 60, onField, changed, motion, walked, menu, injected: wire ? wire.injected : 0 };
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

if (mode === "fast") {
  const own = await battle({ every: 20, limit: 12000 });
  const quick = await battle({ every: 20, limit: 12000, fastOptions: true });
  const key = (r) => JSON.stringify([r.trace, r.hp, r.order, r.result]);
  console.log(`fast: with the player's own options ${own.frames} frames (${own.trace.length} turns); with fast text and the battle scene off ${quick.frames} frames (${quick.trace.length} turns); same outcome: ${key(own) === key(quick)}`);
  process.exit(own.phase === "done" && quick.phase === "done" && key(own) === key(quick) && quick.frames < own.frames ? 0 : 1);
}
if (mode === "swap") {
  const host = await battle({ flip: false, every: 20, limit: 14000 });
  const guest = await battle({ flip: true, every: 20, limit: 14000 });
  const show = (r) => `${r.trace.map((t) => t.map((v, i) => (i ? v : v.toString(16))).join("/")).join(" ")} -> result ${r.result}, who was hit, in order: ${r.order}, ${r.frames} frames`;
  console.log(`swap, as the host sees it: ${show(host)}`);
  console.log(`swap, as the guest sees it: ${show(guest)}`);
  const same = JSON.stringify(host.trace) === JSON.stringify(guest.trace) && host.order === guest.order;
  const opposite = host.result === 3 ? guest.result === 3 : (host.result ^ guest.result) === 3;
  console.log(`swap: ${host.trace.length} and ${guest.trace.length} turns; the two games agree: ${same}; the results are each side's own: ${opposite}`);
  process.exit(host.phase === "done" && guest.phase === "done" && same && opposite && host.trace.length >= 4 ? 0 : 1);
}
if (mode === "cross") {
  // Gate 4: the same battle seen from both machines.
  // Several seeds: the speed tie of each turn and the last blow come out differently from seed to seed.
  const show = (r) => `${r.trace.map((t) => t.map((v, i) => (i ? v : v.toString(16))).join("/")).join(" ")} -> result ${r.result}, lowest hit points ${r.hp.join("/")}, who was hit, in order: ${r.order}, ${r.frames} frames`;
  let ok = true;
  const winners = new Set();
  for (const seed of [0x12345678, 0x9e3779b9, 0xc0ffee11, 0x31415926]) {
    const host = await battle({ seed, flip: false, every: 20, limit: 12000 });
    const guest = await battle({ seed, flip: true, every: 20, limit: 12000 });
    console.log(`cross, seed ${seed.toString(16)}, as the host sees it (the random state / hit points of battler 0 and 1 at the start of each turn): ${show(host)}`);
    console.log(`cross, seed ${seed.toString(16)}, as the guest sees it: ${show(guest)}`);
    const sameTurns = JSON.stringify(host.trace) === JSON.stringify(guest.trace) && JSON.stringify(host.hp) === JSON.stringify(guest.hp) && host.order === guest.order;
    const opposite = host.result === 3 ? guest.result === 3 : (host.result ^ guest.result) === 3;
    const fought = host.trace.length >= 3 && host.hp.some((v) => v < CROSS_HP);
    console.log(`cross, seed ${seed.toString(16)}: ${host.trace.length} and ${guest.trace.length} turns; the two games agree turn by turn: ${sameTurns}; the results are each side's own (one win, one loss): ${opposite}; blows were traded: ${fought}`);
    winners.add(host.order);
    ok = ok && host.phase === "done" && guest.phase === "done" && sameTurns && opposite && fought;
  }
  console.log(`cross: the orders of hits seen (0 is battler 0 hit, 1 is battler 1 hit): ${[...winners].join(", ")}`);
  process.exit(ok ? 0 : 1);
}
if (mode === "rng") {
  // Gate 2: four games that differ in everything the battle should not depend on (frames idled before, when the keys are pressed, the options) and are given the same data, seed and answers.
  const configs = [{}, { idle: 97 }, { idle: 131, keyPhase: 23 }, { keyPhase: 41, options: Uint8Array.of(0, 0x41, 0, 0) }];
  const lists = [];
  for (const config of configs) lists.push((await battle(config)).rngs);
  const same = lists.every((list) => list.length >= 4 && list.slice(0, 4).every((value, i) => value === lists[0][i]));
  console.log(`rng: the battle's random state at the start of turns 1 to 4 in four different games: ${lists.map((l) => l.slice(0, 4).map((v) => v.toString(16)).join(" ")).join(" | ")} -> ${same ? "identical" : "DIFFERENT"}`);
  process.exit(same ? 0 : 1);
}
const run = await battle(mode === "abort" ? { every: 20 } : {});
const still = await control(run.frames);
const clock = new Set(still.changed);
const stray = run.changed.filter((c) => !clock.has(c));
const expected = mode === "abort" ? 0 : mode === "win" || mode === "link" ? 1 : 2;
const endPhase = mode === "abort" ? "aborted" : "done";
const alive = run.motion >= 0.4 * still.motion;
console.log(`${mode}: phase ${run.phase}, result ${run.result} (expected ${expected}), back on the field: ${run.onField}, frames ${run.frames}, bytes of the save changed: ${run.changed.length} (${stray.length} that the game's clock did not change); the people move (${run.motion} changed pixels against ${still.motion} with no battle): ${alive}; the player walks: ${run.walked}; the menu opens: ${run.menu}${wired ? `; answers written for the other player: ${run.injected}` : ""}`);
process.exit(run.phase === endPhase && run.result === expected && run.onField && stray.length === 0 && alive && run.walked && run.menu && (!wired || run.injected >= 2) ? 0 : 1);
