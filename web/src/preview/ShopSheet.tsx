// A shop's stock, as a window over the map, dressed as a Poké Mart (the blue and white awning, a Poké Ball on the sign, the tabs like the
// shelves of the game's menu): tabs down the left, the items of the open tab down the right, cheapest first. A Poké Mart has a tab for what
// it sells from the start and one for each number of badges that adds more, plus one for what only this shop sells; the department store
// one for each counter. Each list is short, so the window never scrolls and keeps one height.
// Shops are markers on the doors of the buildings they are in (the pack's `shops`); the stock itself is the game's (dex.shops).
import { useState } from "react";
import { Dialog } from "../components/ui";
import { ItemIcon } from "../components/PokemonVisuals";
import { Icon } from "./icons";
import { itemLook } from "./mapItems";
import { type MapPack, type ShopMarker, useMapPack } from "./mapPack";
import { Button, Pokeball, usePreview } from "./parts";
import { ShopIcon } from "./ShopIcon";

/** What to call a shop: the place, then what kind of shop it is. */
export function shopName(pack: MapPack, shop: ShopMarker): string {
  const place = pack.areas.find((area) => area.id === shop.area)?.name ?? "Shop";
  const labels = (pack.dex?.shops?.special ?? []).filter((_, index) => shop.special.includes(index)).map((one) => one.label);
  if (labels.some((label) => /department store/i.test(label))) return `${place} Department Store`;
  if (!shop.common && labels.some((label) => /herb/i.test(label))) return `${place} Herb Shop`;
  return `${place} Poké Mart`;
}

/** A counter's name without the shop's own (the title already says Department Store), so a tab is short. */
const counterName = (label: string) => {
  const short = (label || "Only here").replace(/^department store,?\s*/i, "");
  return short.charAt(0).toUpperCase() + short.slice(1);
};

const badgesTab = (badges: number) => badges === 0 ? "At the start" : `${badges} badge${badges === 1 ? "" : "s"}`;

interface Group { key: string; tab: string; items: number[] }

/** One row is this tall (28 px and a 2 px gap): the window reserves room for its fullest tab, so it does not jump between tabs. */
const ROW = 30;

/** The blue and white striped awning over the door of a Poké Mart. */
const AWNING = "repeating-linear-gradient(90deg, #2f6fd4 0 26px, #fff 26px 52px)";

export function ShopSheet({ shop, pack, onClose }: { shop: ShopMarker; pack: MapPack; onClose: () => void }) {
  const { openItemPage } = usePreview();
  const dex = pack.dex!;
  const stock = dex.shops!;
  const price = (item: number) => dex.itemInfo?.[String(item)]?.[1] ?? 0;
  /** Cheapest first; what has no price in the data last. */
  const cheapestFirst = (items: number[]) => [...items].sort((a, b) => (price(a) || Infinity) - (price(b) || Infinity) || itemLook(pack, a).name.localeCompare(itemLook(pack, b).name));
  const row = (item: number) => {
    const { name, picture } = itemLook(pack, item);
    return (
      <li key={item}>
        <button type="button" onClick={() => openItemPage(item)} title={`${name}: open its page`}
          className="flex h-7 w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-1.5 text-left hover:border-ink">
          <ItemIcon name={picture} className="size-6 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{name}</span>
          <span className="w-[4.75rem] shrink-0 rounded bg-[#fff1b8] px-1 text-right tabular-nums">{price(item) ? `₽${price(item).toLocaleString()}` : "—"}</span>
        </button>
      </li>
    );
  };
  const specials = stock.special.map((one, index) => ({ one, index })).filter(({ index }) => shop.special.includes(index));
  const steps = [...new Set(stock.common.map(([, step]) => step))].sort((a, b) => a - b);
  const groups: Group[] = [
    ...specials.map(({ one, index }) => ({ key: `s${index}`, tab: counterName(one.label), items: one.items })),
    ...(shop.common ? steps.map((step) => ({ key: `c${step}`, tab: badgesTab(stock.stepBadges[step - 1] ?? 0), items: stock.common.filter(([, one]) => one === step).map(([item]) => item) })) : []),
  ];
  // The common stock comes first in a Poké Mart (what it sells from the start); a counter shop opens on its first counter.
  const order = shop.common ? [...groups.filter((group) => group.key.startsWith("c")), ...groups.filter((group) => group.key.startsWith("s"))] : groups;
  const [chosen, setChosen] = useState(order[0]?.key);
  const open = order.find((group) => group.key === chosen) ?? order[0];
  const tallest = Math.max(1, ...order.map((group) => group.items.length));
  return (
    <Dialog label={shopName(pack, shop)} onClose={onClose}
      className="m-auto max-h-none w-[min(40rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="no-scrollbar relative max-h-[calc(100dvh-2.5rem)] overflow-y-auto">
        <div aria-hidden className="h-4 border-b-[3px] border-ink" style={{ background: AWNING }} />
        <div className="pointer-events-none sticky top-0 z-10 h-0">
          <span className="pointer-events-auto absolute right-2 top-2"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
        </div>
        <div className="space-y-3 px-4 pb-4 pt-3">
          {/* The shop's sign: a blue plate with a Poké Ball and the name, as over a Poké Mart's door. */}
          <div className="pr-10">
            <h2 className="flex w-fit max-w-full items-center gap-2 rounded-xl border-[3px] border-ink px-3 py-0.5 text-2xl leading-tight text-white [text-shadow:2px_2px_0_#10203a]"
              style={{ background: "linear-gradient(#4a97e8 0 48%, #2f6fd4 48% 100%)", boxShadow: "inset 0 0 0 2px #b6e2ff" }}>
              <Pokeball className="size-6" /><span className="min-w-0 truncate">{shopName(pack, shop)}</span>
            </h2>
            {shop.common && <p className="mt-1 text-muted">More is sold as you win badges: the cheapest first in every list.</p>}
          </div>
          <div className="grid gap-3 sm:grid-cols-[13rem_minmax(0,1fr)]">
            {/* The tabs, one under another, like the shelves of the game's own menu. */}
            <div role="tablist" aria-orientation="vertical" aria-label="What it sells" className="flex flex-col gap-1.5 max-sm:flex-row max-sm:flex-wrap">
              {order.map((group) => (
                <button key={group.key} type="button" role="tab" aria-selected={group === open} onClick={() => setChosen(group.key)}
                  className={`slot flex items-center gap-2 px-2 py-1 text-left ${group === open ? "slot-lit" : ""}`}>
                  <ShopIcon className="size-4" /><span className="min-w-0 flex-1 truncate">{group.tab}</span>
                </button>
              ))}
            </div>
            <ul role="tabpanel" className="content-start space-y-0.5" style={{ minHeight: tallest * ROW }}>
              {open && cheapestFirst(open.items).map((item) => row(item))}
            </ul>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** The open shop's window: waits for the game's data, then shows the shop. */
export function ShopModal({ shop, onClose }: { shop: number; onClose: () => void }) {
  const { state } = usePreview();
  const { map } = useMapPack(state.game);
  const found = map?.pack.shops?.find((one) => one.id === shop);
  return map?.pack.dex?.shops && found ? <ShopSheet shop={found} pack={map.pack} onClose={onClose} /> : null;
}
