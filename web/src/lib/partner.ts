// Wording for looking at a partner's game.
import type { GameStatus } from "../types";

/** Why the partner's Pokémon may be out of date, or null if they are live. */
export function partnerNotice(status: GameStatus, count: number, name: string): string | null {
  if (status === "ok") return null;
  return count
    ? `${name}'s game isn't live right now. These are the last Pokémon read.`
    : `Nothing from ${name}'s game yet. It appears here once they connect it.`;
}

/** What to show in an empty tab. `owner` is the partner's name, if it's theirs. */
export function emptyText(tab: string, filtering: boolean, owner?: string): string {
  if (filtering) return "No matches.";
  if (tab === "box") return owner ? `${owner}'s PC is empty.` : "Your PC is empty.";
  return owner
    ? `Nothing in ${owner}'s party yet.`
    : "No party yet. Connect your game to see it here.";
}
