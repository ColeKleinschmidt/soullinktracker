// A shop's stock, as a window over the map, laid out like the Pickup page: a horizontal row of choices on top (the left and right arrow keys, and
// up and down, step through it), and the chosen entry's items below it in one vertical table, a row each, cheapest first.
// A Poké Mart's choices are its badge steps: "At the start" is what it sells with no badge (its own special stock included, which is always
// sold), and each step after it lists EVERYTHING sold with that many badges, not only what is new. The department store's choices are its
// floors. A Poké Mart is dressed blue and white; the department store red and gold; a prize counter violet and gold. Every window is a little shop (the owner:
// "make the design more welcoming and fancier like an actual store"): a striped awning with a scalloped fringe, a banner under it with the shop's name (no clerk's
// greeting and no chains or black outlines that make it a hanging sign: the owner did not want them), wallpaper, price tags on the shelves, a wooden counter along
// the bottom and, behind it all, a soft, very faint Poké Ball turning slowly in the corner under a warm glow (still when motion is off). The ball's top is the
// shop's colour (a Poké Mart's is blue).
// A long stock never scrolls where the window is wide enough: a list that does not fit the window's height is split into two columns (`fitColumns`).
// Shops are markers on the doors of the buildings they are in (the pack's `shops`); the stock itself is the game's (dex.shops).
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { Dialog } from "../components/ui";
import { ItemIcon } from "../components/PokemonVisuals";
import { Icon } from "./icons";
import { itemLook } from "./mapItems";
import { type MapPack, type ShopMarker, useMapPack } from "./mapPack";
import { Button, Choices, Pokeball, usePreview } from "./parts";
import { ShopIcon } from "./ShopIcon";

/** What to call a shop: the place, then what kind of shop it is. */
export function shopName(pack: MapPack, shop: ShopMarker): string {
  const place = pack.areas.find((area) => area.id === shop.area)?.name ?? "Shop";
  const own = (pack.dex?.shops?.special ?? []).filter((_, index) => shop.special.includes(index));
  const labels = own.map((one) => one.label);
  // A shop that sells for coins or Battle Points is named for what it is (its label before the comma), in its own place (the Frontier's, not the Fight Area's).
  const prize = own.find((one) => one.unit);
  if (prize) return `${prize.place} ${prize.label.split(",")[0]}`;
  if (labels.some((label) => /department store/i.test(label))) return `${place} Department Store`;
  if (!shop.common && labels.some((label) => /herb/i.test(label))) return `${place} Herb Shop`;
  return `${place} Poké Mart`;
}

/** A counter's name without the shop's own (the title already says Department Store), so a choice is short. */
const counterName = (label: string) => {
  const short = (label || "Only here").replace(/^department store,?\s*/i, "");
  return short.charAt(0).toUpperCase() + short.slice(1);
};

/** `unit` and `cost` (what each item costs, in that unit) for a counter that sells for coins or Battle Points. */
interface Group { key: string; name: string; items: number[]; unit?: string; cost?: Map<number, number> }

/** One row is this tall (24 px and a 2 px gap): the window reserves room for its fullest list, so it does not jump between choices. */
const ROW = 25;
/** The list is at least this many rows tall, so a shop with only a few things still has a realistic window (the owner likes the spare room). */
const MIN_ROWS = 12;
/** A window needs this much width (screen pixels) for two columns of items; narrower than that, a long list scrolls. */
const TWO_COLUMNS_FROM = 860;

/** The ways a shop is dressed: a Poké Mart blue and white, the department store red and gold, a prize counter (coins, Battle Points) violet and gold. `a` and
    `b` are the awning's two stripes, `wall` the wallpaper's two tones, `ball` the Poké Ball turning in the corner as [its top, its bottom, its outline, the
    warm light behind it] (a plain ball in coral, a Luxury Ball in wine, a Master Ball in lilac: soft colours, since it is only a faint picture). */
