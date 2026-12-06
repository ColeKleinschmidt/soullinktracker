// Which items the player already has: items lying on the ground by the game's own flags (it sets one when a ball is picked up),
// and any item by a tick the player makes (a gift, a hidden item), kept in the browser for each run.
import { useMemo, useSyncExternalStore } from "react";
import type { GroundItem } from "./mapItems";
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

export interface Taken {
  /** The game says it was picked up: nothing to tick. */
  byGame: (one: GroundItem) => boolean;
  /** Already had, by the game or by a tick. */
  has: (one: GroundItem) => boolean;
  toggle: (one: GroundItem) => void;
}

export function useTaken(): Taken {
  const { state } = usePreview();
  const run = state.runId;
  const manual = useSyncExternalStore(subscribe, () => load(run));
  const flags = state.players.mine.item_flags;
  const set = useMemo(() => new Set(flags ?? []), [flags]);
  return useMemo(() => {
    const byGame = (one: GroundItem) => one.flag !== null && set.has(one.flag);
    return { byGame, has: (one: GroundItem) => byGame(one) || manual.has(one.key), toggle: (one: GroundItem) => toggleTaken(run, one.key) };
  }, [set, manual, run]);
}
