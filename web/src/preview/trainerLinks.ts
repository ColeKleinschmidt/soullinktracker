// Links between the Trainers screen and the rest of the app.
import type { MapPack } from "./mapPack";

/** A trainer another screen wants the Trainers screen to open on. Read once, when that screen draws. */
let wanted: number | null = null;
export const showTrainer = (number: number) => { wanted = number; };
export const takeWantedTrainer = () => { const now = wanted; wanted = null; return now; };

/** The name of the marker on the map for a place, if it has one. */
export function markerFor(pack: MapPack, place: string): string | undefined {
  const name = pack.trainers?.spots?.[place] ?? place;
  return pack.areas.some((area) => area.name === name && area.at) ? name : undefined;
}

/** A double battle's second trainer (their class) and how many Pokémon the first one brings. */
export function pairOf(pack: MapPack, number: number): { cls: number; split: number } | undefined {
  const pair = pack.trainers?.pairs?.[String(number)] as number | [number, number] | undefined;
  if (pair === undefined) return undefined;
  return Array.isArray(pair) ? { cls: pair[0], split: pair[1] } : { cls: pair, split: 3 };
}
