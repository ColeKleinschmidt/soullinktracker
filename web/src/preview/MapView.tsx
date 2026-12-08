// The zoomable, draggable pixel map. The painted overworld is drawn on a canvas;
// labels and markers sit over it so they stay sharp at any zoom.
import {
  useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent,
} from "react";
import { Button } from "./parts";
import type { Building, Door, LoadedMap, MapArea, Person, ShopMarker } from "./mapPack";
import { hasEncounters, pictureUrl, spotsOf } from "./mapPack";
import { PetSprite } from "./pokemon";
import type { Pokemon } from "../types";
import { itemUrl } from "../lib/sprites";
import type { GroundItem } from "./mapItems";
import { noteLine } from "./ItemNote";
import { buildingArt } from "./AreaPlate";
import { NavIcon } from "./NavIcon";
import { PartnerMarker } from "./PartnerMarker";
import { PersonFigure } from "./PersonFigure";
import { ShopIcon } from "./ShopIcon";

export type AreaStatus = "caught" | "open" | "missed" | "fallen" | "none";

/** Screen pixels for each game tile. */
const MOST_ZOOM = 16;
/** A drag shorter than this still counts as a click. */
const CLICK_SLOP = 6;
/** The shops' badges show from this zoom up (the items' discs from 3). */
const SHOP_ZOOM = 3;
/** A place with an interior shows its pin from this zoom up even when it has no wild Pokémon (a gym, a Galactic building): it is something to open. */
const INTERIOR_ZOOM = 2.5;
/** The buildings of a town or a route show from this zoom up, or at any zoom while their place is chosen, searched for or pointed out. */
const BUILDING_ZOOM = 3;
/** The people worth looking for (a move tutor) show from this zoom up, or at any zoom while they are searched for or their place is chosen. */
const FIGURE_ZOOM = 3;
/** A shop's badge and a building's door this close (in tiles) are the same door. */
const SAME_DOOR = 3;
/** A place's other entrances show from this zoom up, or at any zoom while the place is chosen, searched for or pointed out. */
const DOOR_ZOOM = 2;
/** Fitting a place's entrances in view never goes closer than this many tiles across (a few doors in one corner stay in context). */
const FIT_LEAST = 40;

/** A symbol made of whole pixels, so it matches the rest of the game's lettering. */
function PixelGlyph({ path }: { path: string }) {
  return <svg viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden className="size-4"><path d={path} fill="currentColor" /></svg>;
}

interface View { zoom: number; x: number; y: number }

