// Turns what the server sends into what the screens show.
import type { Pokemon } from "../types";
import type { RunMode } from "../lib/modes";
import {
  keyFor, ownerOf, type Bond, type Moment, type Owner, type PlayerData, type Rules,
  type RunData, type RunSummary,
} from "./data";
import type { IconName } from "./icons";

export interface State {
  runId: string;
  runName: string;
  /** Every run this player is in, newest first. */
  runs: RunSummary[];
  /** Which Pokémon game the run is on, such as "platinum". */
  game: string;
  /** A Nuzlocke on one's own, or a Soul Link of two. */
  mode: RunMode;
  rules: Rules;
  rulesSet: boolean;
  missed: Record<Owner, number[]>;
  players: Record<Owner, Omit<PlayerData, "pokemon">>;
  mons: Record<string, Pokemon>;
  bonds: Bond[];
  moments: Moment[];
  partnerOnline: boolean;
  toast: { id: number; icon: IconName; text: string } | null;
}

/** Things a player can do, all saved in the database. */
export type Action =
  | { type: "link"; mine: string; theirs: string }
  | { type: "unlink"; id: string }
  | { type: "fall"; id: string }
  | { type: "missed"; area: number; missed: boolean }
  /** Undoes a fall that shouldn't have counted. */
  | { type: "revive"; id: string }
  | { type: "blame"; id: string; first: Owner }
  | { type: "rules"; rules: Partial<Rules> }
  | { type: "startRun" };

const DAY_MS = 24 * 60 * 60 * 1000;

export const dateText = (date: Date) =>
  date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

function timeOf(iso: string, now: Date): Pick<Moment, "day" | "when"> {
  const date = new Date(iso);
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const near = date.getTime() >= midnight ? "Today · "
    : date.getTime() >= midnight - DAY_MS ? "Yesterday · " : "";
  const full = date.toLocaleDateString(undefined,
    { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return { day: near + full, when: `${dateText(date)}, ${time}` };
}

/** Whole days between two times. */
export const daysBetween = (from: string, to: string) =>
  Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / DAY_MS));

/** Where a pair was met: one area, or each half's if they differ. */
const placeOf = (a: Pokemon, b: Pokemon) =>
  a.met_location === b.met_location ? a.met_location : `${a.met_location} + ${b.met_location}`;

/** A Nuzlocke has one player: no partner, no pairs, nothing linked. Screens ask this and never compare the mode's name themselves. */
export const isSolo = (state: Pick<State, "mode">) => state.mode === "nuzlocke";

export const isDown = (mon: Pokemon) => mon.location === "party" && mon.hp === 0 && !mon.is_egg;

export function fromRun(run: RunData, now = new Date()): Omit<State, "toast"> {
  const mons: Record<string, Pokemon> = {};
  const players = {} as State["players"];
  for (const [owner, { pokemon, ...player }] of [["mine", run.me], ["theirs", run.partner]] as const) {
    players[owner] = player;
    for (const mon of pokemon) {
      const key = keyFor(owner, mon.key);
      mons[key] = { ...mon, key };
    }
  }
  const solo = run.run.mode === "nuzlocke";
  const links = run.links
    .map((link) => ({ ...link, mine: keyFor("mine", link.mine), theirs: keyFor("theirs", link.theirs) }))
    .filter((link) => mons[link.mine] && mons[link.theirs]);
  // A Nuzlocke has no pairs. Each Pokémon that fell is a "bond" with itself, so that everything that marks a Pokémon as fallen (the party's KO tag, a grey picture, an area that is lost)
  // works as it does for a pair, and no screen has to be taught a second way. Nothing else is a bond there: a living Pokémon has none.
  const graves: Bond[] = solo ? (run.fallen ?? []).map((grave) => {
    const key = keyFor("mine", grave.id);
    // One the roster no longer holds (a different save was loaded) is still remembered, as it was when it fell.
    const mon = mons[key] ?? (mons[key] = { ...grave.mon, key, location: "missing" });
    const fallen = { ...mon, ...grave.mon, key };
    return {
      id: grave.id, mine: key, theirs: key, linkedAt: grave.at, place: mon.met_location,
      fallen: { at: grave.at, date: dateText(new Date(grave.at)), first: null, mons: { mine: fallen, theirs: fallen } },
    };
  }) : [];
  const bonds: Bond[] = [...graves, ...links.map((link) => {
    const fall = link.fallen;
    return {
      id: link.id, mine: link.mine, theirs: link.theirs, linkedAt: link.created_at,
      place: placeOf(mons[link.mine], mons[link.theirs]),
      fallen: fall ? {
        at: fall.at, date: dateText(new Date(fall.at)), first: fall.first,
        mons: {
          mine: { ...mons[link.mine], ...fall.mine, key: link.mine },
          theirs: { ...mons[link.theirs], ...fall.theirs, key: link.theirs },
        },
      } : undefined,
    };
  })];
  const names = (link: { mine: string; theirs: string }) =>
    `${mons[link.mine].nickname} and ${mons[link.theirs].nickname}`;
  // The history is only what the database records: pairs linking and falling (in a Nuzlocke, Pokémon falling).
  const moments: Moment[] = [
    ...graves.map((grave) => ({ id: `${grave.id}-fell`, icon: "grave" as IconName, at: grave.fallen!.at, text: `${mons[grave.mine].nickname} fell.` })),
    ...links
    .flatMap((link) => [
      { id: `${link.id}-linked`, icon: "link" as IconName, at: link.created_at,
        text: `${names(link)} linked (${placeOf(mons[link.mine], mons[link.theirs])}).` },
      ...(link.fallen ? [{ id: `${link.id}-fell`, icon: "grave" as IconName,
        at: link.fallen.at, text: `${names(link)} fell.` }] : []),
    ])]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map(({ at, ...moment }) => ({ ...moment, ...timeOf(at, now) }));
  return {
    runId: run.run.id, runName: run.run.name, runs: run.runs, game: run.run.game, mode: run.run.mode ?? "soullink",
    rules: run.rules, rulesSet: run.rulesSet, missed: run.missed, players, mons, bonds, moments,
    partnerOnline: run.partner.status === "ok",
  };
}

export type BondMood = "together" | "apart" | "resting" | "fallen";

export function moodOf(state: State, bond: Bond): BondMood {
  if (bond.fallen) return "fallen";
  const inParty = [bond.mine, bond.theirs]
    .filter((key) => state.mons[key].location === "party").length;
  return inParty === 2 ? "together" : inParty === 1 ? "apart" : "resting";
}

const bySlot = (state: State) => (a: Bond, b: Bond) =>
  (state.mons[a.mine].slot ?? 99) - (state.mons[b.mine].slot ?? 99);

/** Bonds with at least one half in a party. */
export const partyBonds = (state: State) =>
  state.bonds
    .filter((bond) => ["together", "apart"].includes(moodOf(state, bond)))
    .sort(bySlot(state));

export const livingBonds = (state: State) => state.bonds.filter((bond) => !bond.fallen);

export const bondFor = (state: State, key: string) =>
  state.bonds.find((bond) => bond.mine === key || bond.theirs === key);

/** Pokémon that can be linked: not linked yet, and still in the party or the PC (one the game no longer has, such as a catch undone by
    loading an older save, stays in the tracker's memory but is "missing"). */
export const unlinkedFor = (state: State, owner: Owner) =>
  Object.values(state.mons)
    .filter((mon) => ownerOf(mon.key) === owner && mon.location !== "missing" && mon.location !== "traded" && !bondFor(state, mon.key));
