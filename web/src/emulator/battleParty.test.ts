import { describe, expect, it } from "vitest";
import { bytesOfHex, ownTeam, readTeam, readTrainer } from "./battleParty";
import { partyFormOf, type Personal } from "./partyForm";
import { BOX_SIZE, PARTY_SIZE, blockOrder, checksum, crypt, readVitals } from "./pokemonBytes";

/** What a game's species data says, made up: the same base stats for every species, a cubic experience curve, 35 PP for move 33. */
const DATA: Personal = {
  base: () => [45, 49, 49, 45, 65, 65],
  abilities: () => [1, 2],
  rate: () => 0,
  table: () => Array.from({ length: 101 }, (_, level) => level * level * level),
  pp: (move) => ({ 33: 35, 85: 15 }[move] ?? null),
};

interface Made { species?: number; pid?: number; egg?: boolean; moves?: number[]; pp?: number[]; item?: number }

/** A box Pokémon built as the game stores one. */
function boxMon({ species = 1, pid = 100_000_000, egg = false, moves = [33], pp = [1], item = 0 }: Made = {}): Uint8Array {
  const plain = new Uint8Array(128);
  const view = new DataView(plain.buffer);
  const order = blockOrder(pid);
  const a = order[0] * 32;
  const b = order[1] * 32;
  view.setUint16(a, species, true);
  view.setUint16(a + 2, item, true);
  view.setUint32(a + 8, 125000, true);
  view.setUint32(b + 0x10, (0x7fffffff & 0x3fffffff) | (egg ? 1 << 30 : 0), true);
  moves.forEach((move, index) => view.setUint16(b + index * 2, move, true));
  pp.forEach((value, index) => { plain[b + 8 + index] = value; });
  const sum = checksum(plain);
  const out = new Uint8Array(BOX_SIZE);
  new DataView(out.buffer).setUint32(0, pid, true);
  new DataView(out.buffer).setUint16(6, sum, true);
  out.set(crypt(plain, sum), 8);
  return out;
}

const KEEPSAKES = Uint8Array.from({ length: 80 }, (_, i) => (i < 56 ? 0xa0 + (i % 7) : 0));
const whole = (mon: Uint8Array) => { const result = partyFormOf(mon, DATA, KEEPSAKES); if (!result.ok) throw new Error(result.why); return result.party; };
const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** The same Pokémon with its hit points set (the battle half is encrypted with the personality). */
function withHp(mon: Uint8Array, hp: number): Uint8Array {
  const out = mon.slice();
  const pid = new DataView(out.buffer).getUint32(0, true);
  const half = crypt(out.subarray(BOX_SIZE), pid);
  half[6] = hp & 255;
  half[7] = hp >> 8;
  out.set(crypt(half, pid), BOX_SIZE);
  return out;
}

describe("the party a player brings", () => {
  it("is a count byte and the Pokémon that can battle, made whole as the PC makes them: full health, the moves' PP full again", () => {
    const hurt = withHp(whole(boxMon({ pid: 100_000_001 })), 3);
    const team = ownTeam([hurt, whole(boxMon({ egg: true, pid: 100_000_002 })), whole(boxMon({ species: 4, pid: 100_000_003 }))], DATA);
    expect(team.ok).toBe(true);
    if (!team.ok) return;
    expect(team.team.length).toBe(1 + 2 * PARTY_SIZE);
    expect(team.team[0]).toBe(2);
    const first = team.team.subarray(1, 1 + PARTY_SIZE);
    expect(readVitals(first)?.hp).toBe(readVitals(first)?.maxHp);
    expect(readVitals(first)?.hp).toBeGreaterThan(3);
    // The PP (a byte after the four moves, one PP for move 33 in the made-up Pokémon) is the move's own again: 35.
    const stored = crypt(first.subarray(8, BOX_SIZE), first[6] | (first[7] << 8));
    const b = blockOrder(100_000_001)[1] * 32;
    expect(stored[b + 8]).toBe(35);
  });

  it("is refused when nothing in the party can battle", () => {
    const only = ownTeam([whole(boxMon({ egg: true }))], DATA);
    expect(only.ok).toBe(false);
    expect(ownTeam([], DATA).ok).toBe(false);
  });

  it("is taken as it is from a Pokémon holding Mail (the PC would refuse it, a battle does not)", () => {
    const mail = whole(boxMon({ item: 137, pid: 100_000_004 }));
    // No Pokémon without Mail to take the game's own empty mail from.
    expect(ownTeam([mail], DATA).ok).toBe(false);
    const team = ownTeam([mail, whole(boxMon({ pid: 100_000_005 }))], DATA);
    expect(team.ok && team.team[0]).toBe(2);
  });
});

