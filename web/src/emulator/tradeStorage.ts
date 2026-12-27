// Where a trade writes into the game, and the writes (docs/MULTIPLAYER_PLAN.md, Phase 3). The functions work on a `Ram` (a way to read and write the game's memory), so they are
// tested without a game; the worker gives them the real one, and only calls them when the player is standing in the overworld with nothing open (GameReader.fieldIdle).
//
// What the game keeps, from pokeplatinum: the party is `{ capacity, count, 6 Pokemon of 236 bytes }` in the normal block of the save; the PC is `{ currentBox, 18 boxes of
// 30 BoxPokemon of 136 bytes }` in the boxes block. Proved on the real game (tools/lab/trade_proof.mjs): the game saves the boxes block only when `SaveData.fullSaveRequired`
// is set, and sets it itself whenever a box changes, so a write by memory sets it too, and nothing else (the save's own checksum is made by the game when it saves).
import type { ReaderGame } from "./gameReader";
import { forBox, type Personal } from "./partyForm";
import { BOX_SIZE, PARTY_SIZE, readBoxMon, readVitals, type BoxMon } from "./pokemonBytes";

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
export type Trade = { ok: true; spot: Spot; slot: number; gave: BoxMon; got: BoxMon } | { ok: false; why: string };

/** A trade as the game makes it: the Pokémon that arrives takes the place of the one given away, in the party or, for one offered from a PC box, in the same box slot (what the game does
 *  with a Pokémon put in a box: `forBox`). `give` is where it was and the 136-byte box form of what was offered from it; `incoming` is the other player's Pokémon as the 236 bytes of a
 *  party slot. `personal` (the game's species data) is needed only for a Pokémon that goes into a box. Checks everything and writes nothing: the answer a page gives before the server
 *  lets both write. */
export function checkTrade(ram: Ram, layout: Layout, give: { spot: Spot; raw: Uint8Array }, incoming: Uint8Array, personal: Personal | null = null): Trade {
  return trade(ram, layout, give, incoming, false, personal);
}

/** Makes the swap. Everything is checked before the first byte is written, so a refusal leaves the game as it was. */
export function applyTrade(ram: Ram, layout: Layout, give: { spot: Spot; raw: Uint8Array }, incoming: Uint8Array, personal: Personal | null = null): Trade {
  return trade(ram, layout, give, incoming, true, personal);
}

/** Whether a party Pokémon can battle: not an egg, and not fainted (one whose health cannot be read is taken to be able). */
const canBattle = (mon: Uint8Array): boolean => {
  const read = readBoxMon(mon.subarray(0, BOX_SIZE));
  return read.kind === "mon" && !read.mon.isEgg && (readVitals(mon)?.hp ?? 1) > 0;
};

/** The same for a Pokémon given from a PC box: what arrives goes into that very slot, as the game puts a Pokémon into a box. */
function tradeBox(ram: Ram, layout: Layout, give: { spot: { kind: "box"; box: number; slot: number }; raw: Uint8Array }, incoming: Uint8Array, got: BoxMon, write: boolean, personal: Personal | null): Trade {
  const { spot } = give;
  if (!Number.isInteger(spot.box) || !Number.isInteger(spot.slot) || spot.box < 0 || spot.box >= layout.boxes || spot.slot < 0 || spot.slot >= layout.slotsPerBox) return { ok: false, why: "that place is not in a box" };
  const now = readSpot(ram, layout, spot);
  if (!now) return { ok: false, why: "the game could not be read" };
  const gave = readBoxMon(give.raw);
  if (gave.kind !== "mon") return { ok: false, why: "the Pokémon offered is not valid" };
  if (now.length !== give.raw.length || now.some((byte, i) => byte !== give.raw[i])) return { ok: false, why: "your Pokémon changed after it was offered" };
  if (ownedPokemon(ram, layout).some((one) => one.mon.key === got.key && !sameSpot(one.spot, spot))) return { ok: false, why: "you already have that Pokémon" };
  if (!personal) return { ok: false, why: "this game's own data on its Pokémon could not be read" };
  const stored = forBox(incoming, personal);
  if (!stored.ok) return { ok: false, why: stored.why };
  if (!write) return { ok: true, spot, slot: spot.slot, gave: gave.mon, got };
  if (!ram.write(boxAddress(layout, spot.box, spot.slot), stored.raw)) return { ok: false, why: "the game could not be written" };
  ram.write(layout.fullSaveRequired, word(1));
  return { ok: true, spot, slot: spot.slot, gave: gave.mon, got };
}

