// Trading a Pokémon from a PC box, on the real game (docs/MULTIPLAYER_PLAN.md, "Trading from a PC box"). Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md).
// First the piece everything rests on: the battle half a boxed Pokémon gets when it is taken out (partyForm.ts) against the game's own.
import { describe, expect, it } from "vitest";
import { GameReader } from "./gameReader";
import { READER_GAMES } from "./games";
import { blankKeepsakes, partyFormOf, readPersonal } from "./partyForm";
import { BOX_SIZE, PARTY_SIZE, asReceived, blockOrder, checksum, crypt, readBoxMon, readVitals } from "./pokemonBytes";
import { LookController } from "./partyView";
import { TradeScene } from "./tradeScene";
import { applyTrade, checkTrade, keepShown, keepShownInBox, layoutFor, ownedPokemon, type Layout, type Ram, type Spot } from "./tradeStorage";
import { BIT } from "./input";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  core: { _getSymbol(id: number): number; HEAPU8: Uint8Array };
  frames(count: number, keys?: number, draw?: number): void;
  peek(address: number, length: number): Uint8Array;
  poke(address: number, bytes: Uint8Array): void;
  u32(address: number): number;
}

const pidOf = (mon: Uint8Array) => (mon[0] | (mon[1] << 8) | (mon[2] << 16) | (mon[3] << 24)) >>> 0;
/** A party Pokémon's battle half in the clear: status, level, capsule, hit points, the five stats, then the mail and the ball capsule. */
const halfOf = (mon: Uint8Array) => crypt(mon.subarray(BOX_SIZE, PARTY_SIZE), pidOf(mon));

/** What to make a Pokémon from: as Edits, but at a level (its experience is what the game's own table says for the species). */
type Make = Omit<Edits, "experience"> & { level: number };
const withExperience = (make: Make, personal: { rate(species: number): number | null; table(rate: number): readonly number[] | null }): Edits => ({ ...make, experience: personal.table(personal.rate(make.species)!)![make.level] });

interface Edits { species: number; pid: number; item: number; experience: number; evs: number[]; ivs: number[]; egg?: boolean }

/** A box Pokémon made from one the game has (the save's first), as the species, personality, item, experience, effort and individual values given. */
function forge(own: Uint8Array, edits: Edits): Uint8Array {
  const out = own.slice(0, BOX_SIZE);
  const oldPid = pidOf(out);
  const stored = crypt(out.subarray(8, BOX_SIZE), out[6] | (out[7] << 8));
  const from = blockOrder(oldPid);
  const to = blockOrder(edits.pid);
  const moved = new Uint8Array(128);
  for (let letter = 0; letter < 4; letter++) moved.set(stored.subarray(from[letter] * 32, from[letter] * 32 + 32), to[letter] * 32);
  const a = to[0] * 32;
  const b = to[1] * 32;
  const put16 = (at: number, value: number) => { moved[at] = value & 255; moved[at + 1] = (value >> 8) & 255; };
  put16(a, edits.species);
  put16(a + 2, edits.item);
  for (let shift = 0; shift < 32; shift += 8) moved[a + 8 + shift / 8] = (edits.experience >>> shift) & 255;
  edits.evs.forEach((ev, index) => { moved[a + 0x10 + index] = ev; });
  const word = edits.ivs.reduce((sum, iv, index) => sum | (iv << (5 * index)), 0) >>> 0;
  for (let shift = 0; shift < 32; shift += 8) moved[b + 0x10 + shift / 8] = (word >>> shift) & 255;
  // An Egg or not, no nickname flag, form 0.
  moved[b + 0x13] = (moved[b + 0x13] & 0x3f) | (edits.egg ? 0x40 : 0);
  moved[b + 0x18] &= 7;
  const sum = checksum(moved);
  out[0] = edits.pid & 255; out[1] = (edits.pid >>> 8) & 255; out[2] = (edits.pid >>> 16) & 255; out[3] = (edits.pid >>> 24) & 255;
  out[6] = sum & 255;
  out[7] = sum >> 8;
  out.set(crypt(moved, sum), 8);
  return out;
}

