import { describe, expect, it } from "vitest";
import { parseGame } from "./gameReader";
import { PARTY_SIZE, BOX_SIZE, blockOrder, checksum, crypt, emptyBoxMon, emptyPartyMon } from "./pokemonBytes";
import { applyTrade, checkTrade, keepShown, keepShownInBox, layoutFor, ownedPokemon, partyLook, type Layout, type Ram } from "./tradeStorage";
import type { Personal } from "./partyForm";
import reader from "../../../tools/data/reader_platinum.json";

const START = 0x02000000;
const SAVE = 0x02100000;

class FakeRam implements Ram {
  bytes = new Uint8Array(0x400000);
  read(address: number, length: number) {
    const at = address - START;
    return at >= 0 && at + length <= this.bytes.length ? this.bytes.slice(at, at + length) : null;
  }
  write(address: number, data: Uint8Array) {
    const at = address - START;
    if (at < 0 || at + data.length > this.bytes.length) return false;
    this.bytes.set(data, at);
    return true;
  }
}

/** A valid box Pokémon, built the way the game stores one: blocks shuffled by the PID, checksummed, encrypted with the checksum. */
function makeMon(pid: number, species: number, trainerId = 1234, secretId = 55, egg = false, extras: { item?: number; form?: number; ability?: number } = {}): Uint8Array {
  const plain = new Uint8Array(128);
  const view = new DataView(plain.buffer);
  const order = blockOrder(pid);
  const logical = (letter: number, offset: number) => order[letter] * 32 + offset;
  view.setUint16(logical(0, 0), species, true);
  view.setUint16(logical(0, 2), extras.item ?? 0, true);
  plain[logical(0, 0x0d)] = extras.ability ?? 0;
  plain[logical(1, 0x18)] = (extras.form ?? 0) << 3;
  view.setUint16(logical(0, 4), trainerId, true);
  view.setUint16(logical(0, 6), secretId, true);
  view.setUint32(logical(1, 0x10), egg ? 1 << 30 : 0, true);
  const sum = checksum(plain);
  const out = new Uint8Array(BOX_SIZE);
  new DataView(out.buffer).setUint32(0, pid, true);
  new DataView(out.buffer).setUint16(6, sum, true);
  out.set(crypt(plain, sum), 8);
  return out;
}

const partyForm = (box: Uint8Array) => { const out = emptyPartyMon(); out.set(box, 0); return out; };

function game() {
  const game = parseGame(reader);
  const layout = layoutFor(game, SAVE) as Layout;
  const ram = new FakeRam();
  // An untouched save: every box slot and party slot empty, six party places, none used.
  for (let box = 0; box < layout.boxes; box++) for (let slot = 0; slot < layout.slotsPerBox; slot++) ram.write(layout.pc + (box * layout.slotsPerBox + slot) * BOX_SIZE, emptyBoxMon());
  for (let slot = 0; slot < 6; slot++) ram.write(layout.party + slot * PARTY_SIZE, emptyPartyMon());
  const setParty = (...mons: Uint8Array[]) => {
    ram.write(layout.partyHeader, Uint8Array.of(6, 0, 0, 0, mons.length, 0, 0, 0));
    mons.forEach((mon, slot) => ram.write(layout.party + slot * PARTY_SIZE, partyForm(mon)));
  };
  const putBox = (box: number, slot: number, mon: Uint8Array) => ram.write(layout.pc + (box * layout.slotsPerBox + slot) * BOX_SIZE, mon);
  return { ram, layout, setParty, putBox };
}

/** Two whole memories the same (a comparison of arrays four million long is far too slow for toEqual). */
const identical = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
const flagSet = (ram: FakeRam, layout: Layout) => ram.read(layout.fullSaveRequired, 4)![0] === 1;

describe("the layout", () => {
  it("is where the reader table says, and the full-save flag sits just below the save", () => {
    const { layout } = game();
    expect(layout.fullSaveRequired).toBe(SAVE - 8);
    expect(layout.partyHeader).toBe(SAVE + 0x98);
    expect(layout.currentBox).toBe(layout.pc - 4);
    expect(layout.boxes * layout.slotsPerBox * BOX_SIZE).toBe(0x11ee0); // the table's pc length
  });
});

