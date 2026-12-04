// The things lying about the world: what they are, which kinds there are to switch on and where they sit.
import type { MapPack } from "./mapPack";

export type ItemKind = "item" | "ball" | "tm" | "hm" | "berry" | "key";

/** The kinds the map can show, each on its own switch. */
export const ITEM_KINDS: readonly (readonly [ItemKind, string])[] = [
  ["item", "Items"], ["ball", "Poké Balls"], ["tm", "TMs"], ["hm", "HMs"], ["berry", "Berries"], ["key", "Key items"],
];

/** Which kind an item is, by the game's own item numbers (Generation 4). */
export function kindOfItem(id: number): ItemKind {
  if (id >= 1 && id <= 16) return "ball";
  if (id >= 149 && id <= 212) return "berry";
  if (id >= 328 && id <= 419) return "tm";
  if (id >= 420 && id <= 427) return "hm";
  if (id >= 428) return "key";
  return "item";
}

export interface GroundItem {
  area: number;
  /** Where on the overworld; null inside a cave or building. */
  at: [number, number] | null;
  id: number;
  name: string;
  count: number;
  kind: ItemKind;
}

/** Every item lying in the world of this pack. */
export function groundItems(pack: MapPack): GroundItem[] {
  return (pack.items ?? []).map(([area, x, y, id, count]) => ({
    area, at: x === null || y === null ? null : [x, y], id, count,
    name: pack.itemNames?.[String(id)] ?? `Item ${id}`, kind: kindOfItem(id),
  }));
}
