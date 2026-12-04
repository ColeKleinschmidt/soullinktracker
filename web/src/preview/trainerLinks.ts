// Links between the Trainers screen and the rest of the app.
import type { MapPack } from "./mapPack";

/** A trainer another screen wants the Trainers screen to open on. Read once, when that screen draws. */
let wanted: number | null = null;
export const showTrainer = (number: number) => { wanted = number; };
export const takeWantedTrainer = () => { const now = wanted; wanted = null; return now; };

/** The number of the trainer called this: the fight that is part of the story if there is one, else the first. */
export function trainerNamed(pack: MapPack, name: string): number | undefined {
  const rows = pack.trainers?.list.filter((row) => row[2] === name) ?? [];
  return (rows.find((row) => pack.trainers!.milestones.includes(row[0])) ?? rows[0])?.[0];
}

/** The name of the marker on the map for a place, if it has one. */
export function markerFor(pack: MapPack, place: string): string | undefined {
  const name = pack.trainers?.spots?.[place] ?? place;
  return pack.areas.some((area) => area.name === name && area.at) ? name : undefined;
}

/** What hovering over a hidden key trainer says. */
export const KEY_HINT = "Turn on Show key trainers to see this";

/** Which of the game's starters (by the order in its profile) the player has, from their own Pokémon, or null if none. */
export function starterOf(species: number[], lines: number[][]): number | null {
  const found = lines.findIndex((line) => species.some((one) => line.includes(one)));
  return found >= 0 ? found : null;
}

/** The rival's three versions of a fight, if this number is one of them. */
export const variantsOf = (pack: MapPack, number: number): number[] | undefined =>
  Object.values(pack.trainers?.variants ?? {}).find((numbers) => numbers.includes(number));

/** The version of a fight the player will meet. The rival picks the starter that beats yours: against
    the first starter his is the second, against the second the third, against the third the first. */
export function versionFor(numbers: number[], starter: number | null): number {
  return starter === null ? numbers[0] : numbers[(starter + 1) % numbers.length];
}

/** The trainers beaten, counting every version of a fight as beaten once one is. A rival fight also counts once a
    later key trainer is beaten: the game lets you lose the first one and carries on, so its flag may never be set. */
export function beatenWith(pack: MapPack, defeated: readonly number[] | undefined): Set<number> {
  const beaten = new Set(defeated ?? []);
  const fights = Object.values(pack.trainers?.variants ?? {});
  for (const numbers of fights) {
    if (numbers.some((one) => beaten.has(one))) numbers.forEach((one) => beaten.add(one));
  }
  const order = pack.trainers?.milestones ?? [];
  let later = false;
  for (let at = order.length - 1; at >= 0; at--) {
    const fight = fights.find((numbers) => numbers.includes(order[at]));
    if (later && fight) fight.forEach((one) => beaten.add(one));
    if (beaten.has(order[at])) later = true;
  }
  return beaten;
}

/** The party recorded for beating a trainer. For a fight with versions, any version's record will do. */
export function wonWith<T>(pack: MapPack, record: Record<string, T> | null | undefined, number: number): T | undefined {
  if (!record) return undefined;
  for (const one of [number, ...(variantsOf(pack, number) ?? [])]) {
    if (record[String(one)]) return record[String(one)];
  }
  return undefined;
}

/** The pack with the rival's fights under the name the player gave him in their game (the game's own text only holds a
    default). Without a name, the pack is returned as it is. */
export function withRival(pack: MapPack, name: string | null | undefined): MapPack;
export function withRival(pack: MapPack | undefined, name: string | null | undefined): MapPack | undefined;
export function withRival(pack: MapPack | undefined, name: string | null | undefined): MapPack | undefined {
  const trainers = pack?.trainers;
  if (!pack || !trainers?.variants || !name) return pack;
  const rival = new Set(Object.values(trainers.variants).flat());
  return { ...pack, trainers: { ...trainers, list: trainers.list.map((row) => (rival.has(row[0]) ? [row[0], row[1], name, row[3], row[4]] as typeof row : row)) } };
}

/** A double battle's second trainer (their class) and how many Pokémon the first one brings. */
export function pairOf(pack: MapPack, number: number): { cls: number; split: number } | undefined {
  const pair = pack.trainers?.pairs?.[String(number)] as number | [number, number] | undefined;
  if (pair === undefined) return undefined;
  return Array.isArray(pair) ? { cls: pair[0], split: pair[1] } : { cls: pair, split: 3 };
}