async function game() {
  const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab> };
  const g = await lab.boot();
  g.frames(90, 0, 1);
  const reader = new GameReader((address, length) => g.peek(address, length), READER_GAMES);
  const base = reader.saveBase()!;
  const layout = layoutFor(base.game, base.save)!;
  const nodeFs = "node:fs";
  const fs = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync(path: string): Uint8Array };
  const personal = readPersonal(new Uint8Array(fs.readFileSync(env.SOULLINK_ROM!)), base.game.personal!)!;
  const party = () => {
    const count = g.u32(layout.partyHeader + 4);
    return Array.from({ length: count }, (_, slot) => g.peek(layout.party + slot * PARTY_SIZE, PARTY_SIZE).slice());
  };
  return { g, base, layout, personal, party };
}

/** Experience at a level in the "medium slow" curve (what Kadabra, Machoke, Haunter and Graveler use is medium slow; the others are fast or medium fast: the test asks the game's own table). */
const EVOLVERS = [
  // species, held item, what it becomes, personality (its nature is the remainder by 25), level to be, effort values, individual values
  { name: "Kadabra to Alakazam", species: 64, item: 0, becomes: 65, pid: 0x1234abc1, level: 36, evs: [10, 252, 0, 4, 200, 30], ivs: [31, 0, 15, 20, 31, 7] },
  { name: "Machoke to Machamp", species: 67, item: 0, becomes: 68, pid: 0x2e7b0006, level: 52, evs: [252, 252, 4, 0, 0, 0], ivs: [12, 31, 31, 3, 0, 22] },
  { name: "Haunter to Gengar", species: 93, item: 0, becomes: 94, pid: 0x00c0ffee, level: 61, evs: [0, 0, 0, 252, 252, 6], ivs: [1, 2, 3, 4, 5, 6] },
  { name: "Onix with a Metal Coat to Steelix", species: 95, item: 233, becomes: 208, pid: 0x7a3d9921, level: 17, evs: [100, 0, 100, 0, 0, 0], ivs: [31, 31, 31, 31, 31, 31] },
  { name: "Poliwhirl with a King's Rock to Politoed", species: 61, item: 221, becomes: 186, pid: 0x5ebd0013, level: 100, evs: [252, 0, 0, 0, 0, 252], ivs: [0, 0, 0, 0, 0, 0] },
];

