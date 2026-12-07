// A room of a cave, tower or building that is not on the overworld (Mt. Coronet's floors, Spear Pillar, the Battle Frontier, Old Chateau, Amity
// Square...): the picture the builder drew of it, the items that lie in it and its doors. A door leads to the next room (its place is written
// beside it when that is another place) or out to the overworld. Drag to move, scroll or use the buttons to zoom.
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Dialog } from "../components/ui";
import { itemUrl } from "../lib/sprites";
import { Icon } from "./icons";
import type { GroundItem } from "./mapItems";
import type { MapPack, SubMap } from "./mapPack";
import { pictureUrl } from "./mapPack";
import { Button, usePreview } from "./parts";

const LEAST_ZOOM = 0.3;
const MOST_ZOOM = 10;
/** Doors this close (in tiles) that lead to the same room are one door: a doorway is a few tiles wide. */
const SAME_DOOR = 4;

interface View { zoom: number; x: number; y: number }

/** A symbol made of whole pixels, so it matches the map's own zoom buttons. */
function PixelGlyph({ path }: { path: string }) {
  return <svg viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden className="size-4"><path d={path} fill="currentColor" /></svg>;
}

export function SubMapSheet({ pack, mapId, items, focus, onClose }: {
  pack: MapPack;
  /** The room to open on. */
  mapId: number;
  /** Every item of the world, of which the ones in this room are drawn. */
  items: GroundItem[];
  /** An item to bring into view, when opened from one. */
  focus: GroundItem | null;
  onClose: () => void;
}) {
  const { openItemPage } = usePreview();
  const rooms = pack.submaps ?? [];
  const [current, setCurrent] = useState(mapId);
  const [flash, setFlash] = useState<string | null>(focus?.key ?? null);
  const here = rooms.find((room) => room.id === current) ?? rooms.find((room) => room.id === mapId);
  const area = pack.areas.find((one) => one.id === here?.area);
  const side = pack.square * pack.detail;
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    watcher.observe(frame.current!);
    return () => watcher.disconnect();
  }, []);

  const picture = here ? { width: here.w * side, height: here.h * side } : { width: 1, height: 1 };
  const inHere = useMemo(() => items.filter((one) => one.sub?.map === here?.id), [items, here?.id]);
  // The rooms of this place, in the order of the game's numbers, for the row of buttons.
  const siblings = useMemo(() => rooms.filter((room) => room.area === here?.area).sort((a, b) => a.id - b.id), [rooms, here?.area]);

  /** Fits the whole picture in the frame, or shows one spot of it close. */
  const fit = (spot?: [number, number]) => {
    if (!size.width) return;
    const whole = Math.min(size.width / picture.width, size.height / picture.height);
    const zoom = Math.max(LEAST_ZOOM, Math.min(MOST_ZOOM, spot ? Math.max(whole, 3) : Math.min(whole, 4)));
    const centre = spot ? [(spot[0] + 0.5) * pack.detail, (spot[1] + 0.5) * pack.detail] : [picture.width / 2, picture.height / 2];
    setView({ zoom, x: size.width / 2 - centre[0] * zoom, y: size.height / 2 - centre[1] * zoom });
  };
  // On the first size, and whenever another room is chosen.
  const shown = useRef<number | null>(null);
  useEffect(() => {
    if (!size.width || !here || shown.current === here.id) return;
    shown.current = here.id;
    const target = focus?.sub?.map === here.id ? focus.sub.at : undefined;
    fit(target);
  }, [size, here]);  // eslint-disable-line react-hooks/exhaustive-deps

  const zoomAt = (factor: number, px: number, py: number) => setView((now) => {
    if (!now) return now;
    const zoom = Math.max(LEAST_ZOOM, Math.min(MOST_ZOOM, now.zoom * factor));
    return { zoom, x: px - ((px - now.x) / now.zoom) * zoom, y: py - ((py - now.y) / now.zoom) * zoom };
  });
  useEffect(() => {
    const element = frame.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * 0.0016), event.clientX - box.left, event.clientY - box.top);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const down = (event: PointerEvent) => {
    if ((event.target as Element).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const move = (event: PointerEvent) => {
    const last = drag.current;
    if (!last || last.id !== event.pointerId) return;
    const dx = event.clientX - last.x, dy = event.clientY - last.y;
    drag.current = { ...last, x: event.clientX, y: event.clientY };
    setView((now) => now && { ...now, x: now.x + dx, y: now.y + dy });
  };
  const up = () => { drag.current = null; };

  if (!here || !area) return null;
  const roomOf = (id: number): SubMap | undefined => rooms.find((room) => room.id === id);
  // The doors, with doorways a few tiles wide counted once.
  const doors = here.doors.filter(([x, y, to], index) => !here.doors.slice(0, index).some(([ox, oy, oto]) => oto === to && Math.hypot(ox - x, oy - y) <= SAME_DOOR));
  const placeOf = (map: number) => pack.areas.find((one) => one.id === pack.maps?.[map]?.[0]);
  const at = (x: number, y: number) => view ? { left: view.x + (x + 0.5) * pack.detail * view.zoom, top: view.y + (y + 0.5) * pack.detail * view.zoom } : { left: 0, top: 0 };
  const goTo = (to: number) => { setCurrent(to); setFlash(null); };

  return (
    <Dialog label={`${area.name}, inside`} onClose={onClose}
      className="m-auto max-h-none w-[min(64rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="flex max-h-[calc(100dvh-2.5rem)] flex-col">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b-[3px] border-ink px-4 py-2 pr-14">
          <h2 className="text-3xl">{area.name}</h2>
          {siblings.length > 1 && (
            <div role="group" aria-label="Rooms" className="flex flex-wrap gap-1">
              {siblings.map((room, index) => (
                <Button key={room.id} aria-pressed={room.id === here.id} className="h-7 min-w-7 py-0! px-1.5!" onClick={() => goTo(room.id)}
                  title={`Room ${index + 1} of ${siblings.length}${items.some((one) => one.sub?.map === room.id) ? `, ${items.filter((one) => one.sub?.map === room.id).length} item(s)` : ""}`}>{index + 1}</Button>
              ))}
            </div>
          )}
          <span className="text-muted">{here.w * here.h > 1 ? `${here.w} by ${here.h} squares` : ""}</span>
          <span className="pointer-events-auto absolute right-2 top-2"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
        </div>

        <div ref={frame} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          className="relative h-[min(62dvh,40rem)] min-h-72 shrink-0 cursor-grab touch-none select-none overflow-hidden bg-[#181c2c] active:cursor-grabbing">
          {view && (
            <img key={here.matrix} src={pictureUrl(pack, `sub_${here.matrix}.png`)} alt={`Map of ${area.name}`} draggable={false} onLoad={() => setLoaded(true)}
              className="pointer-events-none absolute left-0 top-0 max-w-none [image-rendering:pixelated]"
              style={{ width: picture.width * view.zoom, height: picture.height * view.zoom, transform: `translate(${view.x}px, ${view.y}px)`, transformOrigin: "0 0", opacity: loaded ? 1 : 0.4 }} />
          )}
          {view && doors.map(([x, y, to], index) => {
            const room = roomOf(to);
            const place = placeOf(to);
            const out = pack.maps?.[to]?.[1] === 1;
            const other = place && place.id !== here.area;
            const key = `door-${index}`;
            // A place with two doors (a facility's front and side) is named at the first only, so two names never sit on one another.
            const first = !doors.slice(0, index).some(([, , earlier]) => placeOf(earlier)?.id === place?.id && pack.maps?.[earlier]?.[1] !== 1);
            const label = out ? "Out" : other && first ? place.name : null;
            return (
              <div key={key} className="map-spot z-10" style={at(x, y)}>
                <button type="button" disabled={!out && !room} onClick={() => (out ? onClose() : goTo(to))}
                  onPointerEnter={() => setHovered(key)} onPointerLeave={() => setHovered(null)}
                  title={out ? "A way out, to the overworld" : room ? `A door to ${place?.name ?? "another room"}` : `A door to ${place?.name ?? "somewhere not shown"}`}
                  aria-label={out ? "Way out" : `Door to ${place?.name ?? "another room"}`}
                  className={`map-pin map-pin-inside map-door ${out ? "map-pin-none" : other ? "map-pin-open" : "map-pin-caught"} ${!out && !room ? "opacity-50" : ""}`} />
                {(label || hovered === key) && <span className="map-label">{label ?? place?.name ?? "Door"}</span>}
              </div>
            );
          })}
          {view && inHere.map((one) => {
            const spot = at(one.sub!.at[0], one.sub!.at[1]);
            return (
              <button key={one.key + one.sub!.at.join(",")} type="button" onClick={() => { setFlash(one.key); openItemPage(one.id); }}
                title={`${one.name}${one.count > 1 ? ` x${one.count}` : ""}${one.source === "hidden" ? " (hidden)" : ""}: open its page`} aria-label={one.name}
                className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full hover:scale-110 ${flash === one.key ? "map-pin-chosen" : ""}`} style={spot}>
                <img src={itemUrl(one.picture)} alt="" className={`sprite ${view.zoom >= 2 ? "size-7" : "size-5"} rounded-full border-2 bg-[#ff9d2e]/45 p-px ${one.source === "hidden" ? "border-dashed border-white/90" : "border-white/55"}`} />
              </button>
            );
          })}
          <div className="absolute bottom-2 right-2 z-30 flex flex-col gap-1.5">
            <Button aria-label="Zoom in" className="size-10 p-0!" onClick={() => zoomAt(1.5, size.width / 2, size.height / 2)}><PixelGlyph path="M3 0h1v7H3zM0 3h7v1H0z" /></Button>
            <Button aria-label="Zoom out" className="size-10 p-0!" onClick={() => zoomAt(1 / 1.5, size.width / 2, size.height / 2)}><PixelGlyph path="M0 3h7v1H0z" /></Button>
            <Button aria-label="Show the whole room" className="h-10 px-1.5! py-0!" onClick={() => fit()}>All</Button>
          </div>
        </div>

        <div className="min-h-0 overflow-y-auto px-4 py-2">
          {inHere.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {inHere.map((one) => (
                <li key={one.key + one.sub!.at.join(",")}>
                  <button type="button" onClick={() => { setFlash(one.key); fit(one.sub!.at); }} title="Show it in the room"
                    className={`flex items-center gap-1.5 rounded-lg border-2 px-1.5 py-0.5 hover:border-ink ${flash === one.key ? "border-[#e0a800] bg-[#fff4cc]" : "border-line bg-white"}`}>
                    <img src={itemUrl(one.picture)} alt="" className="sprite size-6" />{one.name}{one.count > 1 ? ` x${one.count}` : ""}
                    {one.source === "hidden" && <span className="rounded bg-raised px-1 text-muted">Hidden</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted">No items lie in this room.</p>}
        </div>
      </div>
    </Dialog>
  );
}
