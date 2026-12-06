// A shop's stock, as a window over the map: each item with its price, and for the common stock the badges it takes.
// Shops are markers on the doors of the buildings they are in (the pack's `shops`); the stock itself is the game's (dex.shops).
import { useEffect, useState } from "react";
import { Dialog } from "../components/ui";
import { ItemIcon } from "../components/PokemonVisuals";
import { Icon } from "./icons";
import { itemLook } from "./mapItems";
import { type MapPack, type ShopMarker, useMapPack } from "./mapPack";
import { Button, usePreview } from "./parts";

/** What to call a shop: the place, then what kind of shop it is. */
export function shopName(pack: MapPack, shop: ShopMarker): string {
  const place = pack.areas.find((area) => area.id === shop.area)?.name ?? "Shop";
  const labels = (pack.dex?.shops?.special ?? []).filter((_, index) => shop.special.includes(index)).map((one) => one.label);
  if (labels.some((label) => /department store/i.test(label))) return `${place} Department Store`;
  if (!shop.common && labels.some((label) => /herb/i.test(label))) return `${place} Herb Shop`;
  return `${place} Poké Mart`;
}

/** A counter's name without the shop's own (the title already says Department Store), so it fits one line. */
const counterName = (label: string) => {
  const short = (label || "Only here").replace(/^department store,?\s*/i, "");
  return short.charAt(0).toUpperCase() + short.slice(1);
};

const needs = (badges: number) => badges === 0 ? "From the start" : `With ${badges} badge${badges === 1 ? "" : "s"}`;

interface Group { key: string; title: string; items: number[] }

const COLUMN_WIDTH = 288;
const COLUMN_GAP = 12;

/** How many columns of the given width fit in the element, kept up to date as it is resized. */
function useColumns(width: number) {
  // A callback ref: the window's contents are drawn after the sheet itself, so the element is not there on the first pass.
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [count, setCount] = useState(3);
  useEffect(() => {
    if (!element) return;
    const measure = () => setCount(Math.max(1, Math.floor((element.clientWidth + COLUMN_GAP) / (width + COLUMN_GAP))));
    measure();
    const watching = new ResizeObserver(measure);
    watching.observe(element);
    return () => watching.disconnect();
  }, [element, width]);
  return [setElement, count] as const;
}

/** In their own order is fine while the tallest column stays this many rows (it leaves room on a 720-pixel screen). */
const ORDERED_ROWS = 14;

const heightOf = (group: Group) => group.items.length + 1.4;

/** The groups in `count` columns, whole. In their own order (down the first column, then the next) when that is no more than a row
 *  taller than any other way, so a Poké Mart reads from the start to its last badge; else the tallest first, each into the
 *  shortest column, so the department store's seven counters still fit one screen. */
function packColumns(groups: Group[], count: number): Group[][] {
  const heights = groups.map(heightOf);
  // The shortest the tallest column can be with the groups kept in order: try each column height, fill left to right.
  const fill = (limit: number) => {
    const columns: Group[][] = [[]];
    let used = 0;
    groups.forEach((group, i) => {
      if (used + heights[i] > limit && columns[columns.length - 1].length) { columns.push([]); used = 0; }
      columns[columns.length - 1].push(group);
      used += heights[i];
    });
    return columns;
  };
  const candidates = [...new Set(heights.flatMap((_, from) => heights.slice(from).map((_h, n) => heights.slice(from, from + n + 1).reduce((a, b) => a + b, 0))))].sort((a, b) => a - b);
  const limit = candidates.find((one) => fill(one).length <= count) ?? Infinity;
  const ordered = fill(limit);

  const packed: { height: number; at: number[] }[] = Array.from({ length: count }, () => ({ height: 0, at: [] }));
  heights.map((height, at) => ({ at, height })).sort((a, b) => b.height - a.height).forEach(({ at, height }) => {
    const shortest = packed.reduce((best, one) => (one.height < best.height ? one : best));
    shortest.height += height;
    shortest.at.push(at);
  });
  const tallestPacked = Math.max(...packed.map((one) => one.height));
  if (limit <= ORDERED_ROWS || limit <= tallestPacked + 1) return ordered;
  return packed.map((column) => column.at.sort((a, b) => a - b).map((at) => groups[at])).filter((column) => column.length);
}

export function ShopSheet({ shop, pack, onClose }: { shop: ShopMarker; pack: MapPack; onClose: () => void }) {
  const { openItemPage } = usePreview();
  const dex = pack.dex!;
  const stock = dex.shops!;
  const price = (item: number) => dex.itemInfo?.[String(item)]?.[1] ?? 0;
  const row = (item: number) => {
    const { name, picture } = itemLook(pack, item);
    return (
      <li key={item}>
        <button type="button" onClick={() => { onClose(); openItemPage(item); }} title={`${name}: open its page`}
          className="flex h-7 w-full items-center gap-1.5 rounded-lg border-2 border-line bg-white px-1.5 text-left hover:border-ink">
          <ItemIcon name={picture} className="size-6 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{name}</span>
          <span className="w-[4.5rem] shrink-0 text-right tabular-nums">{price(item) ? `₽${price(item).toLocaleString()}` : "—"}</span>
        </button>
      </li>
    );
  };
  const specials = stock.special.map((one, index) => ({ one, index })).filter(({ index }) => shop.special.includes(index));
  // The common stock by the badges it takes, so a row needs no note and the groups can sit side by side.
  const common = stock.common;
  const steps = [...new Set(common.map(([, step]) => step))].sort((a, b) => a - b);
  const groups: Group[] = [
    ...specials.map(({ one, index }) => ({ key: `s${index}`, title: counterName(one.label), items: one.items })),
    ...(shop.common ? steps.map((step) => ({
      key: `c${step}`,
      title: needs(stock.stepBadges[step - 1] ?? 0),
      items: common.filter(([, one]) => one === step).map(([item]) => item),
    })) : []),
  ];
  const [wrap, count] = useColumns(COLUMN_WIDTH);
  return (
    <Dialog label={shopName(pack, shop)} onClose={onClose}
      className="m-auto max-h-none w-[min(92rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="no-scrollbar relative max-h-[calc(100dvh-2.5rem)] overflow-y-auto">
        <div className="pointer-events-none sticky top-0 z-10 h-0">
          <span className="pointer-events-auto absolute right-2 top-2"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
        </div>
        <div className="space-y-2 px-4 py-[15px]">
          <h2 className="pr-10 text-3xl leading-tight">{shopName(pack, shop)}{shop.common && <span className="ml-3 text-muted">more is sold as you win badges</span>}</h2>
          {/* Everything on one screen: the groups are packed into as many columns as fit, each whole, the tallest column as short as it can be. */}
          <div ref={wrap} className="flex items-start gap-3">
            {packColumns(groups, count).map((column, index) => (
              <div key={index} className="min-w-0 flex-1 space-y-2">
                {column.map((group) => (
                  <section key={group.key} className="space-y-1">
                    <h3 className="section-bar truncate">{group.title} <span className="text-muted">{group.items.length}</span></h3>
                    <ul className="space-y-0.5">{group.items.map((item) => row(item))}</ul>
                  </section>
                ))}
              </div>
            ))}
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