function trade(ram: Ram, layout: Layout, give: { spot: Spot; raw: Uint8Array }, incoming: Uint8Array, write: boolean, personal: Personal | null): Trade {
  if (incoming.length !== PARTY_SIZE) return { ok: false, why: "what was sent is not a Pokémon" };
  const got = readBoxMon(incoming.subarray(0, BOX_SIZE));
  if (got.kind !== "mon" || !readVitals(incoming)) return { ok: false, why: "what was sent is not a whole Pokémon" };
  if (give.spot.kind === "box") return tradeBox(ram, layout, { spot: give.spot, raw: give.raw }, incoming, got.mon, write, personal);
  const slot = give.spot.slot;

  const count = partyCount(ram, layout);
  if (count === null || slot < 0 || slot >= count) return { ok: false, why: "the party could not be read" };
  const now = readSpot(ram, layout, give.spot);
  if (!now) return { ok: false, why: "the game could not be read" };
  const gave = readBoxMon(give.raw);
  if (gave.kind !== "mon") return { ok: false, why: "the Pokémon offered is not valid" };
  // It must be exactly what was offered: the partner was shown it, and holds a copy of it.
  if (now.length !== give.raw.length || now.some((byte, i) => byte !== give.raw[i])) return { ok: false, why: "your Pokémon changed after it was offered" };

  if (ownedPokemon(ram, layout).some((one) => one.mon.key === got.mon.key && !sameSpot(one.spot, give.spot))) return { ok: false, why: "you already have that Pokémon" };

  // The game does not let a trade leave a party with nothing that can battle.
  let able = canBattle(incoming);
  for (let other = 0; other < count && !able; other++) {
    if (other === slot) continue;
    const mon = ram.read(partyAddress(layout, other), PARTY_SIZE);
    able = !!mon && canBattle(mon);
  }
  if (!able) return { ok: false, why: "you would have no Pokémon that can battle" };

  if (!write) return { ok: true, spot: give.spot, slot, gave: gave.mon, got: got.mon };
  if (!ram.write(partyAddress(layout, slot), incoming)) return { ok: false, why: "the game could not be written" };
  ram.write(layout.fullSaveRequired, word(1));
  return { ok: true, spot: give.spot, slot, gave: gave.mon, got: got.mon };
}

/** After the game has played the trade (tradeScene.ts): the Pokémon it came out with (evolved, or with a move it learned) goes into the party slot of the one that arrived. Only into the
 *  slot that still holds that very Pokémon (`arrived`, as it was written there), and only a whole Pokémon of the same identity: anything else is left alone and null is said. */
export function keepShown(ram: Ram, layout: Layout, slot: number, arrived: Uint8Array, after: Uint8Array): { species: number; evolved: boolean } | null {
  if (arrived.length !== PARTY_SIZE || after.length !== PARTY_SIZE) return null;
  const was = readBoxMon(arrived.subarray(0, BOX_SIZE));
  const now = readBoxMon(after.subarray(0, BOX_SIZE));
  if (was.kind !== "mon" || now.kind !== "mon" || was.mon.key !== now.mon.key || !readVitals(after)) return null;
  const there = ram.read(partyAddress(layout, slot), BOX_SIZE);
  if (!there || there.some((byte, i) => byte !== arrived[i])) return null;
  if (!ram.write(partyAddress(layout, slot), after)) return null;
  ram.write(layout.fullSaveRequired, word(1));
  return { species: now.mon.species, evolved: now.mon.species !== was.mon.species };
}

/** The same as `keepShown` for a Pokémon that arrived in a box slot: what the game made of it (`after`, as a party Pokémon) is put into the slot, as a box Pokémon, only if the slot still
 *  holds that very Pokémon as it was written (`arrived`, the party form it was made from). */
export function keepShownInBox(ram: Ram, layout: Layout, spot: { box: number; slot: number }, arrived: Uint8Array, after: Uint8Array, personal: Personal): { species: number; evolved: boolean } | null {
  if (arrived.length !== PARTY_SIZE || after.length !== PARTY_SIZE) return null;
  const was = readBoxMon(arrived.subarray(0, BOX_SIZE));
  const now = readBoxMon(after.subarray(0, BOX_SIZE));
  if (was.kind !== "mon" || now.kind !== "mon" || was.mon.key !== now.mon.key) return null;
  const written = forBox(arrived, personal);
  const kept = forBox(after, personal);
  if (!written.ok || !kept.ok) return null;
  const there = ram.read(boxAddress(layout, spot.box, spot.slot), BOX_SIZE);
  if (!there || there.some((byte, i) => byte !== written.raw[i])) return null;
  if (!ram.write(boxAddress(layout, spot.box, spot.slot), kept.raw)) return null;
  ram.write(layout.fullSaveRequired, word(1));
  return { species: now.mon.species, evolved: now.mon.species !== was.mon.species };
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
