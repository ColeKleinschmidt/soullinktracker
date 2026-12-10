// The Items tab: every item of the game, found by name, kind, what it says, who holds it or what move a TM teaches.
// Its words and prices are the game's own (they are rewritten in a ROM hack), and a card opens that item's page (ItemSheet.tsx).
import { useEffect, useMemo, useState } from "react";
import { ItemIcon } from "../components/PokemonVisuals";
import { fuzzyIncludes } from "./fuzzy";
import { ITEM_KINDS, ITEM_KIND_ONE, itemWords, kindOfItem, type ItemKind } from "./mapItems";
import { type LoadedMap } from "./mapPack";
import { Button, Chip, usePreview } from "./parts";

interface Card {
  id: number;
  /** What it is called, with the move for a TM or HM ("TM27 - Return"). */
  name: string;
  picture: string;
  kind: ItemKind;
  text: string;
  /** What it costs where it is sold ("₽200", "6,000 coins", "48 BP"), "---" where it is not. */
  cost: string;
  /** How many places in the world have it, the Pokémon that hold it, and how many shops sell it. */
  places: number;
  holders: string[];
  shops: number;
  /** Nobody can get it in this game (an event that ended, a story item). */
  unobtainable: boolean;
  /** How to get it where the game's data says nothing (the Underground, the Berry Master), from Bulbapedia. */
  ways: string;
  /** Everything a search can find it by, in lower case. */
  words: string;
}