/** A party Pokémon as it comes down the line: the box form and a believable battle half. */
const arriving = (box: Uint8Array, hp = 30) => withVitals(box, hp);

describe("applyTrade", () => {
  const A = makeMon(0x11111111, 25), B = makeMon(0x22222222, 150), C = makeMon(0x33333333, 393), IN = makeMon(0x44444444, 6, 999, 7);
  const party = (slot: number) => ({ kind: "party" as const, slot });

  it("puts what came into the party slot of what was given, as the game does, and leaves the rest where it was", () => {
    const { ram, layout, setParty } = game();
    setParty(A, B, C);
    const before = ram.read(layout.party, 3 * PARTY_SIZE)!;
    const result = applyTrade(ram, layout, { spot: party(1), raw: B }, arriving(IN));
    expect(result).toMatchObject({ ok: true, slot: 1, gave: { species: 150 }, got: { species: 6 } });
    expect(ram.read(layout.partyHeader, 8)![4]).toBe(3);
    expect(Array.from(ram.read(layout.party + PARTY_SIZE, PARTY_SIZE)!)).toEqual(Array.from(arriving(IN)));
    expect(Array.from(ram.read(layout.party, PARTY_SIZE)!)).toEqual(Array.from(before.subarray(0, PARTY_SIZE)));
    expect(Array.from(ram.read(layout.party + 2 * PARTY_SIZE, PARTY_SIZE)!)).toEqual(Array.from(before.subarray(2 * PARTY_SIZE)));
    expect(flagSet(ram, layout)).toBe(true);
  });

  it("can trade the only Pokémon in the party, one for one", () => {
    const { ram, layout, setParty } = game();
    setParty(A);
    expect(applyTrade(ram, layout, { spot: party(0), raw: A }, arriving(IN)).ok).toBe(true);
    expect(ownedPokemon(ram, layout).map((one) => one.mon.species)).toEqual([6]);
  });

  it("refuses, and writes nothing, when it should", () => {
    type Give = { raw: Uint8Array; spot: { kind: "party"; slot: number } | { kind: "box"; box: number; slot: number } };
    const refusals: [string, (t: ReturnType<typeof game>) => Give, Uint8Array, RegExp][] = [
      ["a changed Pokémon", ({ setParty }) => { setParty(A, B); return { spot: party(1), raw: C }; }, arriving(IN), /changed/],
      ["a boxed Pokémon, with no data on the game's Pokémon to put one in a box", ({ setParty, putBox }) => { setParty(A); putBox(2, 5, B); return { spot: { kind: "box", box: 2, slot: 5 }, raw: B }; }, arriving(IN), /own data/],
      ["something that is not a Pokémon", ({ setParty }) => { setParty(A, B); return { spot: party(1), raw: B }; }, new Uint8Array(PARTY_SIZE), /whole Pokémon/],
      ["only the box half", ({ setParty }) => { setParty(A, B); return { spot: party(1), raw: B }; }, IN, /not a Pokémon/],
      ["a damaged Pokémon", ({ setParty }) => { setParty(A, B); return { spot: party(1), raw: B }; }, (() => { const bad = arriving(IN).slice(); bad[50] ^= 1; return bad; })(), /whole Pokémon/],
      ["one they already have", ({ setParty }) => { setParty(A, B); return { spot: party(1), raw: B }; }, arriving(A), /already have/],
      ["nothing left that can battle", ({ ram, layout, setParty }) => { setParty(A, B); ram.write(layout.party, withVitals(A, 0)); return { spot: party(1), raw: B }; }, arriving(IN, 0), /battle/],
      ["an empty slot of the party", ({ setParty }) => { setParty(A); return { spot: party(1), raw: B }; }, arriving(IN), /party/],
    ];
    for (const [label, arrange, incoming, why] of refusals) {
      const t = game();
      const give = arrange(t);
      const before = t.ram.bytes.slice();
      const result = applyTrade(t.ram, t.layout, give, incoming);
      expect(result.ok, label).toBe(false);
      if (!result.ok) expect(result.why, label).toMatch(why);
      expect(identical(t.ram.bytes, before), label).toBe(true);
    }
  });
});

