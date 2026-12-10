// A room of a cave, tower or building that is not on the overworld (Mt. Coronet's floors, Spear Pillar, the Battle Frontier, Old Chateau, Amity
// Square, a house...), in the map's own panel in place of the overworld: the picture the builder drew of it, the items that lie in it, its doors and
// your partner if they are in it. A door leads to the next room (named beside it) or out to the overworld, and the room it opens into is shown with
// the tile you arrive at in the middle. Drag to move, scroll or use the buttons to zoom. Which room is shown, and what a door does, is the page's to say.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { itemUrl } from "../lib/sprites";
import type { GroundItem } from "./mapItems";
import { partnerFeed, pictureUrl, type MapPack } from "./mapPack";
import { Button, usePreview } from "./parts";
import { FloorRail } from "./FloorRail";
import { PartnerFace, PartnerMarker } from "./PartnerMarker";
import { PersonSprite } from "./PersonSprite";
import { useFrameChange } from "./useFrameChange";
import { itemsIn, landingOf, peopleOf, riseAt, roomById, roomLabel, siblingsOf, type Inside } from "./rooms";

const LEAST_ZOOM = 0.3;
const MOST_ZOOM = 10;
/** Doors this close (in tiles) that lead to the same room are one door: a doorway is a few tiles wide. */
const SAME_DOOR = 4;
/** A door's name shows at once from this zoom up; below it, while the pointer is on the door. */
const NAME_ZOOM = 1.5;
/** How long a glide to a new view lasts, in milliseconds (the same as `.room-glide` in preview.css). */
const GLIDE = 400;
/** A room that fits its frame at this size or bigger (screen pixels for each picture pixel: 1 is the picture as drawn) is shown whole, even when a door puts you on one tile of it. */
const FITS_WHOLE = 1;
/** A spot of a room too big to show whole is shown at least this close; an item that was asked for, at least this close wherever it is. */
const NEAR = 2.2, CLOSE = 3;
/** Tiles of dark ground left round a room that is shown whole. */
const MARGIN = 2;

interface View { zoom: number; x: number; y: number }

/** A symbol made of whole pixels, so it matches the map's own zoom buttons. */
function PixelGlyph({ path }: { path: string }) {
  return <svg viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden className="size-4"><path d={path} fill="currentColor" /></svg>;
}

