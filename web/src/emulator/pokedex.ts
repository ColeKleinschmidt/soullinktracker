// Writing a Pokémon into the game's Pokédex, as the game does when one is received in a trade (pokeplatinum, src/pokedex.c Pokedex_Capture): the species is marked seen and caught, and
// which gender was seen is recorded. The Pokédex is a block of the save: a mark (0xBEEFCAFE), then the caught bits, the seen bits, and two arrays of gender bits, one bit a species.
import type { Ram } from "./tradeStorage";

const MAGIC = 0xbeefcafe;
const CAUGHT = 0x04;
const SEEN = 0x44;
const FIRST_GENDER = 0x84;
const OTHER_GENDER = 0xc4;
const MOST_SPECIES = 493;

/** Marks `species` seen and caught in the Pokédex at `dex`. Writes nothing and says false when there is no Pokédex there. */
export function registerCaught(ram: Ram, dex: number, species: number, female: boolean): boolean {
  const head = ram.read(dex, 4);
  if (!head || (head[0] | (head[1] << 8) | (head[2] << 16) | (head[3] << 24)) >>> 0 !== MAGIC) return false;
  if (!Number.isInteger(species) || species < 1 || species > MOST_SPECIES) return false;
  const index = species - 1;
  const bit = 1 << (index & 7);
  const at = (array: number) => dex + array + (index >> 3);
  const byte = (array: number) => ram.read(at(array), 1)?.[0] ?? 0;
  const set = (array: number, on: boolean) => ram.write(at(array), Uint8Array.of(on ? byte(array) | bit : byte(array) & ~bit));
  if (!(byte(SEEN) & bit)) {
    set(FIRST_GENDER, female);
    set(OTHER_GENDER, female);
  } else if (!!(byte(FIRST_GENDER) & bit) !== female) set(OTHER_GENDER, female);
  set(CAUGHT, true);
  set(SEEN, true);
  return true;
}
