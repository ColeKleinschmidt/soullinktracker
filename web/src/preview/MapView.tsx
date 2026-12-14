// The zoomable, draggable pixel map. The painted overworld is drawn on a canvas;
// labels and markers sit over it so they stay sharp at any zoom.
import {
  useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent,
} from "react";
import { Button } from "./parts";
import type { Building, Door, LoadedMap, MapArea, Person, ShopMarker } from "./mapPack";
import { loadOverview, partnerFeed, pictureUrl, readyOverview, spotsOf, whereIs } from "./mapPack";
import type { Pokemon } from "../types";
import type { GroundItem } from "./mapItems";
import { AreaPins, MapMarkers, type AreaStatus } from "./MapMarkers";
import { PartnerFace, PartnerMarker } from "./PartnerMarker";
import { useFrameChange } from "./useFrameChange";

export type { AreaStatus };

/** Screen pixels for each game tile. */
const MOST_ZOOM = 16;
/** A drag shorter than this still counts as a click. */
const CLICK_SLOP = 6;
/** Fitting a place's entrances in view never goes closer than this many tiles across (a few doors in one corner stay in context). */
const FIT_LEAST = 40;
/** Finding the partner brings them at least this close (screen pixels for each tile of the map). */
const FIND_ZOOM = 5;

/** A symbol made of whole pixels, so it matches the rest of the game's lettering. */
function PixelGlyph({ path }: { path: string }) {
  return <svg viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden className="size-4"><path d={path} fill="currentColor" /></svg>;
}

interface View { zoom: number; x: number; y: number }

/** One number for a square of the overworld (columns and lines are far fewer than 1000). */
const squareKey = (column: number, line: number) => line * 1000 + column;

