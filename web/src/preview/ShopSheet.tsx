// A shop's stock, as a window over the map: each item with its price, and for the common stock the badges it takes.
// Shops are markers on the doors of the buildings they are in (the pack's `shops`); the stock itself is the game's (dex.shops).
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

const needs = (badges: number) => badges === 0 ? "from the start" : `with ${badges} badge${badges === 1 ? "" : "s"}`;

export function ShopSheet({ shop, pack, onClose }: { shop: ShopMarker; pack: MapPack; onClose: () => void }) {
  const { openItemPage } = usePreview();
  const dex = pack.dex!;
  const stock = dex.shops!;
  const price = (item: number) => dex.itemInfo?.[String(item)]?.[1] ?? 0;
  const row = (item: number, note?: string) => {
    const { name, picture } = itemLook(pack, item);
    return (
      <li key={`${item}-${note ?? ""}`}>
        <button type="button" onClick={() => { onClose(); openItemPage(item); }} title={`${name}: open its page`}
          className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-2 py-0.5 text-left hover:border-ink">
          <ItemIcon name={picture} className="size-7 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{name}</span>
          {note && <span className="shrink-0 text-muted">{note}</span>}
          <span className="w-20 shrink-0 text-right tabular-nums">{price(item) ? `₽${price(item).toLocaleString()}` : "—"}</span>
        </button>
      </li>
    );
  };
  const specials = stock.special.map((one, index) => ({ one, index })).filter(({ index }) => shop.special.includes(index));
  const common = [...stock.common].sort((a, b) => a[1] - b[1]);
  return (
    <Dialog label={shopName(pack, shop)} onClose={onClose}
      className="m-auto max-h-none w-[min(36rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="no-scrollbar relative max-h-[calc(100dvh-2.5rem)] overflow-y-auto">
        <div className="pointer-events-none sticky top-0 z-10 h-0">
          <span className="pointer-events-auto absolute right-2 top-2"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
        </div>
        <div className="space-y-4 px-4 py-[15px]">
          <h2 className="pr-10 text-3xl leading-tight">{shopName(pack, shop)}</h2>
          {specials.map(({ one, index }) => (
            <section key={index} className="space-y-1.5">
              <h3 className="section-bar">{one.label || "Only here"} <span className="text-muted">{one.items.length}</span></h3>
              <ul className="space-y-1">{one.items.map((item) => row(item))}</ul>
            </section>
          ))}
          {shop.common && (
            <section className="space-y-1.5">
              <h3 className="section-bar">{specials.length ? "Also, in every Poké Mart" : "For sale"} <span className="text-muted">{common.length}</span></h3>
              <p className="text-muted">More of it is sold as you win badges.</p>
              <ul className="space-y-1">{common.map(([item, step]) => row(item, needs(stock.stepBadges[step - 1] ?? 0)))}</ul>
            </section>
          )}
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