export function SubMapView({ pack, inside, items, partner, onRoom, onOut }: {
  pack: MapPack;
  /** The room shown, the tile to bring into the middle and the item that was asked for, if any. */
  inside: Inside;
  /** Every item of the world, of which the ones in this room are drawn. */
  items: GroundItem[];
  /** Your partner, if their game says they are in a room of this building: who they are and which room. The tile in it comes from the position feed, so a step redraws only their marker. */
  partner?: { name: string; avatar: string | null; gender?: number | null; map: number } | null;
  /** A door to another room was taken, and the tile it puts you on there. */
  onRoom: (map: number, at: [number, number] | null) => void;
  /** A way out to the overworld was taken. */
  onOut: () => void;
}) {
  const { openItemPage } = usePreview();
  const here = roomById(pack, inside.map);
  const area = pack.areas.find((one) => one.id === here?.area);
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(inside.item?.key ?? null);
  const [glide, setGlide] = useState(false);
  const picture = here ? { width: here.w * pack.square * pack.detail, height: here.h * pack.square * pack.detail } : { width: 1, height: 1 };
  // The part of the picture that is the room (the rest is the dark ground round it), in picture pixels, with a margin.
  const room = here?.box ? { x: (here.box[0] - MARGIN) * pack.detail, y: (here.box[1] - MARGIN) * pack.detail, width: (here.box[2] - here.box[0] + 2 * MARGIN) * pack.detail,
    height: (here.box[3] - here.box[1] + 2 * MARGIN) * pack.detail } : { x: 0, y: 0, ...picture };
  const inHere = useMemo(() => itemsIn(items, inside.map), [items, inside.map]);
  // The rooms of the same building, for the column that goes between the floors.
  const rooms = useMemo(() => (here ? siblingsOf(pack, here) : []), [pack, here]);
  // The people worth looking for who stand in this room (a move tutor).
  const folks = useMemo(() => peopleOf(pack, here?.area ?? null, inside.map), [pack, here?.area, inside.map]);
  // Where the view was last sent, and whether the person has moved it since: a frame that changes size (the page settling, the window resized)
  // sends it again to the same place, until they have.
  const sentTo = useRef<{ spot?: [number, number]; always: boolean }>({ always: false });
  const moved = useRef(false);
  const glideTimer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(glideTimer.current), []);

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    watcher.observe(frame.current!);
    return () => watcher.disconnect();
  }, []);

  /** Shows the whole room in the middle of the frame; or, for a tile to look at (where a door put you, an item), that tile in the middle, close, if
      the room is too big to be shown whole (`always`: close whatever the room's size, for an item that was asked for). */
  const snap = useCallback((spot: [number, number] | undefined, animate: boolean, always = false) => {
    if (!size.width || !here) return;
    sentTo.current = { spot, always };
    moved.current = false;
    const whole = Math.min(size.width / room.width, size.height / room.height);
    const near = !!spot && (always || whole < FITS_WHOLE);
    const zoom = Math.max(LEAST_ZOOM, Math.min(MOST_ZOOM, near ? Math.max(whole, always ? CLOSE : NEAR) : Math.min(whole, 4)));
    const centre = near ? [(spot![0] + 0.5) * pack.detail, (spot![1] + 0.5) * pack.detail] : [room.x + room.width / 2, room.y + room.height / 2];
    setView({ zoom, x: size.width / 2 - centre[0] * zoom, y: size.height / 2 - centre[1] * zoom });
    window.clearTimeout(glideTimer.current);
    setGlide(animate);
    if (animate) glideTimer.current = window.setTimeout(() => setGlide(false), GLIDE);
  }, [size, here, room.x, room.y, room.width, room.height, pack.detail]);

  // The spot a room is first shown at: the item asked for, else where the door put you, else the whole room.
  const first = inside.item?.sub?.map === inside.map ? inside.item.sub.at : inside.at ?? undefined;
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const stamp = `${inside.map}:${inside.item?.key ?? ""}:${inside.at?.join(",") ?? ""}`;
    if (!size.width || !here) return;
    if (shown.current === stamp) {
      if (!moved.current) snap(sentTo.current.spot, false, sentTo.current.always);
      return;
    }
    shown.current = stamp;
    setLoaded(false);
    setFlash(inside.item?.key ?? null);
    snap(first, view !== null, inside.item?.sub?.map === inside.map);
  }, [size, here, inside]);  // eslint-disable-line react-hooks/exhaustive-deps

  // Moves of the mouse and turns of the wheel come faster than frames: they are made together, once for each frame.
  const change = useFrameChange(setView);
  const zoomAt = (factor: number, px: number, py: number) => {
    moved.current = true;
    setGlide(false);
    change((now) => {
      const zoom = Math.max(LEAST_ZOOM, Math.min(MOST_ZOOM, now.zoom * factor));
      return { zoom, x: px - ((px - now.x) / now.zoom) * zoom, y: py - ((py - now.y) / now.zoom) * zoom };
    });
  };
  useEffect(() => {
    const element = frame.current!;
    const onWheel = (event: WheelEvent) => {
      // The floor column scrolls with the wheel, as it does anywhere; it does not zoom the map under it.
      if ((event.target as Element).closest("[data-rail]")) return;
      event.preventDefault();
      const box = element.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * 0.0016), event.clientX - box.left, event.clientY - box.top);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const down = (event: PointerEvent) => {
    if ((event.target as Element).closest("button, [data-rail]")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    moved.current = true;
    setGlide(false);
  };
  const move = (event: PointerEvent) => {
    const last = drag.current;
    if (!last || last.id !== event.pointerId) return;
    const dx = event.clientX - last.x, dy = event.clientY - last.y;
    drag.current = { ...last, x: event.clientX, y: event.clientY };
    change((now) => ({ ...now, x: now.x + dx, y: now.y + dy }));
  };
  const up = () => { drag.current = null; };

  const placeOf = (map: number) => pack.areas.find((one) => one.id === pack.maps?.[map]?.[0]);
  // The doors, with doorways a few tiles wide counted once.
  const doors = here ? here.doors.filter(([x, y, to], index) => !here.doors.slice(0, index).some(([ox, oy, oto]) => oto === to && Math.hypot(ox - x, oy - y) <= SAME_DOOR)) : [];
  const at = (x: number, y: number) => view ? { left: view.x + (x + 0.5) * pack.detail * view.zoom, top: view.y + (y + 0.5) * pack.detail * view.zoom } : { left: 0, top: 0 };

  return (
    // A right click leaves the interior, back to the overworld.
    <div ref={frame} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(event) => { event.preventDefault(); onOut(); }}
      aria-label={area ? `Interior of ${area.name}` : "Interior"}
      className={`relative size-full cursor-grab touch-none select-none overflow-hidden bg-[#181c2c] active:cursor-grabbing ${glide ? "room-glide" : ""}`}>
      {here && view && (
        <img key={here.matrix} src={pictureUrl(pack, `sub_${here.matrix}.png`)} alt={`Map of ${roomLabel(pack, here)}${area ? `, ${area.name}` : ""}`} draggable={false} onLoad={() => setLoaded(true)}
          className="pointer-events-none absolute left-0 top-0 max-w-none [image-rendering:pixelated]"
          style={{ width: picture.width * view.zoom, height: picture.height * view.zoom, transform: `translate(${view.x}px, ${view.y}px)`, transformOrigin: "0 0", opacity: loaded ? 1 : 0.4 }} />
      )}
      {here && view && inside.at && <span aria-hidden key={`${inside.map}:${inside.at.join(",")}`} className="room-arrival z-10" style={at(inside.at[0], inside.at[1])} />}
      {here && view && doors.map(([x, y, to], index) => {
        const room = roomById(pack, to);
        const out = pack.maps?.[to]?.[1] === 1;
        const same = !!room && room.area === here.area;
        const place = placeOf(to);
        const name = out ? "Out" : same ? roomLabel(pack, room) : place?.name ?? "somewhere not shown";
        const key = `door-${index}`;
        // A place with two doors (a facility's front and side) is named at the first only, so two names never sit on one another.
        const first = !doors.slice(0, index).some(([, , earlier]) => placeOf(earlier)?.id === place?.id && pack.maps?.[earlier]?.[1] !== 1 && roomById(pack, earlier)?.area !== here.area);
        const shownName = out || (same ? view!.zoom >= NAME_ZOOM : first) || hovered === key;
        return (
          <div key={key} className="map-spot z-10" style={at(x, y)}>
            <button type="button" disabled={!out && !room} onClick={() => (out ? onOut() : onRoom(to, landingOf(doors[index])))}
              onPointerEnter={() => setHovered(key)} onPointerLeave={() => setHovered(null)}
              title={out ? "A way out, to the overworld" : `A door to ${name}`}
              aria-label={out ? "Way out" : `Door to ${name}`}
              className={`map-pin map-pin-inside map-door ${out ? "map-pin-none" : same ? "map-pin-caught" : "map-pin-open"} ${!out && !room ? "opacity-50" : ""}`} />
            {shownName && <span className="map-label">{name}</span>}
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
      {view && folks.map((one) => {
        const key = `person-${one.id}`;
        return (
          <div key={key} className="map-spot z-20" style={at(one.sub[1], one.sub[2])}>
            {/* As the game draws them: two tiles across, the way they face there. */}
            <span title={`${one.name}: ${one.note}`} aria-label={one.name} role="img" className="map-person"
              style={{ width: Math.max(24, 2 * pack.detail * view.zoom), height: Math.max(24, 2 * pack.detail * view.zoom) }}>
              <PersonSprite pack={pack} person={one} facing={one.facing} className="size-full" />
            </span>
            <span className="map-label map-label-person">{one.name}</span>
          </div>
        );
      })}
      {here && view && partner?.map === inside.map && (
        <PartnerMarker pack={pack} name={partner.name} avatar={partner.avatar} gender={partner.gender} place={roomLabel(pack, here)} view={{ zoom: view.zoom * pack.detail, x: view.x, y: view.y }} size={size}
          locate={(spot) => spot.map === inside.map ? [spot.x, Math.max(spot.z - riseAt(here, spot.x, spot.z), 0)] : null} />
      )}
      {here && inHere.length === 0 && (
        <p className="pointer-events-none absolute bottom-2 left-2 z-30 rounded-lg border-2 border-ink bg-raised/95 px-2 py-0.5 text-muted">No items lie in this room.</p>
      )}
      {/* The way between the floors: always in view, instead of a menu in the bar above. */}
      {here && <FloorRail pack={pack} rooms={rooms} map={inside.map} items={items} partnerMap={partner?.map} onPick={(map) => onRoom(map, null)} />}
      <div className="absolute bottom-2 right-2 z-30 flex flex-col gap-1.5">
        {partner?.map === inside.map && (
          <Button aria-label={`Find ${partner.name}`} title={`${partner.name} is in this room: centre the map on them`} className="size-10 p-0!" onClick={() => { const spot = partnerFeed.get(); if (spot && spot.map === inside.map) snap([spot.x, spot.z], true, true); }}>
            <PartnerFace pack={pack} name={partner.name} avatar={partner.avatar} gender={partner.gender} />
          </Button>
        )}
        <Button aria-label="Zoom in" className="size-10 p-0!" onClick={() => zoomAt(1.5, size.width / 2, size.height / 2)}><PixelGlyph path="M3 0h1v7H3zM0 3h7v1H0z" /></Button>
        <Button aria-label="Zoom out" className="size-10 p-0!" onClick={() => zoomAt(1 / 1.5, size.width / 2, size.height / 2)}><PixelGlyph path="M0 3h7v1H0z" /></Button>
        <Button aria-label="Show the whole room" className="h-10 px-1.5! py-0!" onClick={() => snap(undefined, true)}>All</Button>
      </div>
    </div>
  );
}