function ItemCard({ card }: { card: Card }) {
  const { openItemPage } = usePreview();
  return (
    <li className="w-full" style={{ contentVisibility: "auto", containIntrinsicSize: "auto 8rem" }}>
      <button type="button" onClick={() => openItemPage(card.id)}
        title={`${card.name}: open its page`}
        className="panel flex h-full w-full flex-col gap-1 p-2 text-left hover:border-ink">
        <span className="flex items-center gap-2">
          <ItemIcon name={card.picture} className="size-9" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-lg leading-tight">{card.name}</span>
            <span className="block text-sm text-muted">{ITEM_KIND_ONE[card.kind]}{` · ${card.cost}`}</span>
          </span>
        </span>
        <span className="block flex-1 text-sm leading-snug">{card.text || <span className="text-muted">No description.</span>}</span>
        {(card.places > 0 || card.holders.length > 0 || card.shops > 0 || card.unobtainable || card.ways) && (
          <span className="flex min-w-0 flex-wrap gap-1 text-sm">
            {card.unobtainable && <Chip className="bg-raised text-muted">Can't be had</Chip>}
            {card.ways && <Chip className="min-w-0 max-w-full bg-raised text-ink"><span className="truncate" title={card.ways}>{card.ways}</span></Chip>}
            {card.shops > 0 &&<Chip className="bg-[#e3f0ff] text-ink">{card.shops === 1 ? "Sold in 1 shop" : `Sold in ${card.shops} shops`}</Chip>}
            {card.places > 0 && <Chip className="bg-soul-soft text-soul">{card.places === 1 ? "1 place on the map" : `${card.places} places on the map`}</Chip>}
            {/* However long the names, the chip stays inside the card: the names are cut short, and all of them are in the tooltip. */}
            {card.holders.length > 0 && (
              <Chip className="min-w-0 max-w-full bg-warn-soft text-ink"><span className="truncate" title={`Held by ${card.holders.join(", ")}`}>Held by {card.holders.slice(0, 2).join(", ")}{card.holders.length > 2 ? ` +${card.holders.length - 2}` : ""}</span></Chip>
            )}
          </span>
        )}
      </button>
    </li>
  );
}

export function ItemsTab({ map, only: asked }: { map: LoadedMap; /** Show just these items, for the reason in the title (a Pokémon's page named them). */ only: { title: string; items: number[] } | null }) {
  const pack = map.pack;
  const dex = pack.dex;
  const [only, setOnly] = useState(asked);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<ItemKind | null>(null);
  // Asked for one item (from a held item or Pickup's list), its page opens over the tab, with the one card behind it.
  const { openItemPage } = usePreview();
  useEffect(() => { if (asked?.items.length === 1) openItemPage(asked.items[0]); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cards = useMemo<Card[]>(() => {
    if (!dex) return [];
    const holders = new Map<number, string[]>();
    for (const one of Object.values(dex.species)) for (const item of new Set(one.items)) if (item) holders.set(item, [...(holders.get(item) ?? []), one.name]);
    const places = new Map<number, number>();
    for (const [, , , item] of pack.items ?? []) places.set(item, (places.get(item) ?? 0) + 1);
    // The shops that sell each item: the common stock is sold in every common shop, each special stock in its own.
    const sold = new Map<number, string[]>();
    // Which of them are sold for money: a prize counter's price is in coins or Battle Points, not the item's price in Poké Dollars.
    const forMoney = new Set<number>();
    const shops = dex.shops;
    if (shops) {
      for (const [item] of shops.common) { sold.set(item, [...shops.commonPlaces]); forMoney.add(item); }
      for (const shop of shops.special) for (const item of shop.items) { sold.set(item, [...(sold.get(item) ?? []), shop.place]); if (!shop.unit) forMoney.add(item); }
    }
    return Object.entries(dex.items).map(([number, raw]) => {
      const id = Number(number);
      const base = itemWords(raw);
      const machine = pack.machines?.[number];
      const name = machine ? `${base} - ${machine[0]}` : base;
      const info = dex.itemInfo?.[number];
      const kindOf = kindOfItem(id);
      const held = holders.get(id) ?? [];
      const at = sold.get(id) ?? [];
      const prize = shops?.special.find((shop) => shop.unit && shop.prices && shop.items.includes(id));
      const cost = forMoney.has(id) && info?.[1] ? `₽${info[1].toLocaleString()}` : prize ? `${prize.prices![prize.items.indexOf(id)].toLocaleString()} ${prize.unit}` : "---";
      return {
        id, name, kind: kindOf, text: info?.[0] ?? "", cost, places: places.get(id) ?? 0, holders: held, shops: at.length, unobtainable: !!pack.noSource?.[number], ways: pack.itemWays?.[number] ?? "",
        picture: machine ? `${base.startsWith("HM") ? "hm" : "tm"}-${machine[1].toLowerCase()}` : base,
        words: [name, raw, info?.[0] ?? "", ITEM_KIND_ONE[kindOf], machine?.[1] ?? "", pack.noSource?.[number] ? "can't be had, unobtainable" : "", pack.itemWays?.[number] ?? "", ...held.map((holder) => `held by ${holder}`), ...[...new Set(at)].map((place) => `sold in ${place}`)].join("\n").toLowerCase(),
      };
    }).sort((a, b) => a.id - b.id);
  }, [dex, pack.items, pack.machines, pack.noSource, pack.itemWays]);

  if (!dex?.itemInfo) return <p role="status" className="panel mx-auto max-w-xl p-6 text-center">This game's data doesn't have the item pages yet. Rebuild its map pack.</p>;
  const query = search.trim().toLowerCase();
  // What was typed, exactly; if nothing has it, allowing for a typing slip.
  const pick = (loose: boolean) => cards.filter((card) => (!only || only.items.includes(card.id)) && (!kind || card.kind === kind)
    && (!query || (loose ? fuzzyIncludes(card.words, query) : card.words.includes(query))));
  const exact = pick(false);
  const shown = query && !exact.length ? pick(true) : exact;

  return (
    <div className="space-y-3">
      <div className="panel space-y-1.5 px-2 py-1.5">
        <div className="flex items-center gap-2">
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search items"
            placeholder="Name, kind, description, who holds it, where it is sold or the move a TM teaches" className="min-w-0 flex-1 rounded-md border-2 border-ink bg-white px-2 py-0.5 text-ink" />
          <span className="w-32 shrink-0 whitespace-nowrap text-right tabular-nums text-muted">{shown.length} of {cards.length}</span>
        </div>
        <div role="group" aria-label="Kind of item" className="flex flex-wrap gap-1">
          {ITEM_KINDS.map(([id, label, picture]) => (
            <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(kind === id ? null : id)}
              className={`flex items-center gap-1.5 rounded-md border-2 py-px pl-1 pr-2 transition ${kind === id ? "border-ink bg-white shadow-[0_0_0_3px_#ffd23f,0_3px_0_#10182c66]" : kind ? "border-transparent opacity-50 hover:opacity-100" : "border-transparent hover:border-line"}`}>
              <ItemIcon name={picture} className="size-6" />{label}
            </button>
          ))}
        </div>
      </div>
      {only && (
        <p className="flex items-center gap-2 rounded-lg border-2 border-[#e0a800] bg-[#fff4cc] px-2 py-1 text-[#6b4d00]">
          <span className="min-w-0 flex-1 truncate">Showing only {only.title}</span>
          <Button className="py-0!" onClick={() => setOnly(null)}>Show all items</Button>
        </p>
      )}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-2">
        {shown.map((card) => <ItemCard key={card.id} card={card} />)}
        {!shown.length && <li className="col-span-full text-muted">Nothing matches.</li>}
      </ul>
    </div>
  );
}