const LOOKS = {
  mart: {
    a: "#2f6fd4", b: "#ffffff", sign: ["#4f9cf0", "#2a63c4"], signEdge: "#b6e2ff", signText: "#fff",
    wall: ["#f4f9ff", "#dfeaf8"], ball: ["#5b9cf0", "#f2f7ff", "#35568f", "#ffd9a0"],
  },
  department: {
    a: "#9c2433", b: "#ffd98a", sign: ["#cf4656", "#8f2030"], signEdge: "#ffd98a", signText: "#fff1c8",
    wall: ["#fff8ea", "#f3e2bd"], ball: ["#a8465a", "#ffeab9", "#6a3a2c", "#ffc978"],
  },
  prize: {
    a: "#6a3fb5", b: "#ffd98a", sign: ["#8f66dc", "#5f37a8"], signEdge: "#ffd98a", signText: "#fff1c8",
    wall: ["#fbf6ff", "#e6dbf6"], ball: ["#9c7ae6", "#f6efff", "#58408f", "#ffd9a0"],
  },
};

/** The Poké Ball in the window's corner, drawn softly (shaded halves, a rim of light, a pale belt, a glossy button) so that at a low opacity it is a quiet
    picture on the wall rather than a logo: it turns slowly while motion is on, under a warm light. */
function ShopBall({ colors, spin }: { colors: readonly string[]; spin: boolean }) {
  const [top, bottom, line, glow] = colors;
  const id = useId().replace(/:/g, "");
  return (
    <div className="shop-ball-wrap">
      <span className="shop-glow" style={{ background: `radial-gradient(closest-side, ${glow}cc, ${glow}00)` }} />
      <svg viewBox="0 0 100 100" aria-hidden className={`shop-ball ${spin ? "shop-ball-spin" : ""}`}>
        <defs>
          <radialGradient id={`${id}t`} cx="34%" cy="24%" r="85%"><stop offset="0" stopColor="#fff" stopOpacity=".85" /><stop offset=".35" stopColor={top} /><stop offset="1" stopColor={top} stopOpacity=".78" /></radialGradient>
          <radialGradient id={`${id}b`} cx="40%" cy="62%" r="80%"><stop offset="0" stopColor="#fff" /><stop offset=".6" stopColor={bottom} /><stop offset="1" stopColor={line} stopOpacity=".45" /></radialGradient>
        </defs>
        <path d="M3 50a47 47 0 0 1 94 0z" fill={`url(#${id}t)`} />
        <path d="M3 50a47 47 0 0 0 94 0z" fill={`url(#${id}b)`} />
        <path d="M14 38a38 38 0 0 1 24-19" fill="none" stroke="#fff" strokeWidth="5.5" strokeLinecap="round" opacity=".7" />
        <path d="M3 46h94v8H3z" fill={line} opacity=".85" />
        <circle cx="50" cy="50" r="47" fill="none" stroke={line} strokeWidth="3.5" />
        <circle cx="50" cy="50" r="42.5" fill="none" stroke="#fff" strokeWidth="1.6" opacity=".55" />
        <circle cx="50" cy="50" r="15" fill={line} />
        <circle cx="50" cy="50" r="10.5" fill={`url(#${id}b)`} />
        <circle cx="46.5" cy="46.5" r="3" fill="#fff" opacity=".85" />
      </svg>
    </div>
  );
}

