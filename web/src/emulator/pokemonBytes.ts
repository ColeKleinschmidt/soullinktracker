// A Generation 4 Pokémon as the game keeps it in memory, for the one thing a page must do with another player's Pokémon: check that what it was sent is a whole, valid Pokémon
// before it is written into the game (trading, docs/MULTIPLAYER_PLAN.md Phase 3). The layout is the one tracker/pk4.py reads (checked against pret/pokeplatinum and PKHeX); the tests
// hold a real Pokémon taken from the game's memory and what the Python reader says of it, so the two stay the same.

export const BOX_SIZE = 136;
export const PARTY_SIZE = 236;
const BLOCK_SIZE = 32;
export const MAX_SPECIES = 493;
/** The flags the game sets while it holds a Pokémon's data unencrypted for a moment (a page must never copy or write one in that state). */
const DECRYPTED_FLAGS = 0b11;

/** Indexed by ((PID >> 13) & 31) % 24: for the blocks A, B, C, D, the place each is stored. */
const BLOCK_ORDER: readonly (readonly [number, number, number, number])[] = [
  [0, 1, 2, 3], [0, 1, 3, 2], [0, 2, 1, 3], [0, 3, 1, 2], [0, 2, 3, 1], [0, 3, 2, 1], [1, 0, 2, 3], [1, 0, 3, 2],
  [2, 0, 1, 3], [3, 0, 1, 2], [2, 0, 3, 1], [3, 0, 2, 1], [1, 2, 0, 3], [1, 3, 0, 2], [2, 1, 0, 3], [3, 1, 0, 2],
  [2, 3, 0, 1], [3, 2, 0, 1], [1, 2, 3, 0], [1, 3, 2, 0], [2, 1, 3, 0], [3, 1, 2, 0], [2, 3, 1, 0], [3, 2, 1, 0],
];

/** Where each of the blocks A, B, C, D is stored for a Pokémon with this PID. */
export const blockOrder = (pid: number) => BLOCK_ORDER[((pid >>> 13) & 31) % 24];

const u16 = (bytes: Uint8Array, at: number) => bytes[at] | (bytes[at + 1] << 8);
const u32 = (bytes: Uint8Array, at: number) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

/** XOR the 16-bit words with the game's random-number sequence from `seed`. It encrypts and it decrypts. */
export function crypt(data: Uint8Array, seed: number): Uint8Array {
  const out = new Uint8Array(data.length);
  let state = seed >>> 0;
  for (let at = 0; at + 1 < data.length; at += 2) {
    // 32-bit multiply, exactly: the product is more than a double holds.
    state = (Math.imul(state, 0x41c64e6d) + 0x6073) >>> 0;
    const word = u16(data, at) ^ (state >>> 16);
    out[at] = word & 255;
    out[at + 1] = word >> 8;
  }
  return out;
}

export function checksum(blocks: Uint8Array): number {
  let sum = 0;
  for (let at = 0; at + 1 < blocks.length; at += 2) sum = (sum + u16(blocks, at)) & 0xffff;
  return sum;
}

/** What the game keeps in an empty box slot: not zeros, but the encrypted all-zero Pokémon (checksum 0 seeds the cipher), the same for every empty slot. */
export function emptyBoxMon(): Uint8Array {
  const out = new Uint8Array(BOX_SIZE);
  out.set(crypt(new Uint8Array(BOX_SIZE - 8), 0), 8);
  return out;
}

/** The same in a party slot: the box part, then the battle part (encrypted zeros keyed by the PID, 0). */
export function emptyPartyMon(): Uint8Array {
  const out = new Uint8Array(PARTY_SIZE);
  out.set(emptyBoxMon(), 0);
  out.set(crypt(new Uint8Array(PARTY_SIZE - BOX_SIZE), 0), BOX_SIZE);
  return out;
}

export interface BoxMon {
  pid: number;
  species: number;
  trainerId: number;
  secretId: number;
  isEgg: boolean;
  /** The Pokémon's identity as the tracker names it (tracker/pk4.py `key`): it survives moving, levelling, evolving and renaming. */
  key: string;
}

export type Reading = { kind: "empty" } | { kind: "bad"; why: string } | { kind: "mon"; mon: BoxMon };

const hex = (value: number, digits: number) => value.toString(16).padStart(digits, "0");

