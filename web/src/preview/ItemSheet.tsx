// An item's page, as a window over whatever screen asked for it: what it does and costs, where it is sold, where it lies in the world,
// which Pokémon hold it and which evolve with it. All from the game's own data (the pack), so a ROM hack's shops, prices and words show.
// It opens from the Items tab and, with a single item named, the Items tab opens it by itself.
import { useMemo, useState, type ReactNode } from "react";
import { Dialog } from "../components/ui";
import { ItemIcon } from "../components/PokemonVisuals";
import { spriteUrl } from "../lib/sprites";
import { AreaPlate } from "./AreaPlate";
import { Icon } from "./icons";
import { ITEM_KIND_ONE, groundItems, itemLook, itemWords, kindOfItem, type GroundItem } from "./mapItems";
import { type MapPack, useMapPack } from "./mapPack";
import { Button, usePreview } from "./parts";
import { ItemNote } from "./ItemNote";
import { useTaken } from "./taken";
import { evolutionPill } from "./Pokedex";
import { machineLabel } from "./MoveSheet";
import { wildPicture } from "./wildMon";

const HOW = ["On the ground", "Hidden", "Given to you"] as const;

/** What the badges you have decide in a shop: the common stock grows, and an item is sold once you have this many. */
const needs = (badges: number) => badges === 0 ? "from the start" : `with ${badges} badge${badges === 1 ? "" : "s"}`;

function Block({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="section-bar">{title}{count !== undefined && <> <span className="text-muted">{count}</span></>}</h3>
      {children}
    </section>
  );
}

