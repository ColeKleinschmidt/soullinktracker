// A shop's stock, as a window over the map, laid out like the Pickup page: a horizontal row of choices on top (the left and right arrow keys, and
// up and down, step through it), and the chosen entry's items below it in one vertical table, a row each, cheapest first.
// A Poké Mart's choices are its badge steps: "At the start" is what it sells with no badge (its own special stock included, which is always
// sold), and each step after it lists EVERYTHING sold with that many badges, not only what is new. The department store's choices are its
// floors. A Poké Mart is dressed blue and white; the department store red and gold; a prize counter violet and gold. Every window is a little shop (the owner:
// "make the design more welcoming and fancier like an actual store"): a striped awning with a scalloped fringe, a hanging sign, the clerk's greeting, wallpaper,
// price tags on the shelves, a wooden counter along the bottom and, behind it all, a big pale Poké Ball turning slowly in the corner (still when motion is off).
// Shops are markers on the doors of the buildings they are in (the pack's `shops`); the stock itself is the game's (dex.shops).
import { useEffect, useMemo, useState, type CSSProperties } from "react";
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

/** The ways a shop is dressed: a Poké Mart blue and white, the department store red and gold, a prize counter (coins, Battle Points) violet and gold. `a` and
    `b` are the awning's two stripes, `wall` the wallpaper's two tones, `ball` the Poké Ball turning in the corner (a plain one, a Luxury Ball, a Master Ball). */
const LOOKS = {
  mart: {
    a: "#2f6fd4", b: "#ffffff", sign: "linear-gradient(#4a97e8 0 48%, #2f6fd4 48% 100%)", signEdge: "#b6e2ff", signText: "#fff",
    wall: ["#f4f9ff", "#dfeaf8"], ball: ["#e5453a", "#ffffff"], hello: "Welcome! How may I serve you?",
  },
  department: {
    a: "#9c2433", b: "#ffd98a", sign: "linear-gradient(#c8404f 0 48%, #9c2433 48% 100%)", signEdge: "#ffd98a", signText: "#fff1c8",
    wall: ["#fff8ea", "#f3e2bd"], ball: ["#3a2a2e", "#f3e3c0"], hello: "Welcome! Take your time and look around.",
  },
  prize: {
    a: "#6a3fb5", b: "#ffd98a", sign: "linear-gradient(#8a5fd6 0 48%, #6a3fb5 48% 100%)", signEdge: "#ffd98a", signText: "#fff1c8",
    wall: ["#fbf6ff", "#e6dbf6"], ball: ["#7b4bd0", "#efe4ff"], hello: "Welcome! Which prize would you like?",
  },
};

/** What a counter that sells for coins or Battle Points is paid in, written out for the line under the shop's sign. */
const PAID_IN: Record<string, string> = { coins: "Paid in Game Corner coins", BP: "Paid in Battle Points" };

/** The big pale Poké Ball in the window's corner: it turns slowly while motion is on. */
function ShopBall({ top, bottom, spin }: { top: string; bottom: string; spin: boolean }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={`shop-ball ${spin ? "shop-ball-spin" : ""}`}>
      <path d="M2 50a48 48 0 0 1 96 0z" fill={top} />
      <path d="M2 50a48 48 0 0 0 96 0z" fill={bottom} />
      <path d="M17 36a36 36 0 0 1 22-17" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".55" />
      <path d="M2 50h31M67 50h31" stroke="#10203a" strokeWidth="6" />
      <circle cx="50" cy="50" r="48" fill="none" stroke="#10203a" strokeWidth="5" />
      <circle cx="50" cy="50" r="15" fill={bottom} stroke="#10203a" strokeWidth="6" />
      <circle cx="50" cy="50" r="6" fill="#fff" stroke="#10203a" strokeWidth="3" />
    </svg>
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
  const row = (item: number) => {
    const { name, picture } = itemLook(pack, item);
    return (
      <li key={item}>
        <button type="button" onClick={() => openItemPage(item)} title={`${name}: open its page`}
          className="shop-row flex h-6 w-full items-center gap-2 overflow-hidden rounded-lg border-2 pl-1.5 pr-0 text-left">
          <ItemIcon name={picture} className="size-5 shrink-0" />
          <span className="min-w-0 flex-1"><span className="inline-block max-w-full truncate align-bottom text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{name}</span></span>
          {/* The price on a tag hung on the shelf. */}
          <span className={`shop-tag tabular-nums ${open?.cost ? "w-[9rem]" : "w-[6rem]"}`}>
            {open?.cost ? `${(open.cost.get(item) ?? 0).toLocaleString()} ${open.unit}` : price(item) ? `₽${price(item).toLocaleString()}` : "—"}
          </span>
        </button>
      </li>
    );
  };
  return (
    <Dialog label={shopName(pack, shop)} onClose={onClose}
      className="m-auto max-h-none w-[min(46rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="shop-interior no-scrollbar relative max-h-[calc(100dvh-2.5rem)] overflow-y-auto overflow-x-hidden"
        style={{ "--a": look.a, "--b": look.b, "--wall-a": look.wall[0], "--wall-b": look.wall[1] } as CSSProperties}>
        {/* The awning over the window: stripes with a scalloped fringe. */}
        <div aria-hidden className="shop-awning"><div className="shop-awning-top" /><div className="shop-awning-fringe" /></div>
        <div className="pointer-events-none sticky top-0 z-10 h-0">
          <span className="pointer-events-auto absolute right-2 top-1"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
        </div>
        <div className="relative z-[1] space-y-2 px-4 pb-3 pt-5">
          {/* The shop's sign, hung from the awning, and what the clerk says. */}
          <h2 className={`shop-sign flex w-fit max-w-[calc(100%-2.5rem)] items-center gap-2 rounded-xl border-[3px] border-ink px-3 leading-tight [text-shadow:2px_2px_0_#10203a] ${shopName(pack, shop).length > 26 ? "text-xl" : "text-2xl"}`}
            style={{ background: look.sign, color: look.signText, boxShadow: `inset 0 0 0 2px ${look.signEdge}` }}>
            {department || prizes ? <ShopIcon className="size-5" /> : <Pokeball className="size-6" />}<span className="min-w-0 truncate">{shopName(pack, shop)}</span>
          </h2>
          <p className="shop-hello">
            <span>{look.hello}{prizes?.unit ? ` ${PAID_IN[prizes.unit] ?? `Paid in ${prizes.unit}`}.` : ""}</span>
          </p>
          {/* The choices in one row, exactly as on the Pickup page (a prize counter with only one has nothing to choose). */}
          {(groups.length > 1 || !prizes) && <Choices label={prizes ? "Counter" : department ? "Floor" : "Badges"} value={open?.key ?? ""} onChange={setChosen} options={groups.map((group) => [group.key, group.name] as const)} full tight compact />}
          <ul className="space-y-px" style={{ minHeight: tallest * ROW }}>
            {open?.items.map((item) => row(item))}
          </ul>
        </div>
        {/* The counter along the bottom. */}
        <div aria-hidden className="shop-counter" />
        {/* The Poké Ball behind it all, in the corner of what can be seen (it stays there as the list scrolls). */}
        <div aria-hidden className="pointer-events-none sticky bottom-0 z-0 h-0">
          <ShopBall top={look.ball[0]} bottom={look.ball[1]} spin={motion} />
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