/** The game's species data as far as putting a Pokémon in a box needs it. */
const DATA: Personal = {
  base: () => [50, 50, 50, 50, 50, 50],
  // Shaymin's Land Forme has Natural Cure (30), the Sky Forme Serene Grace (32).
  abilities: (species, form) => (species === 492 ? (form === 0 ? [30, 0] : [32, 0]) : [1, 2]),
  rate: () => 0,
  table: () => Array.from({ length: 101 }, (_, level) => level * level * level),
  pp: () => null,
};

describe("a Pokémon given from a PC box", () => {
  const A = makeMon(0x11111111, 25), B = makeMon(0x22222222, 150), IN = makeMon(0x44444444, 6, 999, 7);
  const inBox = (box: number, slot: number) => ({ kind: "box" as const, box, slot });
  const slotAt = (t: ReturnType<typeof game>, box: number, slot: number) => t.ram.read(t.layout.pc + (box * t.layout.slotsPerBox + slot) * BOX_SIZE, BOX_SIZE)!;

  it("is replaced, in the very slot, by the box form of what came, and nothing else changes", () => {
    const t = game();
    t.setParty(A);
    t.putBox(2, 5, B);
    t.putBox(2, 6, makeMon(0x66666666, 133));
    const before = t.ram.bytes.slice();
    const result = applyTrade(t.ram, t.layout, { spot: inBox(2, 5), raw: B }, arriving(IN), DATA);
    expect(result).toMatchObject({ ok: true, slot: 5, spot: { kind: "box", box: 2, slot: 5 }, gave: { species: 150 }, got: { species: 6 } });
    expect(Array.from(slotAt(t, 2, 5))).toEqual(Array.from(IN));
    expect(flagSet(t.ram, t.layout)).toBe(true);
    // The party, the other boxes and the Pokémon next door are as they were.
    expect(Array.from(t.ram.read(t.layout.party, 6 * PARTY_SIZE)!)).toEqual(Array.from(before.subarray(t.layout.party - START, t.layout.party - START + 6 * PARTY_SIZE)));
    expect(Array.from(slotAt(t, 2, 6))).toEqual(Array.from(makeMon(0x66666666, 133)));
    expect(ownedPokemon(t.ram, t.layout).map((one) => one.mon.species)).toEqual([25, 6, 133]);
  });

  it("does not need a Pokémon that can battle (the party is not touched)", () => {
    const t = game();
    t.setParty(withVitals(A, 0));
    t.putBox(0, 0, B);
    expect(applyTrade(t.ram, t.layout, { spot: inBox(0, 0), raw: B }, arriving(IN, 0), DATA).ok).toBe(true);
  });

  it("only checks when asked to check", () => {
    const t = game();
    t.setParty(A);
    t.putBox(1, 1, B);
    const before = t.ram.bytes.slice();
    expect(checkTrade(t.ram, t.layout, { spot: inBox(1, 1), raw: B }, arriving(IN), DATA).ok).toBe(true);
    expect(identical(t.ram.bytes, before)).toBe(true);
  });

  it("refuses, and writes nothing, when it should", () => {
    const mail = withVitals(makeMon(0x77777777, 6, 999, 7, false, { item: 140 }), 30);
    const refusals: [string, (t: ReturnType<typeof game>) => { raw: Uint8Array; spot: ReturnType<typeof inBox> }, Uint8Array, RegExp][] = [
      ["a changed Pokémon", (t) => { t.putBox(2, 5, B); return { spot: inBox(2, 5), raw: A }; }, arriving(IN), /changed/],
      ["an empty slot", () => ({ spot: inBox(2, 5), raw: B }), arriving(IN), /changed/],
      ["a box that is not there", () => ({ spot: inBox(18, 0), raw: B }), arriving(IN), /not in a box/],
      ["a place that is not in the box", () => ({ spot: inBox(0, 30), raw: B }), arriving(IN), /not in a box/],
      ["a place before the first", () => ({ spot: inBox(-1, 0), raw: B }), arriving(IN), /not in a box/],
      ["one they already have", (t) => { t.putBox(0, 0, B); t.putBox(3, 3, IN); return { spot: inBox(0, 0), raw: B }; }, arriving(IN), /already have/],
      ["something that holds Mail, which a box cannot keep", (t) => { t.putBox(0, 0, B); return { spot: inBox(0, 0), raw: B }; }, mail, /Mail/],
      ["something that is not a Pokémon", (t) => { t.putBox(0, 0, B); return { spot: inBox(0, 0), raw: B }; }, new Uint8Array(PARTY_SIZE), /whole Pokémon/],
    ];
    for (const [label, arrange, incoming, why] of refusals) {
      const t = game();
      t.setParty(A);
      const give = arrange(t);
      const before = t.ram.bytes.slice();
      const result = applyTrade(t.ram, t.layout, give, incoming, DATA);
      expect(result.ok, label).toBe(false);
      if (!result.ok) expect(result.why, label).toMatch(why);
      expect(identical(t.ram.bytes, before), label).toBe(true);
    }
  });

  it("turns a Shaymin in Sky Forme back to Land Forme in the box, as the game does, and keeps what else it is", () => {
    const sky = makeMon(0x88888888, 492, 999, 7, false, { form: 1, ability: 32 });
    const t = game();
    t.setParty(A);
    t.putBox(0, 0, B);
    expect(applyTrade(t.ram, t.layout, { spot: inBox(0, 0), raw: B }, arriving(sky), DATA).ok).toBe(true);
    const stored = slotAt(t, 0, 0);
    const plain = crypt(stored.subarray(8, BOX_SIZE), stored[6] | (stored[7] << 8));
    const order = blockOrder(0x88888888);
    expect(plain[order[1] * 32 + 0x18] >> 3).toBe(0);
    expect(plain[order[0] * 32 + 0x0d]).toBe(30);
    expect(new DataView(plain.buffer).getUint16(order[0] * 32, true)).toBe(492);
    expect(checksum(plain)).toBe(stored[6] | (stored[7] << 8));
  });

  it("keeps what the game's scene came out with, in the slot, only while the slot holds what arrived", () => {
    const arrived = () => withVitals(makeMon(0x44444444, 64, 999, 7), 30);
    const evolved = () => withVitals(makeMon(0x44444444, 65, 999, 7), 33, 33);
    const t = game();
    t.setParty(A);
    t.putBox(4, 4, B);
    applyTrade(t.ram, t.layout, { spot: inBox(4, 4), raw: B }, arrived(), DATA);
    // Something else is there now: nothing is written.
    const other = game();
    other.setParty(A);
    other.putBox(4, 4, makeMon(0x99999999, 99));
    const before = other.ram.bytes.slice();
    expect(keepShownInBox(other.ram, other.layout, { box: 4, slot: 4 }, arrived(), evolved(), DATA)).toBeNull();
    expect(identical(other.ram.bytes, before)).toBe(true);
    expect(keepShownInBox(t.ram, t.layout, { box: 4, slot: 4 }, arrived(), evolved(), DATA)).toEqual({ species: 65, evolved: true });
    expect(Array.from(slotAt(t, 4, 4))).toEqual(Array.from(makeMon(0x44444444, 65, 999, 7)));
  });
});

