// Which items the player already has: items lying on the ground and hidden ones by the game's own flags (it sets one when a ball is picked up), items people
// hand over by the game's record of having given them (the server says which, as "area:item"), and failing that key items, HMs and the other items only one
// place gives out by the bag (and what their Pokémon hold: the save has ever had it, see bagItems.ts), and anything else by a
// tick the player makes, kept in the browser for each run.
import { useMemo, useSyncExternalStore } from "react";
import { soleSources } from "./bagItems";
import type { GroundItem } from "./mapItems";
import { loadedPack } from "./mapPack";
import { usePreview } from "./parts";

const PREFIX = "soullink.taken.";
const listeners = new Set<() => void>();
const cache = new Map<string, Set<string>>();

function load(run: string): Set<string> {
  let set = cache.get(run);
  if (!set) {
    try { set = new Set(JSON.parse(localStorage.getItem(PREFIX + run) ?? "[]") as string[]); } catch { set = new Set(); }
    cache.set(run, set);
  }
  return set;
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function toggleTaken(run: string, key: string) {
  const next = new Set(load(run));
  if (!next.delete(key)) next.add(key);
  cache.set(run, next);
  try { localStorage.setItem(PREFIX + run, JSON.stringify([...next])); } catch { /* private mode: it lasts until the page closes */ }
  listeners.forEach((listener) => listener());
}

export type Why = "game" | "bag" | "manual";

export interface Taken {
  /** The game says so, by its flag or by what the bag has held: nothing to tick. */
  byGame: (one: GroundItem) => boolean;
  /** How it is known to be had, if it is: the game's flag, the bag (or a Pokémon's held item), or the player's tick. */
  why: (one: GroundItem) => Why | null;
  /** Already had, by the game, the bag or a tick. */
  has: (one: GroundItem) => boolean;
  toggle: (one: GroundItem) => void;
}

export function useTaken(): Taken {
  const { state } = usePreview();
  const run = state.runId;
  const manual = useSyncExternalStore(subscribe, () => load(run));
  const flags = state.players.mine.item_flags;
  const set = useMemo(() => new Set(flags ?? []), [flags]);
  const pack = loadedPack(state.game);
  const sole = useMemo(() => (pack ? soleSources(pack) : new Set<number>()), [pack]);
  const givenKeys = state.players.mine.gifts;
  const given = useMemo(() => new Set(givenKeys ?? []), [givenKeys]);
  const seenIds = state.players.mine.items_seen;
  const seen = useMemo(() => new Set(seenIds ?? []), [seenIds]);
  return useMemo(() => {
    const why = (one: GroundItem): Why | null =>
      (one.flag !== null && set.has(one.flag)) || (one.source === "given" && given.has(`${one.area}:${one.id}`)) ? "game"
        : one.id > 0 && sole.has(one.id) && seen.has(one.id) ? "bag"
          : manual.has(one.key) ? "manual" : null;
    return {
      byGame: (one: GroundItem) => { const how = why(one); return how === "game" || how === "bag"; },
      why,
      has: (one: GroundItem) => why(one) !== null,
      toggle: (one: GroundItem) => toggleTaken(run, one.key),
    };
  }, [set, given, sole, seen, manual, run]);
}
