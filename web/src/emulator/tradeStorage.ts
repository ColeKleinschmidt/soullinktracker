// Where a trade writes into the game, and the writes (docs/MULTIPLAYER_PLAN.md, Phase 3). The functions work on a `Ram` (a way to read and write the game's memory), so they are
// tested without a game; the worker gives them the real one, and only calls them when the player is standing in the overworld with nothing open (GameReader.fieldIdle).
//
// What the game keeps, from pokeplatinum: the party is `{ capacity, count, 6 Pokemon of 236 bytes }` in the normal block of the save; the PC is `{ currentBox, 18 boxes of
// 30 BoxPokemon of 136 bytes }` in the boxes block. Proved on the real game (tools/lab/trade_proof.mjs): the game saves the boxes block only when `SaveData.fullSaveRequired`
// is set, and sets it itself whenever a box changes, so a write by memory sets it too, and nothing else (the save's own checksum is made by the game when it saves).
import type { ReaderGame } from "./gameReader";
import { BOX_SIZE, PARTY_SIZE, emptyPartyMon, isEmptySlot, readBoxMon, readVitals, type BoxMon } from "./pokemonBytes";

export interface Ram {
  read(address: number, length: number): Uint8Array | null;
  write(address: number, bytes: Uint8Array): boolean;
}

export type Spot = { kind: "party"; slot: number } | { kind: "box"; box: number; slot: number };

/** Where things are in memory, as addresses. */
export interface Layout {
  partyHeader: number;
  party: number;
  partySlots: number;
  pc: number;
  boxes: number;
  slotsPerBox: number;
  currentBox: number;
  fullSaveRequired: number;
}

/** The layout of a game's save at `save` (where its save data starts in memory), or null for a game with no `trade` table. */
export function layoutFor(game: ReaderGame, save: number): Layout | null {
  const trade = game.trade;
  const party = game.fields.party;
  const header = game.fields.party_header;
  const pc = game.fields.pc;
  if (!trade || !party || !header || !pc) return null;
  return {
    partyHeader: save + header[0],
    party: save + party[0],
    partySlots: trade.party_slots,
    pc: save + pc[0],
    boxes: trade.boxes,
    slotsPerBox: trade.slots_per_box,
    currentBox: save + pc[0] - trade.current_box_below_pc,
    fullSaveRequired: save - trade.full_save_required_below_save,
  };
}

