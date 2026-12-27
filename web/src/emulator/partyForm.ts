// A Pokémon from a PC box as it is when it is in a party: the 136 bytes a box keeps, then the 100 bytes of battle half (status, level, hit points and the five stats, the mail and ball
// capsule parts) that a box does not keep. The game makes that half itself when a Pokémon is taken out of a box (pokeplatinum, src/pokemon.c `Pokemon_FromBoxPokemon`, which clears the
// status, hit points and mail, then `Pokemon_CalcLevelAndStats`): the level from the experience and the species' growth table, every stat from the species' base stats, the Pokémon's
// individual values, effort values and nature, and full health. A trade needs a whole party Pokémon (the game's own trade scene, its evolution and its summary screen all read one), so
// trading a boxed Pokémon starts here. Base stats and growth are read from the player's own game file (poketool/personal), so a hack's changes and every region are followed.
// Checked against the game itself in boxTradeLab.test.ts: for every Pokémon of the test save, and for what the game's own evolution makes of forged ones.
import { findRomFile, narcMembers } from "./ndsFiles";
import { BOX_SIZE, PARTY_SIZE, blockOrder, checksum, crypt, readBoxMon } from "./pokemonBytes";

/** Where the game keeps species data: its personal archive (a file for each species, then for each form that has one), the archive of experience tables, and for each Pokémon with other
 *  forms the file of its first other form and how many other forms there are (pokeplatinum, `Pokemon_GetFormNarcIndex`: a form's file is the base plus the form's number). */
export interface PersonalSpec {
  narc: string;
  growth: string;
  /** The archive of the moves' data (the first PP of each move is in it); without it a Pokémon put in a box keeps the PP it had. */
  moves?: string;
  forms: Record<string, [first: number, others: number]>;
}

export interface Personal {
  /** Base stats (hit points, attack, defence, speed, special attack, special defence) of a species in a form, or null if it is not in the game's data. */
  base(species: number, form: number): readonly number[] | null;
  /** The two abilities a species has in a form (0 for none). */
  abilities(species: number, form: number): readonly [number, number] | null;
  /** The growth rate of a species (which experience table it uses). */
  rate(species: number): number | null;
  /** The experience each level needs, from level 0 to 100. */
  table(rate: number): readonly number[] | null;
  /** The PP a move starts with (before any PP Up), or null if the game's data has nothing on it. */
  pp(move: number): number | null;
}

const u16 = (bytes: Uint8Array, at: number) => bytes[at] | (bytes[at + 1] << 8);
const u32 = (bytes: Uint8Array, at: number) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

/** The species data out of the game file, or null if the archives are not where the table says. */
export function readPersonal(rom: Uint8Array, spec: PersonalSpec): Personal | null {
  const personalFile = findRomFile(rom, spec.narc);
  const growthFile = findRomFile(rom, spec.growth);
  const entries = personalFile ? narcMembers(personalFile) : [];
  const tables = growthFile ? narcMembers(growthFile) : [];
  const movesFile = spec.moves ? findRomFile(rom, spec.moves) : null;
  const moves = movesFile ? narcMembers(movesFile) : [];
  if (entries.length < 494 || !tables.length) return null;
  const entryOf = (species: number, form: number) => {
    const forms = spec.forms[String(species)];
    return forms && form > 0 && form <= forms[1] ? forms[0] + form : species;
  };
  return {
    base(species, form) {
      const data = entries[entryOf(species, form)];
      return data && data.length >= 20 ? Array.from(data.subarray(0, 6)) : null;
    },
    abilities(species, form) {
      const data = entries[entryOf(species, form)];
      return data && data.length >= 24 ? [data[22], data[23]] : null;
    },
    rate(species) {
      const data = entries[species];
      return data && data.length >= 20 ? data[19] : null;
    },
    table(rate) {
      const data = tables[rate];
      if (!data || data.length < 101 * 4) return null;
      return Array.from({ length: 101 }, (_, level) => u32(data, level * 4));
    },
    pp(move) {
      // A move's record is 16 bytes: its effect (2), kind, power, type, accuracy, then PP.
      const data = moves[move];
      return data && data.length >= 7 && data[6] > 0 ? data[6] : null;
    },
  };
}