describe("keeping what the game's scene came out with", () => {
  const arrived = () => withVitals(makeMon(0x44444444, 64, 999, 7), 30);
  const evolved = () => withVitals(makeMon(0x44444444, 65, 999, 7), 33, 33);
  const setup = () => {
    const t = game();
    t.setParty(makeMon(0x11111111, 25), makeMon(0x22222222, 1));
    t.ram.write(t.layout.party + PARTY_SIZE, arrived());
    return t;
  };

  it("puts an evolved Pokémon in the slot of the one that arrived", () => {
    const t = setup();
    expect(keepShown(t.ram, t.layout, 1, arrived(), evolved())).toEqual({ species: 65, evolved: true });
    expect(Array.from(t.ram.read(t.layout.party + PARTY_SIZE, PARTY_SIZE)!)).toEqual(Array.from(evolved()));
    expect(flagSet(t.ram, t.layout)).toBe(true);
  });

  it("writes nothing when the slot holds something else now, or what came out is not that Pokémon", () => {
    const other = withVitals(makeMon(0x55555555, 65, 999, 7), 30);
    for (const [label, slot, after] of [["another slot", 0, evolved()], ["another Pokémon came out", 1, other], ["nothing whole", 1, new Uint8Array(PARTY_SIZE)]] as const) {
      const t = setup();
      const before = t.ram.bytes.slice();
      expect(keepShown(t.ram, t.layout, slot, arrived(), after), label).toBeNull();
      expect(identical(t.ram.bytes, before), label).toBe(true);
    }
  });
});