export function MapView({ map, selected, showSelected = true, found, matches, status, catches, items = [], focusItems = [], shops = [], buildings = [], pickedMap, onShop, onItem, people = [], figures = [], figureFocus, onFigure, onOpenFigure, onSelect, onOpen }: {
  map: LoadedMap;
  selected: number | null;
  /** False while filtering, so the chosen area doesn't compete with the results. */
  showSelected?: boolean;
  /** Areas to point out, such as where a pair was caught. */
  found: Set<number>;
  /** When searching, the only areas of interest. */
  matches: Set<number> | null;
  status: (id: number) => AreaStatus;
  /** Your Pokémon from each area, drawn on the map when zoomed in. */
  catches: Map<number, Pokemon[]>;
  /** Items to draw where they lie, once the map is close enough. */
  items?: GroundItem[];
  /** The items lying in the area that is chosen: drawn at any zoom, so choosing a place shows what is in it. */
  focusItems?: GroundItem[];
  /** The shops, drawn on their doors once the map is close, or at any zoom for the chosen area; clicking one opens its stock. */
  shops?: ShopMarker[];
  onShop?: (id: number) => void;
  /** Clicking an item on the map opens its page as a window over the map. */
  onItem?: (id: number) => void;
  /** The people worth looking for (a move tutor), each a little figure on the door of their building once the map is close. */
  figures?: Person[];
  /** The ones of them to show at any zoom: the ones the search found. */
  figureFocus?: Set<number>;
  /** A figure was clicked (its building is chosen) or double-clicked (its room is opened, at their tile). */
  onFigure?: (person: Person) => void;
  onOpenFigure?: (person: Person) => void;
  /** Players in the game right now, drawn where they are (a partner's marker). */
  people?: { name: string; avatar: string | null; at: [number, number]; place: string }[];
  /** The buildings of towns and routes, each door a small marker. */
  buildings?: Building[];
  /** The room the door that was chosen opens into: that door's marker is outlined. */
  pickedMap?: number;
  /** A marker was clicked: the place is chosen, and the door too if it was a door (an entrance dot, a building). */
  onSelect: (id: number, door?: Door) => void;
  /** A marker was double-clicked: its interior is opened, by that door if it was a door. */
  onOpen?: (id: number, door?: Door) => void;
}) {
  const { pack } = map;
  // The whole overworld, small, is there at once; each square's detailed picture
  // is fetched the first time it's close enough to matter.
  const overview = useRef<HTMLImageElement | null>(null);
  const details = useRef(new Map<string, HTMLImageElement | "loading">());
  const [drawn, setDrawn] = useState(0);
  useEffect(() => {
    const image = new Image();
    image.onload = () => { overview.current = image; setDrawn((count) => count + 1); };
    image.src = pictureUrl(pack, "overview.png");
    const loadedDetails = details.current;
    return () => { image.onload = null; loadedDetails.clear(); };
  }, [pack]);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  /** The entrance dot under the pointer ("<area>:<n>"), whose name is then written beside it. */
  const [hoverDoor, setHoverDoor] = useState<string | null>(null);

  // The parts of a place (Spear Pillar in Mt. Coronet, the Battle Frontier's facilities...) have no marker of their own: their top place's marker
  // answers for them, so it shows when one of them is chosen, searched for or pointed out.
  const parts = useMemo(() => {
    const byId = new Map(pack.areas.map((area) => [area.id, area]));
    const found = new Map<number, number[]>();
    for (const area of pack.areas) {
      let top = area, hops = 0;
      while (top.parent !== undefined && byId.has(top.parent) && hops++ < 10) top = byId.get(top.parent)!;
      if (top !== area) found.set(top.id, [...(found.get(top.id) ?? []), area.id]);
    }
    return found;
  }, [pack]);

  const squareArea = useMemo(() => {
    const index = new Map<string, number>();
    for (const area of pack.areas) {
      for (const [x, y] of area.squares) index.set(`${x},${y}`, area.id);
    }
    return index;
  }, [pack]);

  const leastZoom = size.width ? Math.min(size.width / pack.width, size.height / pack.height) : 0.5;

  /** Keeps the map from being zoomed or dragged out of sight. */
  const settle = useCallback((next: View): View => {
    const zoom = Math.max(leastZoom, Math.min(MOST_ZOOM, next.zoom));
    const hold = (position: number, mapSize: number, frameSize: number) =>
      mapSize <= frameSize ? (frameSize - mapSize) / 2 : Math.min(0, Math.max(frameSize - mapSize, position));
    return { zoom, x: hold(next.x, pack.width * zoom, size.width), y: hold(next.y, pack.height * zoom, size.height) };
  }, [leastZoom, pack, size]);

  const zoomAt = useCallback((factor: number, px: number, py: number) => setView((now) => {
    if (!now) return now;
    const zoom = Math.max(leastZoom, Math.min(MOST_ZOOM, now.zoom * factor));
    // The point under the cursor stays where it is.
    return settle({ zoom, x: px - ((px - now.x) / now.zoom) * zoom, y: py - ((py - now.y) / now.zoom) * zoom });
  }), [leastZoom, settle]);

  const centreOn = useCallback((area: MapArea, zoom: number) => {
    if (!area.at) return;
    setView(settle({ zoom, x: size.width / 2 - (area.at[0] + 0.5) * zoom, y: size.height / 2 - (area.at[1] + 0.5) * zoom }));
  }, [settle, size]);

  /** Brings a place's main marker and every other entrance into view together, with room round them. A single spot is shown at `alone`. */
  const fitSpots = useCallback((spots: [number, number][], alone: number) => {
    const xs = spots.map(([x]) => x), ys = spots.map(([, y]) => y);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    const zoom = spots.length > 1
      ? Math.min(size.width / (Math.max(right - left, FIT_LEAST) * 1.35), size.height / (Math.max(bottom - top, FIT_LEAST) * 1.35)) : alone;
    const next = Math.max(leastZoom, Math.min(MOST_ZOOM, zoom));
    setView(settle({ zoom: next, x: size.width / 2 - ((left + right) / 2 + 0.5) * next, y: size.height / 2 - ((top + bottom) / 2 + 0.5) * next }));
  }, [leastZoom, settle, size]);

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    watcher.observe(frame.current!);
    return () => watcher.disconnect();
  }, []);

  // Open on the chosen area, close enough to read.
  const placed = useRef(false);
  useEffect(() => {
    if (!size.width) return;
    if (!placed.current) {
      placed.current = true;
      const area = pack.areas.find((one) => one.id === selected);
      if (area?.entrances?.length && !area.squares.length) fitSpots(spotsOf(area), 8);
      else if (area) {
        // Fit the whole area in view with room around it; places with no ground are shown close.
        const xs = area.squares.map(([x]) => x), ys = area.squares.map(([, y]) => y);
        const fit = area.squares.length
          ? Math.min(size.width / ((Math.max(...xs) - Math.min(...xs) + 1) * pack.square * 1.4),
            size.height / ((Math.max(...ys) - Math.min(...ys) + 1) * pack.square * 1.4)) : 8;
        centreOn(area, Math.max(leastZoom, Math.min(MOST_ZOOM, Math.max(5, fit))));
      }
      else setView(settle({ zoom: leastZoom, x: 0, y: 0 }));
    } else setView((now) => now && settle(now));
  }, [size, pack, selected, centreOn, fitSpots, leastZoom, settle]);

  // A choice made on the map itself (a click on a marker or a square) is remembered, so the view stays where the person put it.
  const pickedHere = useRef<number | null>(null);
  const choose = (id: number, door?: Door) => { pickedHere.current = id; onSelect(id, door); };
  /** A double click opens the interior and is not also the map's double click to zoom. */
  const opens = (id: number, door?: Door) => (event: { stopPropagation: () => void }) => { event.stopPropagation(); onOpen?.(id, door); };

  // A new choice made elsewhere, such as by searching, is brought into view: a place with several entrances with all of them.
  const last = useRef(selected);
  useEffect(() => {
    // Hidden (the page is showing a room), the frame has no size to bring anything into: it is done when it comes back.
    if (!size.width || selected === last.current) return;
    last.current = selected;
    const here = pickedHere.current === selected;
    pickedHere.current = null;
    const area = pack.areas.find((one) => one.id === selected);
    if (!area?.at || !view) return;
    const outside = (spot: [number, number]) => {
      const x = view.x + spot[0] * view.zoom;
      const y = view.y + spot[1] * view.zoom;
      return x < 40 || y < 40 || x > size.width - 40 || y > size.height - 40;
    };
    if (area.entrances?.length && !here) {
      if (spotsOf(area).some(outside)) fitSpots(spotsOf(area), view.zoom);
      return;
    }
    if (outside(area.at)) centreOn(area, view.zoom);
  }, [selected, pack, view, size, centreOn, fitSpots]);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context || !view) return;
    const sharp = window.devicePixelRatio || 1;
    canvas.current!.width = size.width * sharp;
    canvas.current!.height = size.height * sharp;
    context.setTransform(sharp, 0, 0, sharp, 0, 0);
    context.imageSmoothingEnabled = view.zoom * sharp < pack.detail / 2;
    context.fillStyle = "#3f7ec4";
    context.fillRect(0, 0, size.width, size.height);
    if (overview.current) context.drawImage(overview.current, view.x, view.y, pack.width * view.zoom, pack.height * view.zoom);
    if (view.zoom * sharp > pack.overview) {
      const side = pack.square * view.zoom;
      for (const [sx, sy] of pack.have) {
        const x = view.x + sx * side;
        const y = view.y + sy * side;
        if (x > size.width || y > size.height || x + side < 0 || y + side < 0) continue;
        const name = `${sx}_${sy}.png`;
        const one = details.current.get(name);
        if (one === undefined) {
          details.current.set(name, "loading");
          const image = new Image();
          image.onload = () => { details.current.set(name, image); setDrawn((count) => count + 1); };
          image.src = pictureUrl(pack, name);
        } else if (one !== "loading") {
          context.drawImage(one, x, y, side + 0.5, side + 0.5);
        }
      }
    }

    const outline = (id: number | null, fill: string, stroke: string, thick: number) => {
      const area = pack.areas.find((one) => one.id === id);
      if (!area) return;
      const side = pack.square * view.zoom;
      const has = new Set(area.squares.map(([x, y]) => `${x},${y}`));
      for (const [sx, sy] of area.squares) {
        const x = view.x + sx * side;
        const y = view.y + sy * side;
        context.fillStyle = fill;
        context.fillRect(x, y, side + 0.5, side + 0.5);
        context.fillStyle = stroke;
        // Only the outside edges, so a long route reads as one shape.
        if (!has.has(`${sx},${sy - 1}`)) context.fillRect(x, y, side, thick);
        if (!has.has(`${sx},${sy + 1}`)) context.fillRect(x, y + side - thick, side, thick);
        if (!has.has(`${sx - 1},${sy}`)) context.fillRect(x, y, thick, side);
        if (!has.has(`${sx + 1},${sy}`)) context.fillRect(x + side - thick, y, thick, side);
      }
    };
    if (matches) {
      context.fillStyle = "#0b122699";
      context.fillRect(0, 0, size.width, size.height);
      for (const id of matches) outline(id, "#ffd23f55", "#ffd23f", 3);
    }
    for (const id of found) outline(id, "#ffffff22", "#ffffff", 3);
    if (hovered !== selected || !showSelected) outline(hovered, "#ffffff26", "#ffffffcc", 2);
    if (showSelected) outline(selected, "#ff9f1c1f", "#ff9f1c", 4);
  }, [view, size, drawn, pack, selected, showSelected, hovered, found, matches]);

  /** The area under a point of the frame, if any. */
  const areaAt = (px: number, py: number) => {
    if (!view) return null;
    const side = pack.square * view.zoom;
    return squareArea.get(`${Math.floor((px - view.x) / side)},${Math.floor((py - view.y) / side)}`) ?? null;
  };
  const local = (event: { clientX: number; clientY: number }) => {
    const box = frame.current!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top] as const;
  };

  // The wheel zooms the map instead of scrolling the page.
  useEffect(() => {
    const element = frame.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAt(Math.exp(-event.deltaY * 0.0016), ...local(event));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const pointers = useRef(new Map<number, [number, number]>());
  const travelled = useRef(0);
  const down = (event: PointerEvent) => {
    if ((event.target as Element).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!pointers.current.size) travelled.current = 0;
    pointers.current.set(event.pointerId, [...local(event)]);
  };
  const move = (event: PointerEvent) => {
    const [px, py] = local(event);
    const before = pointers.current.get(event.pointerId);
    if (!before) {
      setHovered(areaAt(px, py));
      return;
    }
    const others = [...pointers.current].filter(([id]) => id !== event.pointerId);
    pointers.current.set(event.pointerId, [px, py]);
    travelled.current += Math.abs(px - before[0]) + Math.abs(py - before[1]);
    if (others.length) {
      // Two fingers: pinch to zoom around the point between them.
      const [ox, oy] = others[0][1];
      const was = Math.hypot(before[0] - ox, before[1] - oy);
      if (was > 0) zoomAt(Math.hypot(px - ox, py - oy) / was, (px + ox) / 2, (py + oy) / 2);
    } else {
      setView((now) => now && settle({ zoom: now.zoom, x: now.x + px - before[0], y: now.y + py - before[1] }));
    }
  };
  const up = (event: PointerEvent) => {
    if (!pointers.current.delete(event.pointerId)) return;
    if (!pointers.current.size && travelled.current < CLICK_SLOP && event.type === "pointerup") {
      const id = areaAt(...local(event));
      if (id !== null) choose(id);
    }
  };
  const keys = (event: KeyboardEvent) => {
    const step: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] };
    if (step[event.key]) {
      event.preventDefault();
      setView((now) => now && settle({ zoom: now.zoom, x: now.x + step[event.key][0], y: now.y + step[event.key][1] }));
    } else if (event.key === "+" || event.key === "=") zoomAt(1.4, size.width / 2, size.height / 2);
    else if (event.key === "-") zoomAt(1 / 1.4, size.width / 2, size.height / 2);
  };

  const zoom = view?.zoom ?? 1;
  /** What gets a marker or a name at this zoom, so the map never gets crowded. */
  const shows = (area: MapArea) => {
    // A part that is only a room of a building that has its marker has none of its own.
    if (area.pin === false) return { label: false, marker: false };
    const state = status(area.id);
    const partOf = (id: number) => (showSelected && id === selected) || found.has(id) || !!matches?.has(id);
    const chosen = partOf(area.id) || area.id === hovered || !!parts.get(area.id)?.some(partOf);
    const town = /City|Town|League/.test(area.name);
    const route = /^(Sea )?Route \d+$/.test(area.name);
    const interesting = state !== "none" && (state !== "open" || hasEncounters(area));
    // Big places entered by door are landmarks, named even from far away.
    const landmark = area.inside && /^(Mt\. Coronet|Great Marsh|Victory Road|Lake \w+|Spear Pillar|Wayward Cave)$/.test(area.name);
    return {
      label: chosen || landmark || (town && zoom >= 0.9) || (route && zoom >= 1.7) || (!area.inside && zoom >= 3.2) || (area.inside && zoom >= 5),
      marker: chosen || landmark || (!!area.enter && zoom >= INTERIOR_ZOOM) || (interesting && (!area.inside || zoom >= 1.8 || state !== "open")),
    };
  };

  return (
    <div ref={frame} tabIndex={0} role="application" aria-label="Map. Drag to move, scroll or use plus and minus to zoom."
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onPointerLeave={() => setHovered(null)} onKeyDown={keys}
      onDoubleClick={(event) => zoomAt(1.8, ...local(event))}
      className="map-frame relative size-full touch-none select-none overflow-hidden">
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      {view && pack.areas.filter((area) => area.at).map((area) => {
        const { label, marker } = shows(area);
        if (!label && !marker) return null;
        const x = view.x + (area.at![0] + 0.5) * view.zoom;
        const y = view.y + (area.at![1] + 0.5) * view.zoom;
        if (x < -80 || y < -40 || x > size.width + 80 || y > size.height + 40) return null;
        const state = status(area.id);
        const mine = catches.get(area.id) ?? [];
        const chosen = showSelected && area.id === selected;
        return (
          <div key={area.id} className={`map-spot ${chosen || area.id === hovered ? "z-20" : mine.length ? "z-10" : ""}`}
            style={{ left: x, top: y }}>
            {marker && (
              <button type="button" aria-label={area.name} onClick={() => choose(area.id)} onDoubleClick={area.enter ? opens(area.id) : undefined}
                title={area.enter ? `${area.name}: double-click to open its interior` : undefined}
                onPointerEnter={() => setHovered(area.id)}
                className={`map-pin map-pin-${state} ${area.inside ? "map-pin-inside" : ""} ${area.enter ? "map-pin-enter" : ""} ${found.has(area.id) ? "area-found" : ""} ${chosen ? "map-pin-chosen" : ""}`}>
                {mine.length > 0 && zoom >= 1.6
                  ? <PetSprite mon={mine[0]} className="size-full" bare />
                  : state === "missed" ? "×" : null}
              </button>
            )}
            {/* More than one from here (a wild one and a gift, say): the others sit beside the first in small discs. */}
            {marker && zoom >= 1.6 && mine.slice(1, 3).map((extra, i) => (
              <span key={extra.key} aria-hidden className="map-extra" style={{ left: `${1.25 + i * 1.15}rem` }}>
                <PetSprite mon={extra} className="size-full" bare />
              </span>
            ))}
            {label && <span className={`map-label ${chosen ? "map-label-chosen" : ""}`}>{area.name}</span>}
          </div>
        );
      })}
      {/* A place with several doors: its other entrances, small dots in the place's own colour that select it. They show while the place is
          chosen, searched for or pointed out, and from DOOR_ZOOM up wherever its marker is shown. */}
      {view && pack.areas.filter((area) => area.entrances?.length).map((area) => {
        const focused = (showSelected && area.id === selected) || found.has(area.id) || !!matches?.has(area.id);
        if (!focused && !(zoom >= DOOR_ZOOM && shows(area).marker)) return null;
        const state = status(area.id);
        const chosen = showSelected && area.id === selected;
        return area.entrances!.map((door, n) => {
          const x = view.x + (door[0] + 0.5) * view.zoom;
          const y = view.y + (door[1] + 0.5) * view.zoom;
          if (x < -40 || y < -40 || x > size.width + 40 || y > size.height + 40) return null;
          const key = `${area.id}:${n}`;
          // A door that opens into a room can be double-clicked to open it, to where that door puts you.
          const goes = !!onOpen && !!pack.submaps?.some((room) => room.id === door[2]);
          return (
            <div key={key} className={`map-spot ${focused ? "z-20" : "z-10"}`} style={{ left: x, top: y }}>
              <button type="button" onClick={() => choose(area.id, door)} onDoubleClick={goes ? opens(area.id, door) : undefined} onPointerEnter={() => setHoverDoor(key)} onPointerLeave={() => setHoverDoor(null)}
                title={`${area.name}: entrance ${n + 1} of ${area.entrances!.length}${goes ? ", double-click to open its interior" : ""}`} aria-label={`${area.name}, entrance ${n + 1} of ${area.entrances!.length}`}
                className={`map-pin map-pin-${state} map-pin-inside map-door ${found.has(area.id) ? "area-found" : ""} ${chosen ? "map-pin-chosen" : ""}`} />
              {hoverDoor === key && <span className={`map-label ${chosen ? "map-label-chosen" : ""}`}>{area.name} entrance</span>}
            </div>
          );
        });
      })}
      {/* The chosen area's items show at any zoom; every other item waits until the map is close. */}
      {view && [...focusItems.filter((one) => one.at), ...(zoom >= 3 ? items.filter((one) => !focusItems.includes(one)) : [])].map((one, index) => {
        const x = view.x + (one.at![0] + 0.5) * view.zoom;
        const y = view.y + (one.at![1] + 0.5) * view.zoom;
        if (x < -20 || y < -20 || x > size.width + 20 || y > size.height + 20) return null;
        const text = `${one.name}${one.count > 1 ? ` x${one.count}` : ""}${one.note ? `: ${noteLine(one.note)}` : ""}`;
        return (
          // A button, so a click on the disc shows what it is (its page, over the map); the map's own dragging leaves buttons alone.
          <button key={index} type="button" disabled={!one.id || !onItem} onClick={() => onItem?.(one.id)} title={one.id && onItem ? `${text} (click for its page)` : text} aria-label={one.name}
            className="absolute z-[5] -translate-x-1/2 -translate-y-1/2 rounded-full enabled:hover:scale-110 disabled:cursor-default" style={{ left: x, top: y }}>
            <img src={itemUrl(one.picture)} alt=""
              className={`sprite ${zoom >= 3 ? "size-7" : "size-5"} rounded-full border-2 bg-[#ff9d2e]/45 p-px ${one.source === "hidden" ? "border-dashed border-white/90" : "border-white/55"}`} />
          </button>
        );
      })}
      {/* The buildings of a town or a route: a marker on each door that opens its interior (a shop's badge, below, stands for its building). */}
      {view && buildings.map((building) => {
        const focused = (showSelected && building.area === selected) || found.has(building.area) || !!matches?.has(building.area);
        if (!focused && zoom < BUILDING_ZOOM) return null;
        return building.doors.map((door, n) => {
          const x = view.x + (door[0] + 0.5) * view.zoom;
          const y = view.y + (door[1] + 0.5) * view.zoom;
          if (x < -20 || y < -20 || x > size.width + 20 || y > size.height + 20) return null;
          if (shops.some((shop) => Math.hypot(shop.at[0] - door[0], shop.at[1] - door[1]) < SAME_DOOR)) return null;
          const key = `building-${building.id}:${n}`;
          return (
            <div key={key} className={`map-spot ${focused ? "z-[7]" : "z-[5]"}`} style={{ left: x, top: y }}>
              <button type="button" onClick={() => choose(building.area, door)} onDoubleClick={opens(building.area, door)}
                onPointerEnter={() => setHoverDoor(key)} onPointerLeave={() => setHoverDoor(null)}
                title={`${building.name}: double-click to open its interior`} aria-label={`${building.name}, interior`}
                className={`map-building ${showSelected && pickedMap === door[2] && building.area === selected ? "map-building-chosen" : ""}`}>
                <NavIcon name={buildingArt(building.name)} className="size-3.5" />
              </button>
              {hoverDoor === key && <span className="map-label">{building.name}</span>}
            </div>
          );
        });
      })}
      {view && onShop && shops.map((shop) => {
        // Only once the map is close: from far away the markers would crowd it (the area's list opens the shop too).
        if (zoom < SHOP_ZOOM) return null;
        const x = view.x + (shop.at[0] + 0.5) * view.zoom;
        const y = view.y + (shop.at[1] + 0.5) * view.zoom;
        if (x < -20 || y < -20 || x > size.width + 20 || y > size.height + 20) return null;
        return (
          <button key={shop.id} type="button" onClick={() => onShop(shop.id)} title="Shop: click for what it sells, double-click for its interior" aria-label="Shop, see what it sells"
            onDoubleClick={(event) => {
              const door = buildings.flatMap((building) => building.doors.map((one) => [building, one] as const)).find(([, one]) => Math.hypot(one[0] - shop.at[0], one[1] - shop.at[1]) < SAME_DOOR);
              if (door) opens(door[0].area, door[1])(event);
            }}
            className="absolute z-[6] -translate-x-1/2 -translate-y-1/2 rounded-full hover:scale-110"
            style={{ left: x, top: y }}>
            <ShopIcon className={zoom >= 5 ? "size-[15px]" : "size-2.5"} />
          </button>
        );
      })}
      {/* The people worth looking for: a figure standing over the door of their building, named while the pointer is on them. */}
      {view && onFigure && figures.map((one) => {
        const focused = !!figureFocus?.has(one.id) || (showSelected && one.area === selected);
        if (!one.at || (!focused && zoom < FIGURE_ZOOM)) return null;
        const x = view.x + (one.at[0] + 0.5) * view.zoom;
        const y = view.y + (one.at[1] + 0.5) * view.zoom;
        if (x < -20 || y < -40 || x > size.width + 20 || y > size.height + 40) return null;
        const key = `person-${one.id}`;
        return (
          <div key={key} className={`map-spot ${focused ? "z-[8]" : "z-[6]"}`} style={{ left: x, top: y }}>
            <button type="button" onClick={() => { pickedHere.current = one.area; onFigure(one); }} onDoubleClick={(event) => { event.stopPropagation(); onOpenFigure?.(one); }}
              onPointerEnter={() => setHoverDoor(key)} onPointerLeave={() => setHoverDoor(null)}
              title={`${one.name}: ${one.note} Double-click to see where they stand.`} aria-label={`${one.name}, ${pack.areas.find((area) => area.id === one.area)?.name ?? ""}`}
              className={`map-person map-person-door ${focused ? "map-person-focused" : ""}`}>
              <PersonFigure kind={one.kind} className="size-full" />
            </button>
            {hoverDoor === key && <span className="map-label map-label-person">{one.name}</span>}
          </div>
        );
      })}
      {view && people.map((one) => (
        <PartnerMarker key={one.name} name={one.name} avatar={one.avatar} place={one.place} target={one.at} view={view} size={size} />
      ))}
      <div className="absolute bottom-2 right-2 z-30 flex flex-col gap-1.5">
        <Button aria-label="Zoom in" className="size-10 p-0!" onClick={() => zoomAt(1.5, size.width / 2, size.height / 2)}><PixelGlyph path="M3 0h1v7H3zM0 3h7v1H0z" /></Button>
        <Button aria-label="Zoom out" className="size-10 p-0!" onClick={() => zoomAt(1 / 1.5, size.width / 2, size.height / 2)}><PixelGlyph path="M0 3h7v1H0z" /></Button>
        <Button aria-label="Show the whole map" className="h-10 px-1.5! py-0!" onClick={() => setView(settle({ zoom: leastZoom, x: 0, y: 0 }))}>All</Button>
      </div>
    </div>
  );
}
