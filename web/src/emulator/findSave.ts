// Finds where a game keeps the pointer to its save data when the reader table does not say: another release of a game whose data is laid out the same (the `regions` of a table).
// The pointer's address is in the program's own variables and differs from release to release, but what it points at does not: the save's party, which starts with its size (6),
// the number of Pokémon in it, and then that many whole Pokémon whose checksums are right. That is what is looked for, so a wrong guess finds nothing rather than something wrong.
//
// It reads the first 2 MB of the game's memory once, when a game starts and its save is loaded, and again only if what it found stops being a save, and not more than every few seconds
// (the reader is asked about once a second; nothing here runs on the game's frames).
import type { Peek, ReaderGame } from "./gameReader";
import { readBoxMon } from "./pokemonBytes";

/** The program's own variables, where the pointers to the game's data are kept: the first 2 MB of main memory. */
export const STATIC_BYTES = 0x200000;
const PARTY_SLOT = 236;
const PARTY_SLOTS = 6;
const BOX_FORM = 136;

/** Whether the memory a pointer leads to is a game's save data as the table describes it: a party of up to 6, every Pokémon in it whole. */
export function looksLikeSave(peek: Peek, game: ReaderGame, pointer: number): boolean {
  const save = pointer + game.saveFromPointer;
  const header = peek(save + game.fields.party_header[0], 8);
  if (!header) return false;
  const capacity = (header[0] | (header[1] << 8) | (header[2] << 16) | (header[3] << 24)) >>> 0;
  const count = (header[4] | (header[5] << 8) | (header[6] << 16) | (header[7] << 24)) >>> 0;
  if (capacity !== PARTY_SLOTS || count < 1 || count > PARTY_SLOTS) return false;
  for (let slot = 0; slot < count; slot++) {
    const raw = peek(save + game.fields.party[0] + slot * PARTY_SLOT, BOX_FORM);
    if (!raw || readBoxMon(raw).kind !== "mon") return false;
  }
  return true;
}

/** The address of the variable that holds the pointer to the save data, or null when no game save is loaded to be found by. The lowest address is taken. */
export function findBasePointer(peek: Peek, game: ReaderGame): number | null {
  const area = peek(game.ramStart, STATIC_BYTES);
  if (!area) return null;
  const span = game.saveFromPointer + game.fields.pc[0] + game.fields.pc[1];
  const first = game.ramStart + STATIC_BYTES;
  const last = game.ramStart + game.ramBytes - span;
  const view = new DataView(area.buffer, area.byteOffset, area.byteLength);
  for (let at = 0; at + 4 <= STATIC_BYTES; at += 4) {
    const value = view.getUint32(at, true);
    if (value < first || value >= last || (value & 3) !== 0) continue;
    if (looksLikeSave(peek, game, value)) return game.ramStart + at;
  }
  return null;
}
