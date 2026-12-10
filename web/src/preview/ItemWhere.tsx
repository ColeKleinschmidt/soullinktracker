// Where to get an item, in two blocks: where it is sold (the shops grouped by how they sell it) and where it lies or who gives it (a card
// for each place, the note set apart). Shared by an item's page and by the page of a move a TM or HM teaches.
import { useMemo, type ReactNode } from "react";
import { AreaPlate } from "./AreaPlate";
import { Button, usePreview } from "./parts";
import { Icon } from "./icons";
import { ItemNote } from "./ItemNote";
import { groundItems, itemWords, type GroundItem } from "./mapItems";
import type { MapPack } from "./mapPack";
import { useTaken } from "./taken";

const HOW = ["On the ground", "Hidden", "Given to you"] as const;

/** What the badges you have decide in a shop: the common stock grows, and an item is sold once you have this many. */
const needs = (badges: number) => badges === 0 ? "from the start" : `with ${badges} badge${badges === 1 ? "" : "s"}`;

export function Block({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="section-bar">{title}{count !== undefined && <> <span className="text-muted">{count}</span></>}</h3>
      {children}
    </section>
  );
}


export interface Where {
  lying: { area: string; count: number; how: Set<number>; notes: string[]; things: GroundItem[] }[];
  /** `money`: sold for Poké Dollars (its page shows the price); false for a prize counter, whose note is the price in coins or Battle Points. */
  shops: { place: string; label: string; note: string; money: boolean }[];
  soldBy: { key: string; label: string; note: string; places: string[] }[];
}

/** Where an item is sold and where it lies, from the pack. */
export function useWhere(pack: MapPack, item: number): Where {
  const dex = pack.dex!;
  // Each area it lies in, with how, what the wiki says about it, and whether you already have all of them there.
  const lying = useMemo(() => {
    const by = new Map<number, { area: string; count: number; how: Set<number>; notes: string[]; things: GroundItem[] }>();
    for (const thing of groundItems(pack)) {
      if (thing.id !== item) continue;
      const one = by.get(thing.area) ?? { area: pack.areas.find((a) => a.id === thing.area)?.name ?? `Area ${thing.area}`, count: 0, how: new Set<number>(), notes: [], things: [] };
      one.count += thing.count;
      one.how.add(thing.source === "hidden" ? 1 : thing.source === "given" ? 2 : 0);
      if (thing.note && !one.notes.includes(thing.note)) one.notes.push(thing.note);
      one.things.push(thing);
      by.set(thing.area, one);
    }
    return [...by.values()];
  }, [pack, item]);

  // Where it is sold: the common stock (with the badges each shop needs) and the shops with a stock of their own.
  const shops = useMemo(() => {
    const found: Where["shops"] = [];
    const sold = dex.shops?.common.find(([id]) => id === item);
    if (sold && dex.shops) {
      const badges = dex.shops.stepBadges[sold[1] - 1] ?? 0;
      for (const place of dex.shops.commonPlaces) found.push({ place, label: "Poké Mart", note: needs(badges), money: true });
    }
    for (const shop of dex.shops?.special ?? []) {
      const at = shop.items.indexOf(item);
      if (at < 0) continue;
      // A prize counter says what it takes in its own money ("6,000 coins"); the shop's kind is its label before any counter's name.
      if (shop.unit && shop.prices) found.push({ place: shop.place, label: shop.label.split(",")[0], note: `${shop.prices[at].toLocaleString()} ${shop.unit}`, money: false });
      else found.push({ place: shop.place, label: shop.label || "Poké Mart", note: "always", money: true });
    }
    return found;
  }, [dex, item]);

  // The shops grouped by how they sell it (the kind of shop and what it takes), each with its places.
  const soldBy = useMemo(() => {
    const by = new Map<string, { key: string; label: string; note: string; places: string[] }>();
    for (const one of shops) {
      const key = `${one.label}|${one.note}`;
      const group = by.get(key) ?? { key, label: one.label, note: one.note, places: [] };
      if (!group.places.includes(one.place)) group.places.push(one.place);
      by.set(key, group);
    }
    return [...by.values()];
  }, [shops]);
  return { lying, shops, soldBy };
}

/** `search` is the item's own name ("TM27"), which the map is asked to show; `name` is what the page calls it. */
export function WhereBlocks({ search, where, onClose }: { search: string; where: Where; onClose: () => void }) {
  const { openArea, openItem } = usePreview();
  const taken = useTaken();
  const { shops, lying, soldBy } = where;
  return (
    <>
          {shops.length > 0 && (
            <Block title="Where to buy" count={shops.length}>
              {/* Shops that sell it the same way share one card (every Poké Mart that has it from the start), their places side by side. */}
              <div className="space-y-1.5">
                {soldBy.map((group) => (
                  <div key={group.key} className="rounded-lg border-2 border-line bg-white p-1.5">
                    <p className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="rounded bg-raised px-1">{group.label}</span>
                      <span className="text-muted">{group.note}</span>
                      <span className="ml-auto text-muted">{group.places.length} {group.places.length === 1 ? "place" : "places"}</span>
                    </p>
                    <ul className="grid gap-1 sm:grid-cols-2">
                      {group.places.map((place) => (
                        <li key={place} className="flex"><AreaPlate name={place} small slim fill onOpen={() => { onClose(); openArea(place); }} /></li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Block>
          )}

          {lying.length > 0 && (
            <Block title="Where to find it" count={lying.reduce((sum, one) => sum + one.count, 0)}>
              <ul className="space-y-1.5">
                {lying.map((one) => {
                  const got = one.things.every((thing) => taken.has(thing));
                  return (
                    <li key={one.area} className={`rounded-lg border-2 border-line bg-white p-1.5 ${got ? "opacity-55 grayscale" : ""}`}>
                      <div className="flex items-center gap-2">
                        <span className="flex w-48 shrink-0 max-sm:w-40"><AreaPlate name={one.area} small slim fill onOpen={() => { onClose(); openArea(one.area); }} /></span>
                        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                          {[...one.how].sort().map((how) => <span key={how} className="rounded bg-raised px-1 text-muted">{HOW[how] ?? HOW[0]}</span>)}
                          {one.count > 1 && <span className="tabular-nums">×{one.count}</span>}
                        </span>
                        {got && <span title="You have this" className="shrink-0 text-good"><Icon name="check" className="size-4" /></span>}
                      </div>
                      {/* What to do there, set apart under the place so a long description reads as its own part. */}
                      {one.notes.length > 0 && (
                        <div className="mt-1.5 space-y-1.5 border-l-[3px] border-[#9cc3e6] pl-2">
                          {one.notes.map((note) => <ItemNote key={note} note={note} />)}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <Button className="py-0!" onClick={() => { onClose(); openItem(itemWords(search)); }}><Icon name="map" />Show on the map</Button>
            </Block>
          )}

    </>
  );
}