/** A party form with its battle half set: level, HP and most HP, encrypted with the PID as the game keeps it (or in the clear, as it does for a moment). */
function withVitals(box: Uint8Array, hp: number, maxHp = 30, clear = false): Uint8Array {
  const out = partyForm(box);
  const stats = new Uint8Array(100);
  const view = new DataView(stats.buffer);
  view.setUint8(4, 12);
  view.setUint16(6, hp, true);
  view.setUint16(8, maxHp, true);
  const pid = new DataView(box.buffer, box.byteOffset).getUint32(0, true);
  out.set(clear ? stats : crypt(stats, pid), BOX_SIZE);
  return out;
}

describe("which Pokémon follows the player", () => {
  const setup = (...forms: Uint8Array[]) => {
    const { ram, layout } = game();
    ram.write(layout.partyHeader, Uint8Array.of(6, 0, 0, 0, forms.length, 0, 0, 0));
    forms.forEach((form, slot) => ram.write(layout.party + slot * PARTY_SIZE, form));
    return { ram, layout };
  };

  it("is the first of the party, and every Pokémon of it is named for its picture to be got", () => {
    const { ram, layout } = setup(withVitals(makeMon(0x1111, 393), 20), withVitals(makeMon(0x2222, 25), 9), withVitals(makeMon(0x3333, 19), 12));
    expect(partyLook(ram, layout)).toEqual({ species: [393, 25, 19], lead: 393 });
  });

  it("is the first that can still battle when the one in front has fainted", () => {
    const { ram, layout } = setup(withVitals(makeMon(0x1111, 393), 0), withVitals(makeMon(0x2222, 25), 9));
    expect(partyLook(ram, layout)).toEqual({ species: [393, 25], lead: 25 });
  });

  it("is the first that is not an egg, and the first of all if every one has fainted", () => {
    const egg = withVitals(makeMon(0x1111, 175, 1234, 55, true), 10);
    const { ram, layout } = setup(egg, withVitals(makeMon(0x2222, 25), 9));
    expect(partyLook(ram, layout)).toEqual({ species: [0, 25], lead: 25 });
    const fainted = setup(withVitals(makeMon(0x1111, 393), 0), withVitals(makeMon(0x2222, 25), 0));
    expect(partyLook(fainted.ram, fainted.layout)).toEqual({ species: [393, 25], lead: 393 });
  });

  it("reads the battle half in the clear too (the game leaves it so for a moment), and does not call an unreadable one fainted", () => {
    const clear = setup(withVitals(makeMon(0x1111, 393), 0, 30, true), withVitals(makeMon(0x2222, 25), 9, 30, true));
    expect(partyLook(clear.ram, clear.layout)?.lead).toBe(25);
    // Nothing believable in the battle half: it is taken as able, not as fainted.
    const odd = partyForm(makeMon(0x1111, 393));
    odd.set(new Uint8Array(100).fill(0xff), BOX_SIZE);
    const unreadable = setup(odd);
    expect(partyLook(unreadable.ram, unreadable.layout)?.lead).toBe(393);
  });

  it("is nothing to say while a slot is being rewritten (so the next look is believed)", () => {
    const { ram, layout } = setup(withVitals(makeMon(0x1111, 393), 20));
    const broken = new Uint8Array(PARTY_SIZE).fill(0x5a);
    ram.write(layout.party, broken);
    expect(partyLook(ram, layout)).toBeNull();
  });
});
