// A shop's stock, as a window over the map, with a menu down the left like the Pickup page's (the up and down arrow keys, and left and right,
// step through it) and the open entry's items down the right, cheapest first.
// A Poké Mart's menu is its badge steps: "At the start" is what it sells with no badge (its own special stock included, which is always
// sold), and each step after it lists EVERYTHING sold with that many badges, not only what is new. The department store's menu is its
// counters, one for each floor. A Poké Mart is dressed blue and white; the department store red and gold.
// Shops are markers on the doors of the buildings they are in (the pack's `shops`); the stock itself is the game's (dex.shops).
import { useEffect, useMemo, useState } from "react";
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

/** A counter's name without the shop's own (the title already says Department Store), so a menu entry is short. */
const counterName = (label: string) => {
  const short = (label || "Only here").replace(/^department store,?\s*/i, "");
  return short.charAt(0).toUpperCase() + short.slice(1);
};

interface Group { key: string; name: string; note: string; items: number[] }

/** One row is this tall (28 px and a 2 px gap): the window reserves room for its fullest list, so it does not jump between entries. */
const ROW = 30;
/** How wide a column of items is at least. */
const COLUMN = 240;

/** The two ways a shop is dressed: a Poké Mart blue and white, the department store red and gold. */
const LOOKS = {
  mart: {
    awning: "repeating-linear-gradient(90deg, #2f6fd4 0 26px, #fff 26px 52px)",
    sign: "linear-gradient(#4a97e8 0 48%, #2f6fd4 48% 100%)", signEdge: "#b6e2ff", signText: "#fff",
    on: "bg-ink text-white", bar: "#d3e6fb",
  },
  department: {
    awning: "repeating-linear-gradient(90deg, #9c2433 0 26px, #ffd98a 26px 52px)",
    sign: "linear-gradient(#c8404f 0 48%, #9c2433 48% 100%)", signEdge: "#ffd98a", signText: "#fff1c8",
    on: "bg-[#9c2433] text-[#fff1c8]", bar: "#f6dcc0",
  },
};

/** How many columns of items fit in the element, kept up to date as it is resized. */
function useColumnCount() {
  // A callback ref: the window's contents are drawn after the sheet itself, so the element is not there on the first pass.
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [count, setCount] = useState(2);
  useEffect(() => {
    if (!element) return;
    const measure = () => setCount(Math.max(1, Math.floor((element.clientWidth + 8) / (COLUMN + 8))));
    measure();
    const watching = new ResizeObserver(measure);
    watching.observe(element);
    return () => watching.disconnect();
  }, [element]);
  return [setElement, count] as const;
}

