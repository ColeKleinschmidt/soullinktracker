// Which items the bag can vouch for. Having an item in the bag (or on a Pokémon) says you got it from the one place that gives it out, but only when there is
// exactly one such place in the whole game: a Potion in the bag could have been bought, found or given by any of eight people.
import { squash } from "./mapItems";
import type { MapPack } from "./mapPack";

/** The item numbers that can only be had one way in this pack: one row in its list of items on the ground, hidden or handed over, not sold in any shop or
    prize list, not held by a wild Pokémon, not found by Pickup or Honey Gather, and with no other way written down (itemWays: a trade, an evolution, the Underground).
    For these, "this save has had it" means "it was taken from there". */
export function soleSources(pack: MapPack): Set<number> {
  const rows = new Map<number, number>();
  for (const [, , , id] of pack.items ?? []) if (id) rows.set(id, (rows.get(id) ?? 0) + 1);

  const elsewhere = new Set<number>();
  const shops = pack.dex?.shops;
  shops?.common.forEach(([id]) => elsewhere.add(id));
  shops?.special.forEach((one) => one.items.forEach((id) => elsewhere.add(id)));
  const pickup = pack.dex?.pickup;
  [...(pickup?.common ?? []), ...(pickup?.rare ?? []), ...(pickup?.honey ?? [])].forEach((id) => elsewhere.add(id));
  Object.keys(pack.itemWays ?? {}).forEach((id) => elsewhere.add(Number(id)));
  const wildHeld = new Set(Object.values(pack.held ?? {}).flatMap((list) => list.map(([name]) => squash(name))));

  const sole = new Set<number>();
  for (const [id, count] of rows) {
    if (count !== 1 || elsewhere.has(id)) continue;
    const name = pack.itemNames?.[String(id)];
    if (name && wildHeld.has(squash(name))) continue;
    sole.add(id);
  }
  return sole;
}
