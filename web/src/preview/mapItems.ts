// The things lying about the world: what they are, which kinds there are to pick and where they sit.
import type { MapPack } from "./mapPack";

export type ItemKind = "item" | "ball" | "tm" | "hm" | "berry" | "key" | "hidden";

/** The kinds that can be picked, each with the item whose picture stands for it. */
export const ITEM_KINDS: readonly (readonly [ItemKind, string, string])[] = [
  ["item", "Items", "Potion"], ["ball", "Poké Balls", "Poké Ball"], ["tm", "TMs", "TM01"], ["hm", "HMs", "HM01"],
  ["berry", "Berries", "Oran Berry"], ["key", "Key items", "Bicycle"], ["hidden", "Hidden", "Itemfinder"],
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

/** How it can be had. */
export type ItemSource = "ground" | "hidden" | "given";
const SOURCES: ItemSource[] = ["ground", "hidden", "given"];

export interface GroundItem {
  area: number;
  /** Where on the overworld; null inside a cave or building. */
  at: [number, number] | null;
  id: number;
  name: string;
  /** The item whose picture to draw (a hidden item's own isn't known yet). */
  picture: string;
  count: number;
  kind: ItemKind;
  source: ItemSource;
}

/** Every item in the world of this pack: on the ground, hidden, or handed over by someone. */
export function groundItems(pack: MapPack): GroundItem[] {
  return (pack.items ?? []).map(([area, x, y, id, count, how]) => {
    const source = SOURCES[how ?? 0] ?? "ground";
    const hidden = source === "hidden";
    const name = hidden ? "Hidden item" : pack.itemNames?.[String(id)] ?? `Item ${id}`;
    return {
      area, at: x === null || y === null ? null : [x, y], id, count, name, source,
      picture: hidden ? "Itemfinder" : name, kind: hidden ? "hidden" : kindOfItem(id),
    };
  });
}