/** What a 136-byte box Pokémon is: empty, damaged (and why), or a valid Pokémon. A copy the game was in the middle of decrypting is refused, not guessed at. */
export function readBoxMon(raw: Uint8Array): Reading {
  if (raw.length < BOX_SIZE) return { kind: "bad", why: "too short" };
  const pid = u32(raw, 0);
  const flags = u16(raw, 4);
  const expected = u16(raw, 6);
  if (flags & DECRYPTED_FLAGS) return { kind: "bad", why: "caught mid-change" };
  const stored = crypt(raw.subarray(8, BOX_SIZE), expected);
  if (checksum(stored) !== expected) return { kind: "bad", why: "checksum" };
  const order = blockOrder(pid);
  const block = (letter: number) => stored.subarray(order[letter] * BLOCK_SIZE, (order[letter] + 1) * BLOCK_SIZE);
  const a = block(0);
  const species = u16(a, 0);
  if (species === 0) return { kind: "empty" };
  if (species > MAX_SPECIES) return { kind: "bad", why: "species" };
  const trainerId = u16(a, 4);
  const secretId = u16(a, 6);
  const ivWord = u32(block(1), 0x10);
  return {
    kind: "mon",
    mon: { pid, species, trainerId, secretId, isEgg: ((ivWord >>> 30) & 1) === 1, key: `${hex(pid, 8)}-${hex(secretId, 4)}${hex(trainerId, 4)}` },
  };
}

/** Whether `raw` is a slot with nothing in it (the encrypted-zero form, or all zero bytes as a never-used slot may be). */
export function isEmptySlot(raw: Uint8Array): boolean {
  if (!raw.some((byte) => byte !== 0)) return true;
  return readBoxMon(raw).kind === "empty";
}

export interface Vitals {
  hp: number;
  maxHp: number;
  level: number;
}

/** What a party Pokémon's battle half (the 100 bytes after the 136 of a box Pokémon) says of how it is: its HP and level, or null when it cannot be read. The half is encrypted with
 *  the Pokémon's own PID, but the game leaves it in the clear for a moment while it works on it, so both ways are tried and the one that is believable (no checksum here) is taken, as
 *  tracker/pk4.py does. */
export function readVitals(raw: Uint8Array): Vitals | null {
  if (raw.length < PARTY_SIZE) return null;
  const region = raw.subarray(BOX_SIZE, PARTY_SIZE);
  for (const stats of [crypt(region, u32(raw, 0)), region]) {
    const level = stats[4];
    const hp = u16(stats, 6);
    const maxHp = u16(stats, 8);
    if (level >= 1 && level <= 100 && maxHp >= 1 && maxHp <= 1000 && hp <= maxHp) return { hp, maxHp, level };
  }
  return null;
}

/** What a link trade does to the Pokémon that arrives (pokeplatinum, applications/trade_room/application.c): its friendship starts again at 70 (an egg's is its hatching, and is left), and
 *  the ball capsule it was wearing is taken off. */
export const TRADED_FRIENDSHIP = 70;

export interface Received {
  /** The 236 bytes as they go into the game. */
  raw: Uint8Array;
  species: number;
  isEgg: boolean;
  /** For the Pokédex's record of which look was seen (a Pokémon with no gender counts as male there, as the game has it). */
  female: boolean;
}

/** A party Pokémon (236 bytes) as the receiving game keeps it after a trade, or null when it is not a whole, valid one. */
export function asReceived(party: Uint8Array): Received | null {
  if (party.length !== PARTY_SIZE) return null;
  const read = readBoxMon(party.subarray(0, BOX_SIZE));
  if (read.kind !== "mon") return null;
  const out = party.slice();
  const pid = u32(out, 0);
  const blocks = crypt(out.subarray(8, BOX_SIZE), u16(out, 6));
  const order = blockOrder(pid);
  const a = order[0] * BLOCK_SIZE;
  const b = order[1] * BLOCK_SIZE;
  if (!read.mon.isEgg) blocks[a + 0x0c] = TRADED_FRIENDSHIP;
  const female = (blocks[b + 0x18] & 2) !== 0;
  const sum = checksum(blocks);
  out[6] = sum & 255;
  out[7] = sum >> 8;
  out.set(crypt(blocks, sum), 8);
  // The battle half (encrypted with the PID): the capsule is the byte after the level. Left alone when it does not read as one.
  const stats = crypt(out.subarray(BOX_SIZE, PARTY_SIZE), pid);
  if (stats[4] >= 1 && stats[4] <= 100) {
    stats[5] = 0;
    out.set(crypt(stats, pid), BOX_SIZE);
  }
  return { raw: out, species: read.mon.species, isEgg: read.mon.isEgg, female };
}