describe("the party that comes from the other page", () => {
  const mine = () => {
    const team = ownTeam([whole(boxMon({ pid: 100_000_001 })), whole(boxMon({ species: 4, pid: 100_000_003 }))], DATA);
    if (!team.ok) throw new Error(team.why);
    return team.team;
  };

  it("is accepted when it is what ownTeam made", () => {
    const seen = readTeam(toHex(mine()));
    expect(seen.ok && seen.mons.length).toBe(2);
    expect(seen.ok && seen.mons[0].length).toBe(PARTY_SIZE);
  });

  it("is refused when it is not whole: not hex, odd, empty, a wrong size, a count that does not fit, a damaged Pokémon", () => {
    expect(readTeam(42).ok).toBe(false);
    expect(readTeam("zz").ok).toBe(false);
    expect(readTeam("0").ok).toBe(false);
    expect(readTeam("").ok).toBe(false);
    expect(readTeam("00").ok).toBe(false);
    const team = mine();
    expect(readTeam(toHex(team.subarray(0, team.length - 1))).ok).toBe(false);
    const wrongCount = team.slice();
    wrongCount[0] = 3;
    expect(readTeam(toHex(wrongCount)).ok).toBe(false);
    const damaged = team.slice();
    damaged[1 + 10] ^= 0xff;
    expect(readTeam(toHex(damaged)).ok).toBe(false);
  });

  it("is refused with an Egg, a Pokémon with no hit points, or one with no moves", () => {
    const party = (...mons: Uint8Array[]) => { const out = new Uint8Array(1 + mons.length * PARTY_SIZE); out[0] = mons.length; mons.forEach((mon, i) => out.set(mon, 1 + i * PARTY_SIZE)); return toHex(out); };
    expect(readTeam(party(whole(boxMon()))).ok).toBe(true);
    expect(readTeam(party(whole(boxMon({ egg: true })))).ok).toBe(false);
    expect(readTeam(party(withHp(whole(boxMon()), 0))).ok).toBe(false);
    expect(readTeam(party(whole(boxMon({ moves: [] })))).ok).toBe(false);
    expect(readTeam(party(whole(boxMon({ moves: [33, 9999] })))).ok).toBe(false);
  });

  it("holds at most six Pokémon", () => {
    const one = whole(boxMon());
    const out = new Uint8Array(1 + 7 * PARTY_SIZE);
    out[0] = 7;
    for (let i = 0; i < 7; i++) out.set(one, 1 + i * PARTY_SIZE);
    expect(readTeam(toHex(out)).ok).toBe(false);
  });
});

describe("hex and trainers", () => {
  it("reads hex both cases and nothing else", () => {
    expect(Array.from(bytesOfHex("00ffA0")!)).toEqual([0, 255, 160]);
    expect(bytesOfHex("0")).toBeNull();
    expect(bytesOfHex("0g")).toBeNull();
    expect(bytesOfHex(null)).toBeNull();
  });

  it("takes a trainer block of 32 bytes, no other size", () => {
    expect(readTrainer("ab".repeat(32))?.length).toBe(32);
    expect(readTrainer("ab".repeat(31))).toBeNull();
    expect(readTrainer("ab".repeat(33))).toBeNull();
    expect(readTrainer(5)).toBeNull();
  });
});
