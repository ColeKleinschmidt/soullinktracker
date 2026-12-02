// Which row each party Pokémon sits in, and which rows are linked.
import type { Pokemon } from "../types";
import { ownerOf, type Bond, type Owner } from "./data";

export const PARTY_SIZE = 6;

/** "linked" lines partners up across from each other; "game" keeps each
    player's own party order. */
export type PartyOrder = "linked" | "game";

type Rows = (Pokemon | null)[];

/** `broken` marks a fallen pair, whose link is shown snapped. */
export interface PartyLine { bondId: string; mine: number; theirs: number; broken?: boolean }

function party(mons: Record<string, Pokemon>, owner: Owner): Rows {
  const rows: Rows = Array(PARTY_SIZE).fill(null);
  for (const mon of Object.values(mons)) {
    if (ownerOf(mon.key) === owner && mon.location === "party") rows[mon.slot! - 1] = mon;
  }
  return rows;
}

/** Moves each partner across from yours. The rest fill the gaps in game order. */
function lineUp(mine: Rows, theirs: Rows, bonds: Bond[]): Rows {
  const placed: Rows = mine.map((mon) => {
    const bond = mon && bonds.find((b) => b.mine === mon.key);
    return (bond && theirs.find((other) => other?.key === bond.theirs)) || null;
  });
  const rest = theirs.filter((mon) => mon && !placed.includes(mon));
  return placed.map((mon) => mon ?? rest.shift() ?? null);
}

export function partyRows(mons: Record<string, Pokemon>, bonds: Bond[], order: PartyOrder) {
  const mine = party(mons, "mine");
  const ownOrder = party(mons, "theirs");
  const theirs = order === "linked" ? lineUp(mine, ownOrder, bonds) : ownOrder;
  const lines: PartyLine[] = bonds.flatMap((bond) => {
    const a = mine.findIndex((mon) => mon?.key === bond.mine);
    const b = theirs.findIndex((mon) => mon?.key === bond.theirs);
    return a >= 0 && b >= 0 ? [{ bondId: bond.id, mine: a, theirs: b, ...(bond.fallen ? { broken: true } : {}) }] : [];
  });
  return { mine, theirs, lines };
}
