import { describe, expect, it } from "vitest";
import { blankKeepsakes, forBox, levelAt, maxPp, partyFormOf, type Personal } from "./partyForm";
import { BOX_SIZE, PARTY_SIZE, blockOrder, checksum, crypt, readBoxMon, readVitals } from "./pokemonBytes";

/** What a game's species data says, made up: every species has Bulbasaur's base stats but Shedinja (which has 1 hit point), a cubic experience curve, and Shaymin's two forms differ in ability. */
const DATA: Personal = {
  base: (species) => (species === 292 ? [1, 90, 45, 40, 30, 30] : [45, 49, 49, 45, 65, 65]),
  abilities: (species, form) => (species === 492 ? (form === 0 ? [30, 0] : [32, 0]) : [1, 2]),
  rate: () => 0,
  table: () => Array.from({ length: 101 }, (_, level) => level * level * level),
  // Move 33 has 35 PP, move 85 has 15, move 1 has 5.
  pp: (move) => ({ 33: 35, 85: 15, 1: 5 }[move] ?? null),
};

/** A personality with a nature (the remainder by 25: 0 Hardy, 3 Adamant, 12 Serious...). */
const pidFor = (nature: number) => 100_000_000 + nature;

interface Made { species?: number; pid?: number; experience?: number; evs?: number[]; ivs?: number[]; item?: number; form?: number; ability?: number; moves?: number[]; pp?: number[]; ppUps?: number[] }

/** A box Pokémon built as the game stores one. */
function boxMon({ species = 1, pid = pidFor(0), experience = 125000, evs = [0, 0, 0, 0, 0, 0], ivs = [31, 31, 31, 31, 31, 31], item = 0, form = 0, ability = 0, moves = [], pp = [], ppUps = [] }: Made = {}): Uint8Array {
  const plain = new Uint8Array(128);
  const view = new DataView(plain.buffer);
  const order = blockOrder(pid);
  const a = order[0] * 32;
  const b = order[1] * 32;
  view.setUint16(a, species, true);
  view.setUint16(a + 2, item, true);
  view.setUint32(a + 8, experience, true);
  plain[a + 0x0d] = ability;
  evs.forEach((ev, index) => { plain[a + 0x10 + index] = ev; });
  view.setUint32(b + 0x10, ivs.reduce((sum, iv, index) => sum | (iv << (5 * index)), 0) >>> 0, true);
  plain[b + 0x18] = form << 3;
  moves.forEach((move, index) => view.setUint16(b + index * 2, move, true));
  pp.forEach((value, index) => { plain[b + 8 + index] = value; });
  ppUps.forEach((value, index) => { plain[b + 12 + index] = value; });
  const sum = checksum(plain);
  const out = new Uint8Array(BOX_SIZE);
  new DataView(out.buffer).setUint32(0, pid, true);
  new DataView(out.buffer).setUint16(6, sum, true);
  out.set(crypt(plain, sum), 8);
  return out;
}

const KEEPSAKES = Uint8Array.from({ length: 80 }, (_, i) => (i < 56 ? 0xa0 + (i % 7) : 0));
const half = (party: Uint8Array) => crypt(party.subarray(BOX_SIZE, PARTY_SIZE), new DataView(party.buffer, party.byteOffset).getUint32(0, true));
const word = (bytes: Uint8Array, at: number) => bytes[at] | (bytes[at + 1] << 8);
/** Level, hit points, most hit points, attack, defence, speed, special attack, special defence of a made party Pokémon. */
const stats = (party: Uint8Array) => { const h = half(party); return [h[4], word(h, 6), word(h, 8), word(h, 10), word(h, 12), word(h, 14), word(h, 16), word(h, 18)]; };
const made = (mon: Uint8Array) => { const result = partyFormOf(mon, DATA, KEEPSAKES); if (!result.ok) throw new Error(result.why); return result.party; };

describe("the level an experience is", () => {
  it("is the last level whose experience has been reached, and never above 100", () => {
    const table = DATA.table(0)!;
    expect(levelAt(table, 0)).toBe(1);
    expect(levelAt(table, 124999)).toBe(49);
    expect(levelAt(table, 125000)).toBe(50);
    expect(levelAt(table, 125001)).toBe(50);
    expect(levelAt(table, 10_000_000)).toBe(100);
  });
});

