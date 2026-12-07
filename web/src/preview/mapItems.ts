// The things lying about the world: what they are, which kinds there are to pick and where they sit.
import type { MapPack } from "./mapPack";

export type ItemKind = "item" | "ball" | "tm" | "hm" | "berry" | "key";

/** The kinds that can be picked, each with the item whose picture stands for it. */
export const ITEM_KINDS: readonly (readonly [ItemKind, string, string])[] = [
  ["item", "Items", "Potion"], ["ball", "Poké Balls", "Poké Ball"], ["tm", "TMs", "TM01"], ["hm", "HMs", "hm05"],
  ["berry", "Berries", "Leppa Berry"], ["key", "Key items", "Town Map"],
];

/** What one of a kind is called, for a tag on an item (Berries -> Berry). */
export const ITEM_KIND_ONE: Record<ItemKind, string> = {
  item: "Item", ball: "Poké Ball", tm: "TM", hm: "HM", berry: "Berry", key: "Key item",
};

/** The game writes some items as one word (TwistedSpoon). */
export const itemWords = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2");

/** A name with only its letters and digits, so "Black Sludge" finds "BlackSludge". */
export const squash = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Which kind an item is, by the game's own item numbers (Generation 4). */
export function kindOfItem(id: number): ItemKind {
  if (id >= 1 && id <= 16) return "ball";
  if (id >= 149 && id <= 212) return "berry";
  if (id >= 328 && id <= 419) return "tm";
  if (id >= 420 && id <= 427) return "hm";
  if (id >= 428) return "key";
  return "item";
}

/** An item as the pages show it: its name (a TM or HM with the move it teaches, "TM44 - Rest") and the picture to draw for it. */
export function itemLook(pack: MapPack, id: number): { name: string; picture: string } {
  const base = itemWords(pack.dex?.items[String(id)] ?? pack.itemNames?.[String(id)] ?? `Item ${id}`);
  const machine = pack.machines?.[String(id)];
  return machine
    ? { name: `${base} - ${machine[0]}`, picture: `${base.startsWith("HM") ? "hm" : "tm"}-${machine[1].toLowerCase()}` }
    : { name: base, picture: base };
}

/** How it can be had. */
export type ItemSource = "ground" | "hidden" | "given";
const SOURCES: ItemSource[] = ["ground", "hidden", "given"];

export interface GroundItem {
  /** Which one it is, "area:item:x:y", the key of its note and of a tick. */
  key: string;
  /** The game's own flag for it being picked up (items lying on the ground), if known. */
  flag: number | null;
  /** Who gives it or where it lies, from Bulbapedia (tools/fetch_item_notes.py). */
  note: string | null;
  area: number;
  /** Where on the overworld; null inside a cave or building. */
  at: [number, number] | null;
  /** An item in a cave or building: which map it is in (a `SubMap`) and where, in tiles of that map's picture. */
  sub: { map: number; at: [number, number] } | null;
  id: number;
  name: string;
  picture: string;
  count: number;
  kind: ItemKind;
  source: ItemSource;
}

/** Every item in the world of this pack: on the ground, hidden, or handed over by someone. */
export function groundItems(pack: MapPack): GroundItem[] {
  // The game's unused item numbers are named "???"; a script that mentions one is not handing anyone an item.
  return (pack.items ?? []).filter(([, , , id]) => !/^\?+$/.test(pack.itemNames?.[String(id)] ?? "")).map(([area, x, y, id, count, how, flag, rise, sub]) => {
    const source = SOURCES[how ?? 0] ?? "ground";
    // Older packs don't say which item a hidden one is.
    const base = id === 0 ? "Hidden item" : itemWords(pack.itemNames?.[String(id)] ?? `Item ${id}`);
    // A TM or HM is "TM27 - Return", and its disc is the colour of the move's type.
    const machine = pack.machines?.[String(id)];
    const name = machine ? `${base} - ${machine[0]}` : base;
    const disc = machine ? `${base.startsWith("HM") ? "hm" : "tm"}-${machine[1].toLowerCase()}` : undefined;
    const key = `${area}:${id}:${x ?? "-"}:${y ?? "-"}`;
    return { key, flag: flag ?? null, note: source === "given" ? pack.itemNotes?.[key] ?? null : null, area, at: x === null || y === null ? null : [x, y - (rise ?? 0)], sub: sub ? { map: sub[0], at: [sub[1], sub[2] - (rise ?? 0)] } : null, id, count, name, source, picture: id === 0 ? "Itemfinder" : disc ?? base, kind: kindOfItem(id) };
  });
}

/** What a wild Pokémon of a species may hold, and how often: [item, percent]. From the game's own data (the dex, which has
    the Pokémon of honey trees and gifts too), else from the older list in the pack. */
export function heldOf(pack: MapPack, species: number): [string, number][] {
  const one = pack.dex?.species[String(species)];
  if (!one || !pack.dex) return (pack.held?.[String(species)] ?? []).map(([item, chance]) => [itemWords(item), chance]);
  const [first, second] = one.items;
  const name = (item: number) => pack.dex!.items[String(item)] ?? "";
  if (first && first === second) return [[name(first), 100]];
  return ([[first, 50], [second, 5]] as const).filter(([item]) => item && name(item)).map(([item, chance]) => [name(item), chance]);
}