export function ShopSheet({ shop, pack, onClose }: { shop: ShopMarker; pack: MapPack; onClose: () => void }) {
  const { openItemPage } = usePreview();
  const dex = pack.dex!;
  const stock = dex.shops!;
  const price = (item: number) => dex.itemInfo?.[String(item)]?.[1] ?? 0;
  const department = !shop.common && stock.special.some((one, index) => shop.special.includes(index) && /department store/i.test(one.label));
  const look = department ? LOOKS.department : LOOKS.mart;
  const groups = useMemo<Group[]>(() => {
    const own = stock.special.filter((_, index) => shop.special.includes(index));
    const cheapestFirst = (items: number[]) => [...new Set(items)].sort((a, b) => (price(a) || Infinity) - (price(b) || Infinity) || itemLook(pack, a).name.localeCompare(itemLook(pack, b).name));
    if (!shop.common) return own.map((one, index) => ({ key: `s${index}`, name: counterName(one.label), note: "What this counter sells", items: cheapestFirst(one.items) }));
    // Its own special stock is sold from the first, whatever the badges, so it is in every step.
    const always = own.flatMap((one) => one.items);
    return [...new Set(stock.common.map(([, step]) => step))].sort((a, b) => a - b).map((step, index) => {
      const badges = stock.stepBadges[step - 1] ?? 0;
      return {
        key: `c${step}`, name: index === 0 ? "At the start" : `${badges} badge${badges === 1 ? "" : "s"}`,
        note: index === 0 ? "What it sells with no badge" : `Everything it sells with ${badges} badge${badges === 1 ? "" : "s"}`,
        items: cheapestFirst([...always, ...stock.common.filter(([, one]) => one <= step).map(([item]) => item)]),
      };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pack, shop]);
  const [chosen, setChosen] = useState(groups[0]?.key);
  const open = groups.find((group) => group.key === chosen) ?? groups[0];
  // The arrow keys step through the menu (and keep the page behind from reacting), as in the Pickup page.
  useEffect(() => {
    const step = (event: KeyboardEvent) => {
      const by: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
      if (!(event.key in by) && event.key !== "Home" && event.key !== "End") return;
      event.preventDefault();
      event.stopPropagation();
      setChosen((now) => {
        const at = Math.max(0, groups.findIndex((group) => group.key === now));
        const next = event.key === "Home" ? 0 : event.key === "End" ? groups.length - 1 : Math.max(0, Math.min(groups.length - 1, at + by[event.key]));
        return groups[next]?.key ?? now;
      });
    };
    window.addEventListener("keydown", step, true);
    return () => window.removeEventListener("keydown", step, true);
  }, [groups]);
  const [list, columns] = useColumnCount();
  const tallest = Math.max(1, ...groups.map((group) => Math.ceil(group.items.length / columns)));
  const row = (item: number) => {
    const { name, picture } = itemLook(pack, item);
    return (
      <li key={item} className="break-inside-avoid pb-0.5">
        <button type="button" onClick={() => openItemPage(item)} title={`${name}: open its page`}
          className="flex h-7 w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-1.5 text-left hover:border-[#9db1d6]">
          <ItemIcon name={picture} className="size-6 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{name}</span>
          <span className="w-[4.75rem] shrink-0 rounded bg-[#fff1b8] px-1 text-right tabular-nums">{price(item) ? `₽${price(item).toLocaleString()}` : "—"}</span>
        </button>
      </li>
    );
  };
  return (
    <Dialog label={shopName(pack, shop)} onClose={onClose}
      className="m-auto max-h-none w-[min(66rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="no-scrollbar relative max-h-[calc(100dvh-2.5rem)] overflow-y-auto">
        <div aria-hidden className="h-4 border-b-[3px] border-ink" style={{ background: look.awning }} />
        <div className="pointer-events-none sticky top-0 z-10 h-0">
          <span className="pointer-events-auto absolute right-2 top-2"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
        </div>
        <div className="space-y-3 px-4 pb-4 pt-3">
          {/* The shop's sign over its door. */}
          <h2 className="flex w-fit max-w-full items-center gap-2 rounded-xl border-[3px] border-ink px-3 py-0.5 text-2xl leading-tight [text-shadow:2px_2px_0_#10203a]"
            style={{ background: look.sign, color: look.signText, boxShadow: `inset 0 0 0 2px ${look.signEdge}` }}>
            {department ? <ShopIcon className="size-[30px]" /> : <Pokeball className="size-6" />}<span className="min-w-0 truncate">{shopName(pack, shop)}</span>
          </h2>
          <div className="grid gap-3 sm:grid-cols-[11.5rem_minmax(0,1fr)]">
            {/* The menu, one entry under another; the arrow keys step through it. */}
            <div role="tablist" aria-orientation="vertical" aria-label={department ? "Floors" : "Badges"} className="flex flex-col gap-0.5 self-start rounded-lg border-2 border-ink bg-white p-0.5 max-sm:flex-row max-sm:flex-wrap">
              {groups.map((group) => (
                <button key={group.key} type="button" role="tab" aria-selected={group === open} onClick={() => setChosen(group.key)}
                  className={`rounded-md px-2.5 py-0.5 text-left ${group === open ? look.on : "text-muted hover:bg-raised"}`}>{group.name}</button>
              ))}
            </div>
            <section className="min-w-0 space-y-1.5">
              <h3 className="section-bar" style={{ background: look.bar }}>{open?.name} <span className="text-muted">{open?.items.length}</span></h3>
              <p className="text-muted">{open?.note}, the cheapest first. The arrow keys step through the menu.</p>
              <div ref={list}>
                <ul role="tabpanel" style={{ columnWidth: COLUMN, columnGap: 8, minHeight: tallest * ROW }}>
                  {open?.items.map((item) => row(item))}
                </ul>
              </div>
            </section>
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
