// A room of a cave, tower or building that is not on the overworld (Mt. Coronet's floors, Spear Pillar, the Battle Frontier, Old Chateau, Amity
// Square...), in the map's own panel in place of the overworld: the picture the builder drew of it, the items that lie in it and its doors. A door leads
// to the next room (the place it opens into is written beside it when that is another place) or out to the overworld. Drag to move, scroll or use the
// buttons to zoom. Which room is shown, and what a door does, is the page's to say.
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { itemUrl } from "../lib/sprites";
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

export function SubMapView({ pack, mapId, items, focus, onRoom, onOut }: {
  pack: MapPack;
  /** The room shown. */
  mapId: number;
  /** Every item of the world, of which the ones in this room are drawn. */
  items: GroundItem[];
  /** An item to bring into view and mark, when the room was opened from one. */
  focus: GroundItem | null;
  /** A door to another room was taken. */
  onRoom: (map: number) => void;
  /** A way out to the overworld was taken. */
  onOut: () => void;
}) {
  const { openItemPage } = usePreview();
  const rooms = pack.submaps ?? [];
  const here = rooms.find((room) => room.id === mapId);
  const area = pack.areas.find((one) => one.id === here?.area);
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(focus?.key ?? null);
  const picture = here ? { width: here.w * pack.square * pack.detail, height: here.h * pack.square * pack.detail } : { width: 1, height: 1 };
  const inHere = useMemo(() => items.filter((one) => one.sub?.map === mapId), [items, mapId]);

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    watcher.observe(frame.current!);
    return () => watcher.disconnect();
  }, []);

  /** Fits the whole picture in the frame, or shows one spot of it close. */
  const fit = (spot?: [number, number]) => {
    if (!size.width || !here) return;
    const whole = Math.min(size.width / picture.width, size.height / picture.height);
    const zoom = Math.max(LEAST_ZOOM, Math.min(MOST_ZOOM, spot ? Math.max(whole, 3) : Math.min(whole, 4)));
    const centre = spot ? [(spot[0] + 0.5) * pack.detail, (spot[1] + 0.5) * pack.detail] : [picture.width / 2, picture.height / 2];
    setView({ zoom, x: size.width / 2 - centre[0] * zoom, y: size.height / 2 - centre[1] * zoom });
  };
  // Whenever another room is shown (or the frame first has a size), and when an item is asked for.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const stamp = `${mapId}:${focus?.key ?? ""}`;
    if (!size.width || !here || shown.current === stamp) return;
    shown.current = stamp;
    setLoaded(false);
    setFlash(focus?.key ?? null);
    fit(focus?.sub?.map === mapId ? focus.sub.at : undefined);
  }, [size, here, mapId, focus]);  // eslint-disable-line react-hooks/exhaustive-deps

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

  const roomOf = (id: number): SubMap | undefined => rooms.find((room) => room.id === id);
  const placeOf = (map: number) => pack.areas.find((one) => one.id === pack.maps?.[map]?.[0]);
  // The doors, with doorways a few tiles wide counted once.
  const doors = here ? here.doors.filter(([x, y, to], index) => !here.doors.slice(0, index).some(([ox, oy, oto]) => oto === to && Math.hypot(ox - x, oy - y) <= SAME_DOOR)) : [];
  const at = (x: number, y: number) => view ? { left: view.x + (x + 0.5) * pack.detail * view.zoom, top: view.y + (y + 0.5) * pack.detail * view.zoom } : { left: 0, top: 0 };

  return (
    <div ref={frame} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label={area ? `Inside ${area.name}` : "Inside"}
      className="relative size-full cursor-grab touch-none select-none overflow-hidden bg-[#181c2c] active:cursor-grabbing">
      {here && view && (
        <img key={here.matrix} src={pictureUrl(pack, `sub_${here.matrix}.png`)} alt={`Map of ${area?.name ?? "the room"}`} draggable={false} onLoad={() => setLoaded(true)}
          className="pointer-events-none absolute left-0 top-0 max-w-none [image-rendering:pixelated]"
          style={{ width: picture.width * view.zoom, height: picture.height * view.zoom, transform: `translate(${view.x}px, ${view.y}px)`, transformOrigin: "0 0", opacity: loaded ? 1 : 0.4 }} />
      )}
      {here && view && doors.map(([x, y, to], index) => {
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
            <button type="button" disabled={!out && !room} onClick={() => (out ? onOut() : onRoom(to))}
              onPointerEnter={() => setHovered(key)} onPointerLeave={() => setHovered(null)}
              title={out ? "A way out, to the overworld" : room ? `A door to ${place?.name ?? "another room"}` : `A door to ${place?.name ?? "somewhere not shown"}`}
              aria-label={out ? "Way out" : `Door to ${place?.name ?? "another room"}`}
              className={`map-pin map-pin-inside map-door ${out ? "map-pin-none" : other ? "map-pin-open" : "map-pin-caught"} ${!out && !room ? "opacity-50" : ""}`} />
            {(label || hovered === key) && <span className="map-label">{label ?? place?.name ?? "Door"}</span>}
          </div>
        );
      })}
      {view && inHere.map((one) => (
        <button key={one.key + one.sub!.at.join(",")} type="button" onClick={() => { setFlash(one.key); openItemPage(one.id); }}
          title={`${one.name}${one.count > 1 ? ` x${one.count}` : ""}${one.source === "hidden" ? " (hidden)" : ""}: open its page`} aria-label={one.name}
          className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full hover:scale-110 ${flash === one.key ? "map-pin-chosen" : ""}`} style={at(one.sub!.at[0], one.sub!.at[1])}>
          <img src={itemUrl(one.picture)} alt="" className={`sprite ${view.zoom >= 2 ? "size-7" : "size-5"} rounded-full border-2 bg-[#ff9d2e]/45 p-px ${one.source === "hidden" ? "border-dashed border-white/90" : "border-white/55"}`} />
        </button>
      ))}
      {here && inHere.length === 0 && (
        <p className="pointer-events-none absolute bottom-2 left-2 z-30 rounded-lg border-2 border-ink bg-raised/95 px-2 py-0.5 text-muted">No items lie in this room.</p>
      )}
      <div className="absolute bottom-2 right-2 z-30 flex flex-col gap-1.5">
        <Button aria-label="Zoom in" className="size-10 p-0!" onClick={() => zoomAt(1.5, size.width / 2, size.height / 2)}><PixelGlyph path="M3 0h1v7H3zM0 3h7v1H0z" /></Button>
        <Button aria-label="Zoom out" className="size-10 p-0!" onClick={() => zoomAt(1 / 1.5, size.width / 2, size.height / 2)}><PixelGlyph path="M0 3h7v1H0z" /></Button>
        <Button aria-label="Show the whole room" className="h-10 px-1.5! py-0!" onClick={() => fit()}>All</Button>
      </div>
    </div>
  );
}
