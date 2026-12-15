import { describe, expect, it } from "vitest";
import { parseGame } from "./gameReader";
import { PARTY_SIZE, BOX_SIZE, blockOrder, checksum, crypt, emptyBoxMon, emptyPartyMon, readBoxMon } from "./pokemonBytes";
import { applyTrade, freeBoxSlot, layoutFor, ownedPokemon, partyLook, readSpot, type Layout, type Ram } from "./tradeStorage";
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
function makeMon(pid: number, species: number, trainerId = 1234, secretId = 55, egg = false): Uint8Array {
  const plain = new Uint8Array(128);
  const view = new DataView(plain.buffer);
  const order = blockOrder(pid);
  const logical = (letter: number, offset: number) => order[letter] * 32 + offset;
  view.setUint16(logical(0, 0), species, true);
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

describe("applyTrade", () => {
  const A = makeMon(0x11111111, 25), B = makeMon(0x22222222, 150), C = makeMon(0x33333333, 393), IN = makeMon(0x44444444, 6, 999, 7);

  it("puts what came into the slot a boxed Pokémon was given up from, and sets the flag", () => {
    const { ram, layout, setParty, putBox } = game();
    setParty(A);
    putBox(2, 5, B);
    const result = applyTrade(ram, layout, { spot: { kind: "box", box: 2, slot: 5 }, raw: B }, IN);
    expect(result).toMatchObject({ ok: true, received: { box: 2, slot: 5 } });
    expect(Array.from(readSpot(ram, layout, { kind: "box", box: 2, slot: 5 })!)).toEqual(Array.from(IN));
    expect(flagSet(ram, layout)).toBe(true);
    expect(ownedPokemon(ram, layout).map((one) => one.mon.species).sort((a, b) => a - b)).toEqual([6, 25]);
  });

  it("takes a Pokémon out of the party by closing the gap, and puts what came into the first free box slot from the open box", () => {
    const { ram, layout, setParty, putBox } = game();
    setParty(A, B, C);
    putBox(0, 0, makeMon(0x55555555, 1));
    ram.write(layout.currentBox, Uint8Array.of(3, 0, 0, 0));
    const result = applyTrade(ram, layout, { spot: { kind: "party", slot: 1 }, raw: B }, IN);
    expect(result).toMatchObject({ ok: true, received: { box: 3, slot: 0 } });
    const header = ram.read(layout.partyHeader, 8)!;
    expect(header[0]).toBe(6);
    expect(header[4]).toBe(2);
    expect(readBoxMon(readSpot(ram, layout, { kind: "party", slot: 0 })!)).toMatchObject({ mon: { species: 25 } });
    expect(readBoxMon(readSpot(ram, layout, { kind: "party", slot: 1 })!)).toMatchObject({ mon: { species: 393 } });
    // The place the last Pokémon was is empty again, in the game's own empty form, whole slot.
    expect(Array.from(ram.read(layout.party + 2 * PARTY_SIZE, PARTY_SIZE)!)).toEqual(Array.from(emptyPartyMon()));
    expect(Array.from(readSpot(ram, layout, { kind: "box", box: 3, slot: 0 })!)).toEqual(Array.from(IN));
    expect(flagSet(ram, layout)).toBe(true);
  });

  it("refuses, and writes nothing, when it should", () => {
    const refusals: [string, (t: ReturnType<typeof game>) => { raw: Uint8Array; spot: { kind: "party"; slot: number } | { kind: "box"; box: number; slot: number } }, Uint8Array, RegExp][] = [
      ["the last party Pokémon", ({ setParty }) => { setParty(A); return { spot: { kind: "party", slot: 0 }, raw: A }; }, IN, /at least one/],
      ["a changed Pokémon", ({ setParty }) => { setParty(A, B); return { spot: { kind: "party", slot: 1 }, raw: C }; }, IN, /changed/],
      ["something that is not a Pokémon", ({ setParty }) => { setParty(A, B); return { spot: { kind: "party", slot: 1 }, raw: B }; }, new Uint8Array(BOX_SIZE), /whole Pokémon/],
      ["a damaged Pokémon", ({ setParty }) => { setParty(A, B); return { spot: { kind: "party", slot: 1 }, raw: B }; }, (() => { const bad = IN.slice(); bad[50] ^= 1; return bad; })(), /whole Pokémon/],
      ["one they already have", ({ setParty }) => { setParty(A, B); return { spot: { kind: "party", slot: 1 }, raw: B }; }, A, /already have/],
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

  it("says when the boxes are full, and leaves the party alone", () => {
    const t = game();
    t.setParty(A, B);
    for (let box = 0; box < t.layout.boxes; box++) for (let slot = 0; slot < t.layout.slotsPerBox; slot++) t.putBox(box, slot, makeMon(0x60000000 + box * 100 + slot, 1 + ((box + slot) % 400)));
    expect(freeBoxSlot(t.ram, t.layout)).toBeNull();
    const before = t.ram.bytes.slice();
    const result = applyTrade(t.ram, t.layout, { spot: { kind: "party", slot: 1 }, raw: B }, IN);
    expect(result).toEqual({ ok: false, why: "the boxes are full" });
    expect(identical(t.ram.bytes, before)).toBe(true);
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