/** The level an experience is, in a growth table (the game's loop: the last level whose experience is not above it). */
export function levelAt(table: readonly number[], experience: number): number {
  let level = 1;
  while (level < 100 && table[level + 1] <= experience) level++;
  return level;
}

/** How a nature changes the stats (attack, defence, speed, special attack, special defence): the natures are in rows of five, the row says what is raised and the place in it what is lowered. */
const natureChange = (nature: number, stat: number): number => {
  const up = Math.floor(nature / 5);
  const down = nature % 5;
  return up === down ? 0 : stat === up ? 1 : stat === down ? -1 : 0;
};

/** The mail and ball capsule parts of a battle half (80 bytes, after the 20 of status, level and stats) for a Pokémon that has neither, taken from one of the player's own party that
 *  holds no mail (so it is what this game writes, whatever its language and version): the mail part as it is, the ball capsule part empty. Null if no such Pokémon is there. */
export function blankKeepsakes(party: readonly Uint8Array[]): Uint8Array | null {
  const MAILS = [137, 148];
  for (const mon of party) {
    if (mon.length !== PARTY_SIZE) continue;
    const read = readBoxMon(mon.subarray(0, BOX_SIZE));
    if (read.kind !== "mon") continue;
    const stored = crypt(mon.subarray(8, BOX_SIZE), u16(mon, 6));
    const item = u16(stored, blockOrder(read.mon.pid)[0] * 32 + 2);
    if (item >= MAILS[0] && item <= MAILS[1]) continue;
    const half = crypt(mon.subarray(BOX_SIZE, PARTY_SIZE), read.mon.pid);
    const out = new Uint8Array(80);
    out.set(half.subarray(20, 76));
    return out;
  }
  return null;
}

export type Made = { ok: true; party: Uint8Array; level: number } | { ok: false; why: string };

/** The party form (236 bytes) of a boxed Pokémon (136), as the game makes it when the Pokémon is taken out of the box: full health, no status, the stats worked out. */
export function partyFormOf(box: Uint8Array, personal: Personal, keepsakes: Uint8Array): Made {
  if (box.length !== BOX_SIZE) return { ok: false, why: "that is not a boxed Pokémon" };
  if (keepsakes.length !== 80) return { ok: false, why: "the game's own empty mail could not be found" };
  const read = readBoxMon(box);
  if (read.kind !== "mon") return { ok: false, why: "that is not a whole Pokémon" };
  const { pid, species } = read.mon;
  const stored = crypt(box.subarray(8, BOX_SIZE), u16(box, 6));
  const order = blockOrder(pid);
  const a = order[0] * 32;
  const b = order[1] * 32;
  const experience = u32(stored, a + 8);
  const evs = Array.from(stored.subarray(a + 0x10, a + 0x16));
  const ivWord = u32(stored, b + 0x10);
  const ivs = [0, 5, 10, 15, 20, 25].map((shift) => (ivWord >>> shift) & 31);
  const form = stored[b + 0x18] >> 3;

  const rate = personal.rate(species);
  const table = rate === null ? null : personal.table(rate);
  const base = personal.base(species, form);
  if (!table || !base) return { ok: false, why: "the game's data has nothing on that Pokémon" };
  const level = levelAt(table, experience);

  const nature = pid % 25;
  const stat = (index: number, change: number) => {
    const plain = Math.floor(((2 * base[index] + ivs[index] + (evs[index] >> 2)) * level) / 100) + 5;
    // The nature takes a tenth off or adds one, rounded down, as the game does.
    return change > 0 ? Math.floor((plain * 110) / 100) : change < 0 ? Math.floor((plain * 90) / 100) : plain;
  };
  const maxHp = species === 292 ? 1 : Math.floor(((2 * base[0] + ivs[0] + (evs[0] >> 2)) * level) / 100) + level + 10;
  // Attack, defence, speed, special attack, special defence are the game's stat numbers 1 to 5; the nature's places run in the same order.
  const [attack, defence, speed, spAttack, spDefence] = [1, 2, 3, 4, 5].map((index) => stat(index, natureChange(nature, index - 1)));

  const half = new Uint8Array(100);
  half[4] = level;
  const put = (at: number, value: number) => { half[at] = value & 255; half[at + 1] = value >> 8; };
  put(6, maxHp);
  put(8, maxHp);
  put(10, attack);
  put(12, defence);
  put(14, speed);
  put(16, spAttack);
  put(18, spDefence);
  half.set(keepsakes, 20);

  const out = new Uint8Array(PARTY_SIZE);
  out.set(box, 0);
  out.set(crypt(half, pid), BOX_SIZE);
  return { ok: true, party: out, level };
}