export function ItemSheet({ item, pack, onClose }: { item: number; pack: MapPack; onClose: () => void }) {
  const { openSpecies, openArea, openItem, openMove } = usePreview();
  const dex = pack.dex!;
  const [allShops, setAllShops] = useState(false);
  const { name, picture } = itemLook(pack, item);
  const info = dex.itemInfo?.[String(item)];
  const kind = kindOfItem(item);
  const taken = useTaken();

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

  const holders = useMemo(() => Object.entries(dex.species).flatMap(([number, one]) => {
    const [first, second] = one.items;
    if (first !== item && second !== item) return [];
    // Two slots with the same item mean it is always held; otherwise the first is held half the time and the second a twentieth.
    return [{ id: Number(number), name: one.name, chance: first === second ? 100 : first === item ? 50 : 5 }];
  }).sort((a, b) => b.chance - a.chance || a.id - b.id), [dex, item]);

  const evolvers = useMemo(() => Object.entries(dex.species).flatMap(([number, one]) => one.evolves.flatMap(([method, param, target]) => {
    const pill = evolutionPill(dex, method, param);
    return pill.item && param === item ? [{ from: Number(number), to: target, how: pill.text }] : [];
  })), [dex, item]);

  // Where it is sold: the common stock (with the badges each shop needs) and the shops with a stock of their own.
  const shops = useMemo(() => {
    const found: { place: string; label: string; note: string }[] = [];
    const sold = dex.shops?.common.find(([id]) => id === item);
    if (sold && dex.shops) {
      const badges = dex.shops.stepBadges[sold[1] - 1] ?? 0;
      for (const place of dex.shops.commonPlaces) found.push({ place, label: "Poké Mart", note: needs(badges) });
    }
    for (const shop of dex.shops?.special ?? []) {
      if (shop.items.includes(item)) found.push({ place: shop.place, label: shop.label || "Poké Mart", note: "always" });
    }
    return found;
  }, [dex, item]);

  // A TM or HM teaches a move: its name, and how many Pokémon can learn it.
  const machine = item >= 328 && item <= 419 ? item - 327 : item >= 420 && item <= 427 ? item - 420 + 93 : 0;
  const taught = machine ? dex.machines[machine - 1] : 0;
  const learners = useMemo(() => machine ? Object.values(dex.species).filter((one) => one.machines.includes(machine)).length : 0, [dex, machine]);

  const shown = allShops ? shops : shops.slice(0, 6);
  return (
    <Dialog label={name} onClose={onClose}
      className="m-auto max-h-none w-[min(44rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="no-scrollbar relative max-h-[calc(100dvh-2.5rem)] overflow-y-auto">
        <div className="pointer-events-none sticky top-0 z-10 h-0">
          <span className="pointer-events-auto absolute right-2 top-2"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
        </div>
        <div className="space-y-4 px-4 py-[15px]">
          <div className="flex items-center gap-3 pr-10">
            <ItemIcon name={picture} className="size-14 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-3xl leading-tight">{name}</h2>
              <p className="text-muted">{ITEM_KIND_ONE[kind]}{info?.[1] ? ` · costs ₽${info[1].toLocaleString()}, sells for ₽${Math.floor(info[1] / 2).toLocaleString()}` : ""}</p>
            </div>
          </div>
          {info?.[0] && <p className="text-lg leading-snug">{info[0]}</p>}
          {taught > 0 && dex.moves[String(taught)] && (
            <p className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg border-2 border-line bg-white px-2 py-0.5">{machineLabel(machine)}</span>
              <span className="text-muted">teaches</span>
              <button type="button" onClick={() => { onClose(); openMove(taught); }} title={`Open ${dex.moves[String(taught)][0]}`}
                className="rounded-md px-1 text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4 hover:bg-[#2a4fa3]/10">{dex.moves[String(taught)][0]}</button>
              <span className="text-muted">to {learners} Pokémon</span>
            </p>
          )}

          {shops.length > 0 && (
            <Block title="Where to buy" count={shops.length}>
              <ul className="space-y-1">
                {shown.map((one, index) => (
                  <li key={`${one.place}-${one.label}-${index}`} className="flex items-center gap-2 rounded-lg border-2 border-line bg-white px-2 py-0.5">
                    <span className="flex w-56 shrink-0"><AreaPlate name={one.place} small slim fill onOpen={() => { onClose(); openArea(one.place); }} /></span>
                    <span className="min-w-0 flex-1 truncate">{one.label}</span>
                    <span className="shrink-0 text-muted">{one.note}</span>
                  </li>
                ))}
              </ul>
              {shops.length > 6 && <Button className="py-0!" onClick={() => setAllShops(!allShops)}>{allShops ? "Show fewer shops" : `Show ${shops.length - 6} more shops`}</Button>}
            </Block>
          )}

          {lying.length > 0 && (
            <Block title="Where to find it" count={lying.reduce((sum, one) => sum + one.count, 0)}>
              <ul className="space-y-1">
                {lying.map((one) => {
                  const got = one.things.every((thing) => taken.has(thing));
                  return (
                    <li key={one.area} className={`rounded-lg border-2 border-line bg-white px-2 py-0.5 ${got ? "opacity-55 grayscale" : ""}`}>
                      <div className="flex items-center gap-2">
                        <span className="flex w-56 shrink-0"><AreaPlate name={one.area} small slim fill onOpen={() => { onClose(); openArea(one.area); }} /></span>
                        <span className="min-w-0 flex-1 truncate text-muted">{[...one.how].sort().map((how) => HOW[how] ?? HOW[0]).join(", ")}</span>
                        <span className="shrink-0 tabular-nums">{one.count > 1 ? `×${one.count}` : ""}</span>
                        {got && <svg viewBox="0 0 7 7" shapeRendering="crispEdges" role="img" aria-label="You have this" className="size-5 shrink-0 text-[#2fae5b]"><path d="M0 3h1v1H0zM1 4h1v1H1zM2 5h1v1H2zM3 4h1v1H3zM4 3h1v1H4zM5 2h1v1H5zM6 1h1v1H6z" fill="currentColor" /></svg>}
                      </div>
                      {one.notes.map((note) => <ItemNote key={note} note={note} />)}
                    </li>
                  );
                })}
              </ul>
              <Button className="py-0!" onClick={() => { onClose(); openItem(itemWords(dex.items[String(item)] ?? name)); }}><Icon name="map" />Show on the map</Button>
            </Block>
          )}

          {holders.length > 0 && (
            <Block title="Held by wild Pokémon" count={holders.length}>
              <ul className="grid gap-1 sm:grid-cols-2">
                {holders.map((one) => (
                  <li key={one.id}>
                    <button type="button" onClick={() => { onClose(); openSpecies({ species: one.id }); }}
                      className="flex w-full items-center gap-1 rounded-lg border-2 border-line bg-white py-0.5 pl-0.5 pr-2 text-left hover:border-ink">
                      <img src={spriteUrl(wildPicture(one.id))} alt="" loading="lazy" className="sprite size-8 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{one.name}</span>
                      <span className="shrink-0 text-muted">{one.chance}%</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          {evolvers.length > 0 && (
            <Block title="Evolves with it" count={evolvers.length}>
              <ul className="space-y-1">
                {evolvers.map((one) => (
                  <li key={`${one.from}-${one.to}`} className="flex items-center gap-2 rounded-lg border-2 border-line bg-white px-1 py-0.5">
                    {[one.from, one.to].map((id, index) => (
                      <span key={id} className="contents">
                        {index === 1 && <Icon name="right" className="size-4 shrink-0 text-muted" />}
                        <button type="button" onClick={() => { onClose(); openSpecies({ species: id }); }}
                          className="flex items-center gap-1 rounded-md pr-1 hover:bg-raised">
                          <img src={spriteUrl(wildPicture(id))} alt="" loading="lazy" className="sprite size-8 shrink-0" />{dex.species[String(id)]?.name}
                        </button>
                      </span>
                    ))}
                    <span className="ml-auto text-muted">{one.how}</span>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          {!shops.length && !lying.length && !holders.length && !evolvers.length && !taught && (
            <p className="text-muted">Nothing in this game's data says where this item can be had.</p>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** The open item's window: waits for the game's data, then shows the item. */
export function ItemModal({ item, onClose }: { item: number; onClose: () => void }) {
  const { state } = usePreview();
  const { map } = useMapPack(state.game);
  return map?.pack.dex ? <ItemSheet item={item} pack={map.pack} onClose={onClose} /> : null;
}