describe.skipIf(!ready)("a boxed Pokémon's battle half (the real game)", () => {
  it("reads the first PP of moves from the game's own move table", { timeout: 120_000 }, async () => {
    const { personal } = await game();
    // Tackle 35, Thunder 10, Pound 35, Hydro Pump 5, Surf 15 (the game's table; the first PP of a move is what a Pokémon starts with).
    expect([33, 87, 1, 56, 57].map((move) => personal.pp(move))).toEqual([35, 10, 35, 5, 15]);
  });

  it("is what the game made for each Pokémon of the party, from its box part alone", { timeout: 120_000 }, async () => {
    const { personal, party } = await game();
    const mons = party();
    expect(mons.length).toBeGreaterThan(0);
    const keepsakes = blankKeepsakes(mons)!;
    expect(keepsakes).not.toBeNull();
    for (const real of mons) {
      const made = partyFormOf(real.subarray(0, BOX_SIZE), personal, keepsakes);
      expect(made.ok).toBe(true);
      if (!made.ok) continue;
      const mine = halfOf(made.party);
      const theirs = halfOf(real);
      const species = (readBoxMon(real.subarray(0, BOX_SIZE)) as { mon: { species: number } }).mon.species;
      console.log(`species ${species}: level ${theirs[4]} vs ${mine[4]}; hp ${theirs[6] | (theirs[7] << 8)}/${theirs[8] | (theirs[9] << 8)} vs ${mine[8] | (mine[9] << 8)}; first 20 bytes ${Array.from(theirs.subarray(0, 20)).join(",")} vs ${Array.from(mine.subarray(0, 20)).join(",")}`);
      // Level and the five stats and full health match; the status (and so the hit points, if hurt) is whatever the player's Pokémon has now.
      expect(Array.from(mine.subarray(4, 5))).toEqual(Array.from(theirs.subarray(4, 5)));
      expect(Array.from(mine.subarray(8, 20))).toEqual(Array.from(theirs.subarray(8, 20)));
      // The mail and ball capsule parts are what the game writes for none.
      expect(Array.from(mine.subarray(20))).toEqual(Array.from(theirs.subarray(20)));
    }
  });

  // The game makes the battle half again for a Pokémon that evolves (Pokemon_CalcLevelAndStats): from its level (from its experience), its new species' base stats, its individual and
  // effort values and its nature. Forged Pokémon with all of those different are boxed forms made whole by partyForm.ts, traded through the game's own scene, and what the game made
  // of the evolved one must be what partyForm.ts makes of its box part.
  for (const one of EVOLVERS) {
    it(`makes what the game makes when it evolves: ${one.name}`, { timeout: 300_000 }, async () => {
      const { g, base, layout, personal, party } = await game();
      const own = party();
      const keepsakes = blankKeepsakes(own)!;
      const rate = personal.rate(one.species)!;
      const experience = personal.table(rate)![one.level];
      const box = forge(own[0], { species: one.species, pid: one.pid, item: one.item, experience, evs: one.evs, ivs: one.ivs });
      const made = partyFormOf(box, personal, keepsakes);
      expect(made.ok).toBe(true);
      if (!made.ok) return;
      expect(made.level).toBe(one.level);
      const arriving = asReceived(made.party)!;
      const table = { ...base.game.scene!, fieldTask: base.game.trade!.field_task };
      const ram = { read: (address: number, length: number) => g.peek(address, length), write: (address: number, bytes: Uint8Array) => { g.poke(address, bytes); return true; } };
      const fieldSystem = () => g.u32(g.u32(base.game.basePointer) + base.game.position!.field_system) >>> 0;
      const trainer = g.peek(base.save + base.game.fields.trainer[0], 0x20).slice();
      const scene = new TradeScene(ram, table, fieldSystem);
      let result: Uint8Array | null = null;
      expect(scene.begin({ sent: own[0], received: arriving.raw, trainer, background: 0 }, (mon) => { result = mon; })).toEqual({ ok: true, why: "" });
      for (let frames = 0; scene.active && frames < 20_000; frames++) {
        scene.next();
        g.frames(1, frames % 40 < 4 ? 1 << BIT.a : 0, 1);
      }
      expect(result).not.toBeNull();
      const came = result as unknown as Uint8Array;
      const read = readBoxMon(came.subarray(0, BOX_SIZE));
      expect(read.kind === "mon" ? read.mon.species : 0).toBe(one.becomes);
      const theirs = halfOf(came);
      const mine = partyFormOf(came.subarray(0, BOX_SIZE), personal, keepsakes);
      expect(mine.ok).toBe(true);
      if (!mine.ok) return;
      const ours = halfOf(mine.party);
      console.log(`${one.name}: level ${theirs[4]}; game ${Array.from(theirs.subarray(6, 20)).join(",")}; made ${Array.from(ours.subarray(6, 20)).join(",")}`);
      expect(ours[4]).toBe(theirs[4]);
      expect(Array.from(ours.subarray(6, 20))).toEqual(Array.from(theirs.subarray(6, 20)));
      expect(layout.party).toBeGreaterThan(0);
    });
  }

  // A trade with a Pokémon of a PC box in it, all the way: written (tradeStorage.ts), shown by the game's own scene with what it makes of the Pokémon, kept, the game saved through its
  // own menu, and a NEW game from that file holds it where it belongs.
  async function boxTrade(options: { give: { spot: Spot; make?: Make }; arriving: { make: Make }; expect: (fresh: { ram: Ram; layout: Layout; peek: (a: number, n: number) => Uint8Array }, before: Uint8Array) => void; becomes: number }) {
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(options?: { save?: Uint8Array | null; state?: string | null }): Promise<Lab & { save(): Uint8Array }> };
    const ramOf = (one: Lab): Ram => ({ read: (address, length) => one.peek(address, length), write: (address, bytes) => { one.poke(address, bytes); return true; } });
    const { g, base, layout, personal, party } = await game();
    const ram = ramOf(g);
    const own = party();
    const keepsakes = blankKeepsakes(own)!;
    const before = own[0];
    // What is given: a Pokémon made for the test, standing in its place in a box or, for the party, in the first slot.
    const given = options.give.make ? forge(own[0], withExperience(options.give.make, personal)) : own[0].slice(0, BOX_SIZE);
    if (options.give.spot.kind === "box") ram.write(layout.pc + (options.give.spot.box * layout.slotsPerBox + options.give.spot.slot) * BOX_SIZE, given);
    const givenWhole = options.give.spot.kind === "box" ? partyFormOf(given, personal, keepsakes) : null;
    if (givenWhole && !givenWhole.ok) throw new Error(givenWhole.why);
    // What arrives, as the other player's page sends it: the whole Pokémon (made from its box form there, if it was in a box).
    const box = forge(own[0], withExperience(options.arriving.make, personal));
    const made = partyFormOf(box, personal, keepsakes);
    if (!made.ok) throw new Error(made.why);
    const arrivingParty = asReceived(made.party)!;
    const give = { spot: options.give.spot, raw: given };
    expect(checkTrade(ram, layout, give, arrivingParty.raw, personal).ok).toBe(true);
    const sent = givenWhole?.ok ? givenWhole.party : ram.read(layout.party, PARTY_SIZE)!.slice();
    const written = applyTrade(ram, layout, give, arrivingParty.raw, personal);
    expect(written).toMatchObject({ ok: true });
    if (!written.ok) return;
    // What the scene is given is made whole from the box form alone when it goes into a box, as the worker does.
    const shownMade = options.give.spot.kind === "box" ? partyFormOf(arrivingParty.raw.subarray(0, BOX_SIZE), personal, keepsakes) : null;
    const received = shownMade && shownMade.ok ? shownMade.party : arrivingParty.raw;
    const table = { ...base.game.scene!, fieldTask: base.game.trade!.field_task };
    const fieldSystem = () => g.u32(g.u32(base.game.basePointer) + base.game.position!.field_system) >>> 0;
    const flags = () => ({ task: g.u32(fieldSystem() + base.game.trade!.field_task) >>> 0, running: g.u32(fieldSystem() + base.game.trade!.field_running_map) >>> 0 });
    const scene = new TradeScene(ram, table, fieldSystem);
    let after: Uint8Array | null = null;
    expect(scene.begin({ sent, received, trainer: g.peek(base.save + base.game.fields.trainer[0], 0x20).slice(), background: 0 }, (mon) => { after = mon; }).ok).toBe(true);
    for (let frame = 0; scene.active && frame < 20_000; frame++) {
      scene.next();
      g.frames(1, frame % 40 < 4 ? 1 << BIT.a : 0, 1);
    }
    const out = after as unknown as Uint8Array;
    expect(out).not.toBeNull();
    const kept = options.give.spot.kind === "box"
      ? keepShownInBox(ram, layout, options.give.spot, received, out, personal)
      : keepShown(ram, layout, written.slot, received, out);
    expect(kept?.species).toBe(options.becomes);
    expect(flags()).toEqual({ task: 0, running: 1 });

    // Saved through the game's own menu, then a new game from that file.
    g.frames(600, 0, 1);
    const picture = () => { const at = g.core._getSymbol(4); return g.core.HEAPU8.subarray(at, at + 256 * 384 * 4); };
    const saver = new LookController({ look: base.game.look!, ram, layout, bag: { address: base.save + base.game.fields.bag[0], length: base.game.fields.bag[1] }, flags, picture });
    let saved: { ok: boolean; why: string } | null = null;
    expect(saver.save((outcome) => { saved = outcome; }).ok).toBe(true);
    for (let i = 0; i < 5000 && saver.active; i++) {
      const step = saver.next(0);
      g.frames(1, step.control ? step.keys : 0, 1);
    }
    expect(saved).toEqual({ ok: true, why: "" });
    const file = (g as unknown as { save(): Uint8Array }).save();
    const fresh = await lab.boot({ save: file, state: null });
    const freshReader = new GameReader((address, length) => fresh.peek(address, length), READER_GAMES);
    let there: ReturnType<GameReader["saveBase"]> = null;
    for (let i = 0; i < 600 && !there; i++) {
      fresh.frames(3, i % 2 ? 1 << BIT.a : 1 << BIT.start);
      fresh.frames(20);
      const at = freshReader.saveBase();
      if (at && ownedPokemon(ramOf(fresh), layoutFor(at.game, at.save)!).length > 0) there = at;
    }
    expect(there).not.toBeNull();
    const thereLayout = layoutFor(there!.game, there!.save)!;
    options.expect({ ram: ramOf(fresh), layout: thereLayout, peek: (a, n) => fresh.peek(a, n) }, before);
  }

  const SCYTHER: Make = { species: 123, pid: 0x3141592c, item: 0, level: 30, evs: [0, 0, 0, 0, 0, 0], ivs: [20, 20, 20, 20, 20, 20] };
  const spotOf = (box: number, slot: number): Spot => ({ kind: "box", box, slot });

  it("a Pokémon given from a box is replaced, where it was, by one that evolves; the game saves it, and a new game from the file has it there and nothing else changed", { timeout: 900_000 }, async () => {
    await boxTrade({
      give: { spot: spotOf(2, 5), make: SCYTHER },
      arriving: { make: { species: 64, pid: 0x1234abc1, item: 0, level: 36, evs: [10, 252, 0, 4, 200, 30], ivs: [31, 0, 15, 20, 31, 7] } },
      becomes: 65,
      expect: ({ ram, layout }, before) => {
        const at = (box: number, slot: number) => ram.read(layout.pc + (box * layout.slotsPerBox + slot) * BOX_SIZE, BOX_SIZE)!;
        const there = readBoxMon(at(2, 5));
        expect(there.kind === "mon" ? there.mon.species : 0).toBe(65);
        // It is the one that arrived (its identity, kept through evolution), not the one given.
        expect(there.kind === "mon" && there.mon.pid).toBe(0x1234abc1);
        expect(ownedPokemon(ram, layout).filter((one) => one.spot.kind === "box").map((one) => one.mon.species)).toEqual([65]);
        // The party is what it was.
        const party = ram.read(layout.party, PARTY_SIZE)!;
        expect(readVitals(party)?.level).toBe(readVitals(before)?.level);
        const first = readBoxMon(party.subarray(0, BOX_SIZE));
        expect(first.kind === "mon" && first.mon.species).toBe(393);
      },
    });
  });

  it("a Pokémon from the other player's box arrives in the party, and evolves there, with the stats the game gives it; saved, a new game has it in the place of the one given", { timeout: 900_000 }, async () => {
    await boxTrade({
      give: { spot: { kind: "party", slot: 0 } },
      arriving: { make: { species: 67, pid: 0x2e7b0006, item: 0, level: 40, evs: [252, 252, 4, 0, 0, 0], ivs: [12, 31, 31, 3, 0, 22] } },
      becomes: 68,
      expect: ({ ram, layout }) => {
        const first = ram.read(layout.party, PARTY_SIZE)!;
        const read = readBoxMon(first.subarray(0, BOX_SIZE));
        expect(read.kind === "mon" && read.mon.species).toBe(68);
        expect(read.kind === "mon" && read.mon.pid).toBe(0x2e7b0006);
        const vitals = readVitals(first);
        expect(vitals?.level).toBe(40);
        expect(vitals && vitals.hp > 0 && vitals.hp === vitals.maxHp).toBe(true);
        // Nothing went into a box.
        expect(ownedPokemon(ram, layout).filter((one) => one.spot.kind === "box")).toEqual([]);
      },
    });
  });

  it("an Egg given from a box goes, a Pokémon arrives in its place, and the game's save holds it", { timeout: 900_000 }, async () => {
    await boxTrade({
      give: { spot: spotOf(1, 0), make: { species: 172, pid: 0x0badf00d, item: 0, level: 1, evs: [0, 0, 0, 0, 0, 0], ivs: [5, 5, 5, 5, 5, 5], egg: true } },
      arriving: { make: { species: 25, pid: 0x00c0ffee, item: 0, level: 20, evs: [0, 0, 0, 0, 0, 0], ivs: [31, 31, 31, 31, 31, 31] } },
      becomes: 25,
      expect: ({ ram, layout }) => {
        const boxed = ownedPokemon(ram, layout).filter((one) => one.spot.kind === "box");
        expect(boxed.map((one) => [one.mon.species, one.mon.isEgg])).toEqual([[25, false]]);
        expect(boxed[0].spot).toEqual({ kind: "box", box: 1, slot: 0 });
      },
    });
  });
});
