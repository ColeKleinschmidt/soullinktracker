// What a battle with the partner takes of a party (docs/MULTIPLAYER_PLAN.md, Phase 4; battleScene.ts, tracker/battles.py). Both pages build the battle from the same bytes, so what a player
// brings is made once, here, and sent: each Pokémon of the player's party that is not an Egg, as the game makes a Pokémon when it is taken out of a PC box (full health, no status, the
// moves' PP full again: partyForm.ts), so a battle starts the same for both however their games were left, and nothing the battle does is written to either save.
// What comes from the other page is checked whole before it is put in the game, as a trade is: the game's battle trusts the bytes it is given.
import { BOX_SIZE, PARTY_SIZE, blockOrder, crypt, readBoxMon, readVitals } from "./pokemonBytes";
import { blankKeepsakes, forBox, partyFormOf, type Personal } from "./partyForm";
import { checkParty } from "./partyView";

/** A trainer block on the line is this many bytes (the game's own trainer information, the name first). */
export const TRAINER_BYTES = 32;
/** The most moves the game numbers (Generation 4 ends at Shadow Force, 467). */
const MOST_MOVE = 467;

export type Team = { ok: true; team: Uint8Array } | { ok: false; why: string };
export type Seen = { ok: true; mons: Uint8Array[] } | { ok: false; why: string };

const no = (why: string): { ok: false; why: string } => ({ ok: false, why });

const u16 = (bytes: Uint8Array, at: number) => bytes[at] | (bytes[at + 1] << 8);

/** The party a player brings to a battle, from the Pokémon in their party slots (236 bytes each): a count byte, then the Pokémon that can battle, in order, made as above. */
export function ownTeam(party: readonly Uint8Array[], personal: Personal): Team {
  const keepsakes = blankKeepsakes(party);
  if (!keepsakes) return no("The game's own empty mail could not be found in your party.");
  const team: Uint8Array[] = [];
  for (const mon of party) {
    if (mon.length !== PARTY_SIZE) continue;
    const read = readBoxMon(mon.subarray(0, BOX_SIZE));
    if (read.kind !== "mon" || read.mon.isEgg) continue;
    // One holding Mail is refused by the PC's own rule; a battle has no such rule, so it is taken as it is (its PP is what it was).
    const boxed = forBox(mon, personal);
    const made = partyFormOf(boxed.ok ? boxed.raw : mon.slice(0, BOX_SIZE), personal, keepsakes);
    if (!made.ok) return no(made.why);
    team.push(made.party);
  }
  if (!team.length) return no("You have no Pokémon that can battle (an Egg cannot).");
  const out = new Uint8Array(1 + team.length * PARTY_SIZE);
  out[0] = team.length;
  team.forEach((mon, slot) => out.set(mon, 1 + slot * PARTY_SIZE));
  return { ok: true, team: out };
}

/** Bytes from hex text (null when it is not hex, or odd). */
export function bytesOfHex(text: unknown): Uint8Array | null {
  if (typeof text !== "string" || text.length % 2 || !/^[0-9a-fA-F]*$/.test(text)) return null;
  return Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

/** The party the other page sent, as hex: every Pokémon a whole, valid one (checksum, species, battle half), not an Egg, with hit points to fight with and at least one move the game has. */
export function readTeam(text: unknown): Seen {
  const bytes = bytesOfHex(text);
  if (!bytes || bytes.length > 1 + 6 * PARTY_SIZE) return no("That is not a party.");
  const checked = checkParty(bytes);
  if (!checked.ok) return no(`The party is not whole (${checked.why}).`);
  const mons: Uint8Array[] = [];
  for (let slot = 0; slot < checked.count; slot++) {
    const mon = bytes.slice(1 + slot * PARTY_SIZE, 1 + (slot + 1) * PARTY_SIZE);
    const read = readBoxMon(mon.subarray(0, BOX_SIZE));
    if (read.kind !== "mon") return no("The party is not whole.");
    if (read.mon.isEgg) return no("An Egg cannot battle.");
    const vitals = readVitals(mon);
    if (!vitals || vitals.hp < 1) return no("A Pokémon of the party cannot fight.");
    const stored = crypt(mon.subarray(8, BOX_SIZE), u16(mon, 6));
    const b = blockOrder(read.mon.pid)[1] * 32;
    const moves = [0, 1, 2, 3].map((index) => u16(stored, b + index * 2));
    if (!moves[0] || moves.some((move) => move > MOST_MOVE)) return no("A Pokémon of the party has no moves the game knows.");
    mons.push(mon);
  }
  return { ok: true, mons };
}

/** A trainer block from hex (32 bytes), or null. */
export function readTrainer(text: unknown): Uint8Array | null {
  const bytes = bytesOfHex(text);
  return bytes && bytes.length === TRAINER_BYTES ? bytes : null;
}