/** The items that are Mail (Grass Mail to Brick Mail): a Pokémon holding one cannot be kept in a box, as the game's own PC says. */
const MAIL = [137, 148] as const;
const SHAYMIN = 492;

/** The most PP a move can have with some PP Ups (pokeplatinum, move_table.c `MoveTable_CalcMaxPP`: a fifth more of the first PP for each, three at most). */
export const maxPp = (first: number, ppUps: number): number => (first + Math.floor((first * 20 * Math.min(ppUps, 3)) / 100)) & 255;

/** What the game keeps of a Pokémon put into a PC box (pokeplatinum, pc_boxes.c `PCBoxes_TryStoreBoxMonAt`): its 136 bytes, with the PP of every move it knows filled up again
 *  (`BoxPokemon_RestorePP`, to the most the move's PP Ups allow), and a Shaymin in Sky Forme turned back to Land Forme (and the ability that goes with it chosen again, as
 *  `BoxPokemon_CalcAbility` does). A Pokémon holding Mail is refused. Takes the Pokémon's box form or its whole party form. */
export function forBox(mon: Uint8Array, personal: Personal): { ok: true; raw: Uint8Array } | { ok: false; why: string } {
  if (mon.length !== BOX_SIZE && mon.length !== PARTY_SIZE) return { ok: false, why: "that is not a Pokémon" };
  const raw = mon.slice(0, BOX_SIZE);
  const read = readBoxMon(raw);
  if (read.kind !== "mon") return { ok: false, why: "that is not a whole Pokémon" };
  const sum = u16(raw, 6);
  const stored = crypt(raw.subarray(8, BOX_SIZE), sum);
  const order = blockOrder(read.mon.pid);
  const a = order[0] * 32;
  const b = order[1] * 32;
  const item = u16(stored, a + 2);
  if (item >= MAIL[0] && item <= MAIL[1]) return { ok: false, why: "a Pokémon holding Mail cannot be kept in a box" };
  const form = stored[b + 0x18] >> 3;
  let changed = false;
  if (read.mon.species === SHAYMIN && form !== 0) {
    const abilities = personal.abilities(SHAYMIN, 0);
    if (!abilities) return { ok: false, why: "the game's data has nothing on that Pokémon" };
    stored[b + 0x18] &= 7;
    stored[a + 0x0d] = abilities[1] !== 0 && (read.mon.pid & 1) ? abilities[1] : abilities[0];
    changed = true;
  }
  // The four moves are in the second block as numbers (2 bytes each), then each one's PP (a byte each), then each one's PP Ups.
  for (let i = 0; i < 4; i++) {
    const move = u16(stored, b + i * 2);
    const first = move ? personal.pp(move) : null;
    if (first === null) continue;
    const full = maxPp(first, stored[b + 12 + i]);
    if (stored[b + 8 + i] !== full) { stored[b + 8 + i] = full; changed = true; }
  }
  if (changed) {
    const fresh = checksum(stored);
    raw[6] = fresh & 255;
    raw[7] = fresh >> 8;
    raw.set(crypt(stored, fresh), 8);
  }
  return { ok: true, raw };
}