describe("a boxed Pokémon made whole", () => {
  it("is the box Pokémon, then a battle half with its level, full health and its stats worked out the game's way", () => {
    const party = made(boxMon());
    expect(party.length).toBe(PARTY_SIZE);
    expect(Array.from(party.subarray(0, BOX_SIZE))).toEqual(Array.from(boxMon()));
    // Level 50, perfect individual values, no effort, a neutral nature (the remainder of the personality by 25 is 0): 120 hit points, 69, 69, 65, 85, 85.
    expect(stats(party)).toEqual([50, 120, 120, 69, 69, 65, 85, 85]);
    expect(readVitals(party)).toEqual({ hp: 120, maxHp: 120, level: 50 });
    expect(readBoxMon(party.subarray(0, BOX_SIZE)).kind).toBe("mon");
  });

  it("counts effort values by fours, and raises and lowers a stat by a tenth, rounded down", () => {
    expect(stats(made(boxMon({ evs: [252, 0, 0, 0, 0, 0] })))[2]).toBe(152);
    // Adamant is the nature 3: attack up, special attack down.
    const adamant = stats(made(boxMon({ pid: pidFor(3) })));
    expect(adamant[3]).toBe(75); // 69 * 110 / 100 = 75.9
    expect(adamant[6]).toBe(76); // 85 * 90 / 100 = 76.5
    expect([adamant[4], adamant[5], adamant[7]]).toEqual([69, 65, 85]);
    // Natures that raise and lower the same stat (Hardy, Docile, Serious, Bashful, Quirky) change nothing.
    for (const nature of [6, 12, 18, 24]) expect(stats(made(boxMon({ pid: pidFor(nature) }))).slice(3), String(nature)).toEqual([69, 69, 65, 85, 85]);
  });

  it("is Shedinja's one hit point, whatever its level", () => {
    const shedinja = stats(made(boxMon({ species: 292 })));
    expect(shedinja.slice(1, 3)).toEqual([1, 1]);
  });

  it("puts the empty mail and capsule as given, in the battle half, and a clear status and capsule", () => {
    const h = half(made(boxMon()));
    expect(Array.from(h.subarray(0, 4))).toEqual([0, 0, 0, 0]);
    expect(h[5]).toBe(0);
    expect(Array.from(h.subarray(20))).toEqual(Array.from(KEEPSAKES));
  });

  it("is refused when it is not a whole Pokémon, or the game's data has nothing on it", () => {
    expect(partyFormOf(new Uint8Array(100), DATA, KEEPSAKES)).toMatchObject({ ok: false });
    expect(partyFormOf(new Uint8Array(BOX_SIZE), DATA, KEEPSAKES)).toMatchObject({ ok: false });
    expect(partyFormOf(boxMon(), DATA, new Uint8Array(3))).toMatchObject({ ok: false });
    expect(partyFormOf(boxMon(), { ...DATA, base: () => null }, KEEPSAKES)).toMatchObject({ ok: false });
  });
});

describe("the empty mail of a game", () => {
  /** A party Pokémon made whole with the given battle half. */
  const withHalf = (item: number, keepsakes: Uint8Array) => {
    const mon = boxMon({ item });
    const out = new Uint8Array(PARTY_SIZE);
    out.set(mon);
    const body = new Uint8Array(100);
    body.set(keepsakes, 20);
    out.set(crypt(body, new DataView(mon.buffer).getUint32(0, true)), BOX_SIZE);
    return out;
  };

  it("is read from a Pokémon of the player's own party that holds no mail, and its capsule part is left empty", () => {
    const pattern = Uint8Array.from({ length: 80 }, (_, i) => i + 1);
    const found = blankKeepsakes([withHalf(140, pattern), withHalf(0, pattern)])!;
    expect(Array.from(found.subarray(0, 56))).toEqual(Array.from(pattern.subarray(0, 56)));
    expect(found.subarray(56).every((byte) => byte === 0)).toBe(true);
    // Only a Pokémon holding Mail: nothing to go by.
    expect(blankKeepsakes([withHalf(140, pattern)])).toBeNull();
    expect(blankKeepsakes([])).toBeNull();
  });
});

describe("what a box keeps", () => {
  it("is the box form, whether it is given as 136 bytes or a whole party Pokémon", () => {
    const mon = boxMon();
    const alone = forBox(mon, DATA);
    const whole = forBox(made(mon), DATA);
    expect(alone.ok && whole.ok).toBe(true);
    if (alone.ok && whole.ok) expect(Array.from(whole.raw)).toEqual(Array.from(alone.raw));
    if (alone.ok) expect(Array.from(alone.raw)).toEqual(Array.from(mon));
  });

  it("fills the PP of every move it knows again, to what its PP Ups allow, and leaves the rest alone", () => {
    const kept = forBox(boxMon({ moves: [33, 85, 1, 0], pp: [2, 0, 5, 9], ppUps: [0, 3, 1, 0] }), DATA);
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    const plain = crypt(kept.raw.subarray(8, BOX_SIZE), word(kept.raw, 6));
    const b = blockOrder(pidFor(0))[1] * 32;
    // 35 PP with no PP Up is 35; 15 with all three is 15 + 9 = 24; 5 with one is 5 + 1 = 6; no move, no PP (the 9 stays).
    expect(Array.from(plain.subarray(b + 8, b + 12))).toEqual([35, 24, 6, 9]);
    expect(checksum(plain)).toBe(word(kept.raw, 6));
    expect(maxPp(35, 3)).toBe(56);
    expect(maxPp(5, 3)).toBe(8);
    expect(maxPp(20, 9)).toBe(32);
  });

  it("keeps the PP of a move whose data the game has nothing on", () => {
    const mon = boxMon({ moves: [999], pp: [3], ppUps: [0] });
    const kept = forBox(mon, DATA);
    expect(kept.ok).toBe(true);
    if (kept.ok) expect(Array.from(kept.raw)).toEqual(Array.from(mon));
  });

  it("does not keep Mail, and turns Shaymin's Sky Forme back to its Land Forme with that form's ability", () => {
    expect(forBox(boxMon({ item: 137 }), DATA)).toMatchObject({ ok: false });
    expect(forBox(boxMon({ item: 148 }), DATA)).toMatchObject({ ok: false });
    expect(forBox(boxMon({ item: 149 }), DATA).ok).toBe(true);
    const sky = boxMon({ species: 492, form: 1, ability: 32 });
    const kept = forBox(sky, DATA);
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    const plain = crypt(kept.raw.subarray(8, BOX_SIZE), word(kept.raw, 6));
    const order = blockOrder(pidFor(0));
    expect(plain[order[1] * 32 + 0x18] >> 3).toBe(0);
    expect(plain[order[0] * 32 + 0x0d]).toBe(30);
    expect(checksum(plain)).toBe(word(kept.raw, 6));
    // A Shaymin already in its Land Forme is left exactly as it is.
    const land = boxMon({ species: 492, form: 0, ability: 30 });
    const same = forBox(land, DATA);
    if (same.ok) expect(Array.from(same.raw)).toEqual(Array.from(land));
  });
});