export function MapView({ map, selected, showSelected = true, found, matches, status, catches, items = [], focusItems = [], shops = [], buildings = [], pickedMap, onShop, onItem, people = [], findPartner, figures = [], figureFocus, onFigure, onOpenFigure, onSelect, onOpen }: {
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
  people?: { name: string; avatar: string | null; gender?: number | null; place: string }[];
  /** Counts up each time the person asks to be shown where the partner is (from the panel beside the map): the map centres on them. */
  findPartner?: number;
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
  const overview = useRef<ImageBitmap | null>(null);
  const details = useRef(new Map<string, HTMLImageElement | "loading">());
  const [drawn, setDrawn] = useState(0);
  useEffect(() => {
    // Already decoded when the pointer was over the Map tab: the first frame has it. Otherwise it is decoded off to the side and drawn when it is there.
    let current = true;
    const ready = readyOverview(pack);
    if (ready) {
      overview.current = ready;
      setDrawn((count) => count + 1);
    } else {
      void loadOverview(pack).then((bitmap) => { if (current && bitmap) { overview.current = bitmap; setDrawn((count) => count + 1); } });
    }
    const loadedDetails = details.current;
    return () => { current = false; loadedDetails.clear(); };
  }, [pack]);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);

  /** The area each square of the overworld belongs to (by its column and line, as one number), and the squares of each area as a set of the same numbers: the
      outline of a chosen area is drawn on every frame, so its squares are not looked up by building strings. */
  const { squareArea, squaresOf } = useMemo(() => {
    const owner = new Map<number, number>(), sets = new Map<number, { list: [number, number][]; has: Set<number> }>();
    for (const area of pack.areas) {
      const has = new Set<number>();
      for (const [x, y] of area.squares) { owner.set(squareKey(x, y), area.id); has.add(squareKey(x, y)); }
      sets.set(area.id, { list: area.squares, has });
    }
    return { squareArea: owner, squaresOf: sets };
  }, [pack]);

  const leastZoom = size.width ? Math.min(size.width / pack.width, size.height / pack.height) : 0.5;

  /** Keeps the map from being zoomed or dragged out of sight. */
  const settle = useCallback((next: View): View => {
    const zoom = Math.max(leastZoom, Math.min(MOST_ZOOM, next.zoom));
    const hold = (position: number, mapSize: number, frameSize: number) =>
      mapSize <= frameSize ? (frameSize - mapSize) / 2 : Math.min(0, Math.max(frameSize - mapSize, position));
    return { zoom, x: hold(next.x, pack.width * zoom, size.width), y: hold(next.y, pack.height * zoom, size.height) };
  }, [leastZoom, pack, size]);

  // Moves of the mouse and turns of the wheel come faster than frames: they are made together, once for each frame.
  const change = useFrameChange(setView);

  const zoomAt = useCallback((factor: number, px: number, py: number) => change((now) => {
    const zoom = Math.max(leastZoom, Math.min(MOST_ZOOM, now.zoom * factor));
    // The point under the cursor stays where it is.
    return settle({ zoom, x: px - ((px - now.x) / now.zoom) * zoom, y: py - ((py - now.y) / now.zoom) * zoom });
  }), [change, leastZoom, settle]);

  const centreOn = useCallback((area: MapArea, zoom: number) => {
    if (!area.at) return;
    setView(settle({ zoom, x: size.width / 2 - (area.at[0] + 0.5) * zoom, y: size.height / 2 - (area.at[1] + 0.5) * zoom }));
  }, [settle, size]);

  /** Centres the view on the first of the players in the game (the partner), where they are now, at least this close. */
  const findThem = useCallback(() => {
    const spot = whereIs(pack, partnerFeed.get())?.at;
    if (!spot || !size.width) return;
    const zoom = Math.max(view?.zoom ?? 0, FIND_ZOOM);
    setView(settle({ zoom, x: size.width / 2 - (spot[0] + 0.5) * zoom, y: size.height / 2 - (spot[1] + 0.5) * zoom }));
  }, [pack, view?.zoom, settle, size]);
  // Asked from outside (the panel's button): done at once, or as soon as the map has a size (it is hidden while a room is shown).
  const asked = useRef(0);
  useEffect(() => {
    if (findPartner) asked.current = findPartner;
    if (!asked.current || !size.width || !people[0]) return;
    asked.current = 0;
    findThem();
  }, [findPartner, size.width]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const choose = useCallback((id: number, door?: Door) => { pickedHere.current = id; onSelect(id, door); }, [onSelect]);
  const chooseFigure = useCallback((person: Person) => { pickedHere.current = person.area; onFigure?.(person); }, [onFigure]);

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
    // Setting the canvas's size throws away its memory and makes it again: only when the size really changed, not on each frame of a drag.
    if (canvas.current!.width !== Math.round(size.width * sharp) || canvas.current!.height !== Math.round(size.height * sharp)) {
      canvas.current!.width = Math.round(size.width * sharp);
      canvas.current!.height = Math.round(size.height * sharp);
    }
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
      const area = id === null ? undefined : squaresOf.get(id);
      if (!area) return;
      const side = pack.square * view.zoom;
      const { list, has } = area;
      for (const [sx, sy] of list) {
        const x = view.x + sx * side;
        const y = view.y + sy * side;
        // A square off the screen is not drawn.
        if (x > size.width || y > size.height || x + side < 0 || y + side < 0) continue;
        context.fillStyle = fill;
        context.fillRect(x, y, side + 0.5, side + 0.5);
        context.fillStyle = stroke;
        // Only the outside edges, so a long route reads as one shape.
        if (!has.has(squareKey(sx, sy - 1))) context.fillRect(x, y, side, thick);
        if (!has.has(squareKey(sx, sy + 1))) context.fillRect(x, y + side - thick, side, thick);
        if (!has.has(squareKey(sx - 1, sy))) context.fillRect(x, y, thick, side);
        if (!has.has(squareKey(sx + 1, sy))) context.fillRect(x + side - thick, y, thick, side);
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
  }, [view, size, drawn, pack, squaresOf, selected, showSelected, hovered, found, matches]);

  /** The area under a point of the frame, if any. */
  const areaAt = (px: number, py: number) => {
    if (!view) return null;
    const side = pack.square * view.zoom;
    return squareArea.get(squareKey(Math.floor((px - view.x) / side), Math.floor((py - view.y) / side))) ?? null;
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
      change((now) => settle({ zoom: now.zoom, x: now.x + px - before[0], y: now.y + py - before[1] }));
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
      change((now) => settle({ zoom: now.zoom, x: now.x + step[event.key][0], y: now.y + step[event.key][1] }));
    } else if (event.key === "+" || event.key === "=") zoomAt(1.4, size.width / 2, size.height / 2);
    else if (event.key === "-") zoomAt(1 / 1.4, size.width / 2, size.height / 2);
  };

  const zoom = view?.zoom ?? 1;
  // The markers near the screen are built, the screen and half a screen round it, in whole half-screen steps: a drag builds them again once for each half screen
  // it travels (see MapMarkers.tsx), and in between only moves their layer. The size of the step follows the zoom in steps of a half (1.5 times), so that
  // zooming does not change the box for each turn of the wheel.
  const steady = 1.5 ** Math.floor(Math.log(zoom) / Math.log(1.5));
  const span = Math.max(size.width, size.height) / steady, step = span / 2;
  const box = view ? {
    left: Math.floor((-view.x / zoom - span / 2) / step) * step, top: Math.floor((-view.y / zoom - span / 2) / step) * step,
    right: Math.ceil(((size.width - view.x) / zoom + span / 2) / step) * step, bottom: Math.ceil(((size.height - view.y) / zoom + span / 2) / step) * step,
  } : null;

  return (
    <div ref={frame} tabIndex={0} role="application" aria-label="Map. Drag to move, scroll or use plus and minus to zoom."
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onPointerLeave={() => setHovered(null)} onKeyDown={keys}
      onDoubleClick={(event) => zoomAt(1.8, ...local(event))}
      className="map-frame relative size-full touch-none select-none overflow-hidden">
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      {/* The markers sit in a layer the page moves as a whole, so dragging the map does not build them again. */}
      {view && box && (
        <div className="absolute left-0 top-0 size-0 will-change-transform" style={{ transform: `translate(${view.x}px, ${view.y}px)` }}>
          <MapMarkers pack={pack} zoom={zoom} {...box} selected={selected} showSelected={showSelected} found={found} matches={matches} status={status}
            items={items} focusItems={focusItems} shops={shops} buildings={buildings} pickedMap={pickedMap} figures={figures} figureFocus={figureFocus}
            onChoose={choose} onOpen={onOpen} onShop={onShop} onItem={onItem} onFigure={onFigure ? chooseFigure : undefined} onOpenFigure={onOpenFigure} />
          <AreaPins pack={pack} zoom={zoom} {...box} selected={selected} showSelected={showSelected} found={found} matches={matches} status={status} catches={catches}
            hovered={hovered} onHover={setHovered} onChoose={choose} onOpen={onOpen} shops={shops} onShop={onShop} />
        </div>
      )}
      {view && people.map((one) => (
        <PartnerMarker key={one.name} pack={pack} name={one.name} avatar={one.avatar} gender={one.gender} place={one.place} locate={(spot) => whereIs(pack, spot)?.at ?? null} view={view} size={size} />
      ))}
      <div className="absolute bottom-2 right-2 z-30 flex flex-col gap-1.5">
        {people[0] && (
          <Button aria-label={`Find ${people[0].name}`} title={`${people[0].name} is at ${people[0].place}: centre the map on them`} className="size-10 p-0!" onClick={findThem}>
            <PartnerFace pack={pack} name={people[0].name} avatar={people[0].avatar} gender={people[0].gender} />
          </Button>
        )}
        <Button aria-label="Zoom in" className="size-10 p-0!" onClick={() => zoomAt(1.5, size.width / 2, size.height / 2)}><PixelGlyph path="M3 0h1v7H3zM0 3h7v1H0z" /></Button>
        <Button aria-label="Zoom out" className="size-10 p-0!" onClick={() => zoomAt(1 / 1.5, size.width / 2, size.height / 2)}><PixelGlyph path="M0 3h7v1H0z" /></Button>
        <Button aria-label="Show the whole map" className="h-10 px-1.5! py-0!" onClick={() => setView(settle({ zoom: leastZoom, x: 0, y: 0 }))}>All</Button>
      </div>
    </div>
  );
}