export function ShopSheet({ shop, pack, onClose }: { shop: ShopMarker; pack: MapPack; onClose: () => void }) {
  const { openItemPage, motion } = usePreview();
  const dex = pack.dex!;
  const stock = dex.shops!;
  const price = (item: number) => dex.itemInfo?.[String(item)]?.[1] ?? 0;
  const department = !shop.common && stock.special.some((one, index) => shop.special.includes(index) && /department store/i.test(one.label));
  const prizes = stock.special.find((one, index) => shop.special.includes(index) && one.unit);
  const look = prizes ? LOOKS.prize : department ? LOOKS.department : LOOKS.mart;
  const groups = useMemo<Group[]>(() => {
    const own = stock.special.filter((_, index) => shop.special.includes(index));
    const cheapestFirst = (items: number[]) => [...new Set(items)].sort((a, b) => (price(a) || Infinity) - (price(b) || Infinity) || itemLook(pack, a).name.localeCompare(itemLook(pack, b).name));
    if (!shop.common) {
      return own.map((one, index) => {
        if (!one.unit || !one.prices) return { key: `s${index}`, name: counterName(one.label), items: cheapestFirst(one.items) };
        // A counter that sells for coins or Battle Points: its own prices, cheapest first, the game's order among the same.
        const cost = new Map(one.items.map((item, at) => [item, one.prices![at]] as const));
        const items = [...new Set(one.items)].sort((a, b) => (cost.get(a) ?? 0) - (cost.get(b) ?? 0));
        // "Exchange Service Corner, Items": the counter is what follows the comma; a shop with one counter has just its prizes.
        const name = one.label.includes(",") ? counterName(one.label.slice(one.label.indexOf(",") + 1).trim()) : "Prizes";
        return { key: `s${index}`, name, items, unit: one.unit, cost };
      });
    }
    // Its own special stock is sold from the first, whatever the badges, so it is in every step.
    const always = own.flatMap((one) => one.items);
    return [...new Set(stock.common.map(([, step]) => step))].sort((a, b) => a - b).map((step, index) => {
      const badges = stock.stepBadges[step - 1] ?? 0;
      return {
        key: `c${step}`, name: index === 0 ? "At the start" : `${badges} badge${badges === 1 ? "" : "s"}`,
        items: cheapestFirst([...always, ...stock.common.filter(([, one]) => one <= step).map(([item]) => item)]),
      };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pack, shop]);
  const [chosen, setChosen] = useState(groups[0]?.key ?? "");
  const open = groups.find((group) => group.key === chosen) ?? groups[0];
  // Up and down step through the choices as well as left and right, and keep the page behind from reacting, as on the Pickup page.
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
  // Never shorter than a shop's menu looks right at, however few things a shop sells.
  const tallest = Math.max(MIN_ROWS, ...groups.map((group) => group.items.length));
  // A stock too long for the window's height is laid out in two columns instead of a list that scrolls (the owner: "the shop menu is scrollable now"). What is not
  // the list (awning, sign, choices, counter) is as tall as it is however the list is laid out, so it is measured once and the fullest choice is tried against what is left.
  const interior = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(1);
  useLayoutEffect(() => {
    const fitColumns = (sync = true) => {
      const box = interior.current, list = body.current;
      // The dialog opens a moment after it is drawn (`showModal` runs in an effect), and has no size until then: the window's own size change fits it again.
      if (!box || !list || !box.clientHeight) return;
      const cap = parseFloat(getComputedStyle(box).maxHeight);
      const room = (Number.isFinite(cap) ? cap : window.innerHeight - 40) - (box.scrollHeight - list.getBoundingClientRect().height);
      const wanted = tallest * ROW > room && window.innerWidth >= TWO_COLUMNS_FROM ? 2 : 1;
      // From a resize it is made before the next picture is drawn (no frame of one column); from this effect React does it before drawing anyway.
      if (sync) flushSync(() => setColumns(wanted)); else setColumns(wanted);
    };
    fitColumns(false);
    const refit = () => fitColumns();
    const watcher = new ResizeObserver(refit);
    watcher.observe(interior.current!);
    window.addEventListener("resize", refit);
    return () => { watcher.disconnect(); window.removeEventListener("resize", refit); };
  }, [tallest, groups.length]);
  const shownRows = columns === 2 ? Math.ceil(tallest / 2) : tallest;
  const per = Math.ceil((open?.items.length ?? 0) / columns);
  const stacks = Array.from({ length: columns }, (_, at) => (open?.items ?? []).slice(at * per, (at + 1) * per));
  // A row is its own small grid on the list's two columns (the item, the price), so every price tag in a column is as wide as the widest price there
  // ("20,000 coins") and never runs into the hole of its string.
  const row = (item: number) => {
    const { name, picture } = itemLook(pack, item);
    return (
      <li key={item} className="col-span-2 grid grid-cols-subgrid">
        <button type="button" onClick={() => openItemPage(item)} title={`${name}: open its page`}
          className="shop-row col-span-2 grid h-6 grid-cols-subgrid items-center overflow-hidden rounded-lg border-2 pl-1.5 pr-0 text-left">
          <span className="flex min-w-0 items-center gap-2">
            <ItemIcon name={picture} className="size-5 shrink-0" />
            <span className="min-w-0 truncate text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{name}</span>
          </span>
          {/* The price on a tag hung on the shelf. */}
          <span className="shop-tag tabular-nums">
            {open?.cost ? `${(open.cost.get(item) ?? 0).toLocaleString()} ${open.unit}` : price(item) ? `₽${price(item).toLocaleString()}` : "—"}
          </span>
        </button>
      </li>
    );
  };
  return (
    <Dialog label={shopName(pack, shop)} onClose={onClose}
      className={`m-auto max-h-none ${columns === 2 ? "w-[min(62rem,calc(100vw-1.5rem))]" : "w-[min(46rem,calc(100vw-1.5rem))]"} max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!`}>
      {/* The shop's frame: the wallpaper, and the Poké Ball in its bottom right corner. The ball is the frame's own layer and not part of what scrolls (it hung out
          below the counter and made the window scroll past it), and the frame clips it. */}
      <div className="shop-interior relative overflow-hidden" style={{ "--a": look.a, "--b": look.b, "--wall-a": look.wall[0], "--wall-b": look.wall[1] } as CSSProperties}>
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden"><ShopBall colors={look.ball} spin={motion} /></div>
        <div ref={interior} className="no-scrollbar relative z-[1] max-h-[calc(100dvh-2.5rem)] overflow-y-auto overflow-x-hidden">
          {/* The awning over the window: stripes with a scalloped fringe. */}
          <div aria-hidden className="shop-awning"><div className="shop-awning-top" /><div className="shop-awning-fringe" /></div>
          <div className="pointer-events-none sticky top-0 z-10 h-0">
            <span className="pointer-events-auto absolute right-2 top-1"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
          </div>
          <div className="relative z-[1] space-y-2 px-4 pb-3 pt-3">
            {/* The shop's banner under the awning: the kind of shop in a round badge, the name on a band in the shop's colour. */}
            <h2 className={`shop-banner mr-10 flex items-center gap-2.5 rounded-xl py-1 pl-1.5 pr-4 leading-tight ${shopName(pack, shop).length > 26 ? "text-xl" : "text-2xl"}`}
              style={{ background: `linear-gradient(${look.sign[0]}, ${look.sign[1]})`, color: look.signText, "--edge": look.signEdge } as CSSProperties}>
              <span className="shop-banner-badge grid size-8 shrink-0 place-items-center rounded-full">
                {department || prizes ? <ShopIcon className="size-5" /> : <Pokeball className="size-6" />}
              </span>
              <span className="min-w-0 truncate">{shopName(pack, shop)}</span>
            </h2>
            {/* The choices in one row, exactly as on the Pickup page (a prize counter with only one has nothing to choose). */}
            {(groups.length > 1 || !prizes) && <Choices label={prizes ? "Counter" : department ? "Floor" : "Badges"} value={open?.key ?? ""} onChange={setChosen} options={groups.map((group) => [group.key, group.name] as const)} full tight compact />}
            <div ref={body} className="grid items-start gap-x-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, minHeight: shownRows * ROW }}>
              {stacks.map((stack, at) => <ul key={at} className="grid grid-cols-[minmax(0,1fr)_max-content] content-start gap-y-px">{stack.map((item) => row(item))}</ul>)}
            </div>
          </div>
          {/* The counter along the bottom. */}
          <div aria-hidden className="shop-counter" />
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
