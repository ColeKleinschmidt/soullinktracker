// Working out who is linked to whom, and which links to suggest.
import type { Link, Pokemon } from "../types";

export interface Pair {
  id: string;
  /** Missing if that Pokémon isn't on the save being played now. */
  mine?: Pokemon;
  theirs?: Pokemon;
}

export interface Suggestion {
  place: string;
  mine: Pokemon;
  theirs: Pokemon;
}

export type Side = "mine" | "theirs";

const byKey = (list: Pokemon[]) => new Map(list.map((mon) => [mon.key, mon]));

const PLACE_ORDER = { party: 0, box: 1, missing: 2 };
const rank = (pair: Pair) =>
  (pair.mine ? PLACE_ORDER[pair.mine.location] : 3) * 100 + (pair.mine?.slot ?? 99);

/** Every link with its two Pokémon, the ones in your party first. */
export function pairs(links: Link[], mine: Pokemon[], theirs: Pokemon[]): Pair[] {
  const own = byKey(mine);
  const partners = byKey(theirs);
  return links
    .map((link) => ({ id: link.id, mine: own.get(link.mine), theirs: partners.get(link.theirs) }))
    .sort((a, b) => rank(a) - rank(b));
}

export const unlinked = (list: Pokemon[], links: Link[], side: Side) => {
  const taken = new Set(links.map((link) => link[side]));
  return list.filter((mon) => !taken.has(mon.key));
};

/** An egg's met area is where it hatched, which says nothing about a pairing. */
const fromTheWild = (mon: Pokemon) =>
  !mon.is_egg && !mon.egg_location && mon.location !== "missing";

function byPlace(list: Pokemon[]) {
  const places = new Map<string, Pokemon[]>();
  for (const mon of list.filter(fromTheWild)) {
    places.set(mon.met_location, [...(places.get(mon.met_location) ?? []), mon]);
  }
  return places;
}

/**
 * Pairs met in the same area. Only offered when each player has exactly one
 * unlinked Pokémon from there; otherwise the players have to choose.
 */
export function suggestions(links: Link[], mine: Pokemon[], theirs: Pokemon[]): Suggestion[] {
  const partners = byPlace(unlinked(theirs, links, "theirs"));
  const found: Suggestion[] = [];
  for (const [place, own] of byPlace(unlinked(mine, links, "mine"))) {
    const other = partners.get(place);
    if (own.length === 1 && other?.length === 1) {
      found.push({ place, mine: own[0], theirs: other[0] });
    }
  }
  return found;
}

/** Choices for linking with `mon`: any from the same area come first. */
export const candidates = (mon: Pokemon, others: Pokemon[]) =>
  [...others].sort((a, b) =>
    Number(b.met_location === mon.met_location) - Number(a.met_location === mon.met_location)
    || PLACE_ORDER[a.location] - PLACE_ORDER[b.location]
    || (a.box ?? 0) - (b.box ?? 0) || (a.slot ?? 0) - (b.slot ?? 0));

export const whereText = (mon: Pokemon) =>
  mon.location === "party" ? "Party"
    : mon.location === "box" ? `Box ${mon.box}` : "Not found";

export const optionText = (mon: Pokemon) =>
  mon.is_egg
    ? `Egg · ${whereText(mon)}`
    : `${mon.nickname} (${mon.species}) · ${whereText(mon)} · ${mon.met_location}`;

/** The short note on a linked Pokémon's card, for each of one player's keys. */
export function linkLabels(all: Pair[], side: Side): Map<string, string> {
  const labels = new Map<string, string>();
  for (const pair of all) {
    const own = pair[side];
    const other = pair[side === "mine" ? "theirs" : "mine"];
    if (own) {
      labels.set(own.key, other ? `${other.nickname} · ${whereText(other)}`
        : "a Pokémon not in their current save");
    }
  }
  return labels;
}
