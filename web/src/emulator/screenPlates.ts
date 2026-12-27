// What the page tells the game's worker to draw on the game's own party screen and summary (the bottom, touch screen of each is plain ground): the level cap on the party screen, and on a
// Pokémon's summary the Pokémon it is linked with. The page knows the run (the cap, who is linked to whom); the worker knows which screen is up and which Pokémon it shows (gameReader.ts
// `screen`), so the page sends a small table keyed by Pokémon and the worker looks the shown one up. Nothing here touches the game's memory.
import type { Pokemon } from "../types";
import type { Bond } from "../preview/data";
import { gameKey } from "../preview/data";
import type { GameScreen } from "./gameReader";

/** What the summary says about the link of the Pokémon it shows. */
export interface LinkPlate {
  /** The national number of the linked Pokémon, whose party icon is drawn. */
  icon: number | null;
  /** "Linked with Jeff's Staravia". */
  title: string;
  /** Level, hit points, state: "Lv. 34, HP 80/95, Burned". */
  sub: string;
}

export interface PlateData {
  /** The level cap now, or null when the run has no cap on. */
  cap: number | null;
  /** The link of each Pokémon that has one, by the Pokémon's key as the game's bytes make it (the same for either player's, which are told apart by who they belong to). */
  links: Record<string, LinkPlate>;
}

export const NO_PLATES: PlateData = { cap: null, links: {} };

/** How the other half of a pair is: its level and hit points, and where it is when that is not the party. */
function standing(mon: Pokemon): string {
  const parts: string[] = [`Lv. ${mon.level}`];
  if (mon.location === "traded") parts.push("traded away");
  else if (mon.location === "missing") parts.push("not in the game");
  else if (mon.hp !== null && mon.max_hp) parts.push(mon.hp === 0 ? "Fainted" : `HP ${mon.hp}/${mon.max_hp}`);
  if (mon.hp !== 0 && mon.status) parts.push(mon.status);
  if (mon.location === "box") parts.push("in the PC");
  return parts.join(", ");
}

/** The table for the worker: for each linked pair, the plate for either half (the one that looks at your Pokémon is told about the partner's, and the one that looks at the partner's, about yours). */
export function plateData(state: { mons: Record<string, Pokemon>; bonds: Bond[] }, cap: number | null, partner: string): PlateData {
  const links: Record<string, LinkPlate> = {};
  const name = (mon: Pokemon) => mon.nickname || mon.species;
  const other = partner || "your partner";
  const owns = other.endsWith("s") ? `${other}'` : `${other}'s`;
  for (const bond of state.bonds) {
    const mine = state.mons[bond.mine];
    const theirs = state.mons[bond.theirs];
    if (!mine || !theirs) continue;
    const fell = bond.fallen ? ", the pair has fallen" : "";
    links[gameKey(bond.mine)] = { icon: theirs.species_id, title: `Linked with ${owns} ${name(theirs)}`, sub: `${standing(theirs)}${fell}` };
    links[gameKey(bond.theirs)] = { icon: mine.species_id, title: `Linked with your ${name(mine)}`, sub: `${standing(mine)}${fell}` };
  }
  return { cap, links };
}

/** Which of the game's screens to draw a plate on, with the screens' reading settled: a screen of a new kind is drawn on only once it has been seen twice running (the game changes its
 *  record of the screen a little before the picture follows, through a fade, and a plate must not show on the screen being left), while a change within one kind (the next Pokémon, the next
 *  page) is followed at once, and leaving a screen takes its plate away at once. */
export class ScreenWatch {
  private last: GameScreen | null = null;
  private shown: GameScreen | null = null;

  /** Takes what the game's memory says now and returns the screen to draw on (null for none). */
  read(next: GameScreen | null): GameScreen | null {
    if (!next) this.shown = null;
    else if (next.kind === this.shown?.kind) this.shown = next;
    else this.shown = this.last?.kind === next.kind ? next : null;
    this.last = next;
    return this.shown;
  }

  forget() {
    this.last = null;
    this.shown = null;
  }
}