const sameSpot = (a: Spot, b: Spot) => a.kind === b.kind && (a.kind === "party" ? a.slot === (b as typeof a).slot : a.box === (b as typeof a).box && a.slot === (b as typeof a).slot);
const dword = (bytes: Uint8Array) => (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0;
const word = (value: number) => Uint8Array.of(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255);

function partyCount(ram: Ram, layout: Layout): number | null {
  const header = ram.read(layout.partyHeader, 8);
  if (!header) return null;
  const capacity = dword(header.subarray(0, 4));
  const count = dword(header.subarray(4, 8));
  return capacity === layout.partySlots && count >= 0 && count <= layout.partySlots ? count : null;
}

const boxAddress = (layout: Layout, box: number, slot: number) => layout.pc + (box * layout.slotsPerBox + slot) * BOX_SIZE;
const partyAddress = (layout: Layout, slot: number) => layout.party + slot * PARTY_SIZE;

/** The 136-byte box form of what is at `spot` (a party Pokémon's first 136 bytes are its box form), or null if it cannot be read. */
export function readSpot(ram: Ram, layout: Layout, spot: Spot): Uint8Array | null {
  const raw = spot.kind === "party" ? ram.read(partyAddress(layout, spot.slot), BOX_SIZE) : ram.read(boxAddress(layout, spot.box, spot.slot), BOX_SIZE);
  return raw ? raw.slice() : null;
}

export interface Owned {
  spot: Spot;
  /** The box form, 136 bytes. */
  raw: Uint8Array;
  mon: BoxMon;
}

/** Every Pokémon the player has, party first, then each box in order (what they may offer). Damaged slots are left out. */
export function ownedPokemon(ram: Ram, layout: Layout): Owned[] {
  const out: Owned[] = [];
  const count = partyCount(ram, layout) ?? 0;
  for (let slot = 0; slot < count; slot++) {
    const spot: Spot = { kind: "party", slot };
    const raw = readSpot(ram, layout, spot);
    const read = raw && readBoxMon(raw);
    if (raw && read && read.kind === "mon") out.push({ spot, raw, mon: read.mon });
  }
  for (let box = 0; box < layout.boxes; box++) {
    for (let slot = 0; slot < layout.slotsPerBox; slot++) {
      const spot: Spot = { kind: "box", box, slot };
      const raw = readSpot(ram, layout, spot);
      const read = raw && readBoxMon(raw);
      if (raw && read && read.kind === "mon") out.push({ spot, raw, mon: read.mon });
    }
  }
  return out;
}

/** The first empty box slot, looking from the box the player has open (as the game does) round to the others. */
export function freeBoxSlot(ram: Ram, layout: Layout): { box: number; slot: number } | null {
  const current = ram.read(layout.currentBox, 4);
  const first = current && dword(current) < layout.boxes ? dword(current) : 0;
  for (let n = 0; n < layout.boxes; n++) {
    const box = (first + n) % layout.boxes;
    const raw = ram.read(boxAddress(layout, box, 0), layout.slotsPerBox * BOX_SIZE);
    if (!raw) return null;
    for (let slot = 0; slot < layout.slotsPerBox; slot++) {
      if (isEmptySlot(raw.subarray(slot * BOX_SIZE, (slot + 1) * BOX_SIZE))) return { box, slot };
    }
  }
  return null;
}

export type Trade = { ok: true; received: { box: number; slot: number }; gave: BoxMon; got: BoxMon } | { ok: false; why: string };

/** Checks everything a trade needs and writes nothing: the answer a page gives before the server lets both write. Whether `incoming` can be taken in exchange for `give` (what was at
 *  `spot` when it was offered): the same checks `applyTrade` makes, in the same order. */
export function checkTrade(ram: Ram, layout: Layout, give: { spot: Spot; raw: Uint8Array }, incoming: Uint8Array): Trade {
  return trade(ram, layout, give, incoming, false);
}

/** Hands `give` away and puts `incoming` in the game: into the slot that was given up if it was a box slot, else the first free box slot (the party is never filled by a trade), and
 *  marks the boxes as changed. Everything is checked before the first byte is written, so a refusal leaves the game as it was. */
export function applyTrade(ram: Ram, layout: Layout, give: { spot: Spot; raw: Uint8Array }, incoming: Uint8Array): Trade {
  return trade(ram, layout, give, incoming, true);
}

function trade(ram: Ram, layout: Layout, give: { spot: Spot; raw: Uint8Array }, incoming: Uint8Array, write: boolean): Trade {
  if (incoming.length !== BOX_SIZE) return { ok: false, why: "what was sent is not a Pokémon" };
  const got = readBoxMon(incoming);
  if (got.kind !== "mon") return { ok: false, why: "what was sent is not a whole Pokémon" };

  const now = readSpot(ram, layout, give.spot);
  if (!now) return { ok: false, why: "the game could not be read" };
  const gave = readBoxMon(give.raw);
  if (gave.kind !== "mon") return { ok: false, why: "the Pokémon offered is not valid" };
  // It must be exactly what was offered: the partner was shown it, and holds a copy of it.
  if (now.length !== give.raw.length || now.some((byte, i) => byte !== give.raw[i])) return { ok: false, why: "your Pokémon changed after it was offered" };

  if (ownedPokemon(ram, layout).some((one) => one.mon.key === got.mon.key && !sameSpot(one.spot, give.spot))) return { ok: false, why: "you already have that Pokémon" };

  let received: { box: number; slot: number };
  let count = 0;
  if (give.spot.kind === "box") {
    received = { box: give.spot.box, slot: give.spot.slot };
  } else {
    const have = partyCount(ram, layout);
    if (have === null || give.spot.slot >= have) return { ok: false, why: "the party could not be read" };
    if (have <= 1) return { ok: false, why: "a trainer must keep at least one Pokémon in the party" };
    count = have;
    const free = freeBoxSlot(ram, layout);
    if (!free) return { ok: false, why: "the boxes are full" };
    received = free;
  }

  if (!write) return { ok: true, received, gave: gave.mon, got: got.mon };

  // The writes. Party first (shift the rest up, empty the last slot, one fewer), then the box, then the flag that makes the game save the boxes.
  if (give.spot.kind === "party") {
    const slots = ram.read(partyAddress(layout, give.spot.slot + 1), (count - give.spot.slot - 1) * PARTY_SIZE);
    if (!slots) return { ok: false, why: "the party could not be read" };
    const shifted = new Uint8Array((count - give.spot.slot) * PARTY_SIZE);
    shifted.set(slots, 0);
    shifted.set(emptyPartyMon(), slots.length);
    if (!ram.write(partyAddress(layout, give.spot.slot), shifted)) return { ok: false, why: "the game could not be written" };
    ram.write(layout.partyHeader + 4, word(count - 1));
  }
  ram.write(boxAddress(layout, received.box, received.slot), incoming);
  ram.write(layout.fullSaveRequired, word(1));
  return { ok: true, received, gave: gave.mon, got: got.mon };
}

export interface PartyLook {
  /** The national number of each Pokémon in the party, in order (eggs 0), and which of them follows the player: the first that is not an egg and can still battle, else the first that is not an egg. Null when it cannot be told now. */
  species: number[];
  lead: number | null;
}

/** The party as far as the Pokémon that follows needs it, read straight from the game's memory (null while a slot is being rewritten, so that the next look is believed instead). */
export function partyLook(ram: Ram, layout: Layout): PartyLook | null {
  const count = partyCount(ram, layout);
  if (count === null) return null;
  const species: number[] = [];
  let alive: number | null = null;
  let first: number | null = null;
  for (let slot = 0; slot < count; slot++) {
    const raw = ram.read(partyAddress(layout, slot), PARTY_SIZE);
    const mon = raw ? readBoxMon(raw.subarray(0, BOX_SIZE)) : null;
    if (!raw || !mon) return null;
    if (mon.kind === "bad") return null;
    if (mon.kind === "empty") { species.push(0); continue; }
    if (mon.mon.isEgg) { species.push(0); continue; }
    species.push(mon.mon.species);
    if (first === null) first = mon.mon.species;
    const vitals = readVitals(raw);
    if (alive === null && (!vitals || vitals.hp > 0)) alive = mon.mon.species;
  }
  return { species, lead: alive ?? first };
}
