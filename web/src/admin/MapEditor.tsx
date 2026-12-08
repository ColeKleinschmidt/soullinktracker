// The map editor, for the site's administrator. It paints on a game's map with the game's own
// tiles, moves whole sections of the map, and moves the area markers. Edits are kept apart from the
// map the pack was built with, so they can be reverted.
//
// Keys: B brush, R rectangle, F fill, I pick, S select, P pixel, K markers, G grid, [ ] brush size,
// M move the selection, Ctrl+Z / Ctrl+Y undo and redo, Ctrl+C copy the selection, Ctrl+S save,
// arrow keys nudge a block you are placing, Space or right mouse button to drag the view.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMapPack, pictureUrl, type Door, type MapArea } from "../preview/mapPack";
import { apiBase } from "../preview/api";
import { Button } from "../preview/parts";
import { drawShopBadge } from "../preview/ShopIcon";
import { shopName } from "../preview/ShopSheet";
import { listPacks, revertAll, revertPicture, saveMarkers, savePicture, type PackInfo } from "./editorApi";
import { MapDocument, single, type Stamp } from "./editorCore";
import { TilePalette } from "./TilePalette";

type Tool = "brush" | "rect" | "fill" | "pick" | "select" | "pixel" | "markers" | "stamp";
type Gap = "sea" | "brush" | "none";
interface Box { x0: number; y0: number; x1: number; y1: number }

const TOOLS: { id: Tool; label: string; key: string; help: string }[] = [
  { id: "brush", label: "Brush", key: "B", help: "Paint tiles. Drag to draw." },
  { id: "rect", label: "Rectangle", key: "R", help: "Drag a block and fill it with the tile (or repeat the copied block across it)." },
  { id: "fill", label: "Fill", key: "F", help: "Replace the joined-up tiles that look like the one you click." },
  { id: "pick", label: "Pick", key: "I", help: "Click a tile on the map to paint with it. Alt-click does this from any tool." },
  { id: "select", label: "Select", key: "S", help: "Drag a block. Then move it, or copy it with Ctrl+C." },
  { id: "pixel", label: "Pixel", key: "P", help: "Paint single pixels with the colour. Zoom in first." },
  { id: "markers", label: "Markers", key: "K", help: "Drag an area's marker to where it belongs." },
  { id: "stamp", label: "Place", key: "", help: "Click to place the block you're holding." },
];

const MOST_ZOOM = 64;
const FEWEST_ZOOM = 0.25;

interface View { x: number; y: number; zoom: number }
type Pack = NonNullable<ReturnType<typeof useMapPack>["map"]>["pack"];

const plain = (target: EventTarget | null) => !(target instanceof HTMLElement && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));
const ordered = (box: Box) => ({ x0: Math.min(box.x0, box.x1), y0: Math.min(box.y0, box.y1), x1: Math.max(box.x0, box.x1), y1: Math.max(box.y0, box.y1) });

export function MapEditor({ game = "platinum", onExit }: { game?: string; onExit: () => void }) {
  const [chosen, setChosen] = useState(game);
  const { map, problem } = useMapPack(chosen);
  const [packs, setPacks] = useState<PackInfo[] | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    listPacks().then(setPacks, (error: Error) => setRefused(error.message));
  }, []);

  if (refused) {
    return <Shell onExit={onExit}><p role="alert" className="panel mx-auto mt-20 max-w-xl p-6 text-center text-ink">{refused}</p></Shell>;
  }
  if (!map || !packs) {
    return <Shell onExit={onExit}><p role="status" className="panel mx-auto mt-20 max-w-xl p-6 text-center text-ink">{problem ?? "Loading the map…"}</p></Shell>;
  }
  if (!map.pack.tileset) {
    return (
      <Shell onExit={onExit}>
        <p role="status" className="panel mx-auto mt-20 max-w-xl p-6 text-center text-ink">
          This map pack has no tile palette. Rebuild it with tools/build_map_pack.py and publish it to this database to edit it.
        </p>
      </Shell>
    );
  }
  const games = [...new Set(packs.map((one) => one.game))];
  return <Editor key={map.pack.fingerprint} pack={map.pack} onExit={onExit} games={games} onGame={setChosen} />;
}

function Shell({ children, onExit }: { children: React.ReactNode; onExit: () => void }) {
  return (
    <div className="fixed inset-0 z-50 overflow-auto bg-[#1b2540]">
      <div className="p-3"><Button onClick={onExit}>Back</Button></div>
      {children}
    </div>
  );
}

function Editor({ pack, onExit, games, onGame }: { pack: Pack; onExit: () => void; games: string[]; onGame: (game: string) => void }) {
  const doc = useMemo(() => new MapDocument(pack), [pack]);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ x: 0, y: 0, zoom: 4 });
  const hover = useRef<{ gx: number; gy: number } | null>(null);
  const selection = useRef<Box | null>(null);
  const panning = useRef<{ x: number; y: number } | null>(null);
  const lastTile = useRef<{ gx: number; gy: number } | null>(null);
  const drag = useRef<null | { kind: "paint" | "rect" | "marker"; lastX: number; lastY: number; gx?: number; gy?: number; id?: number; shop?: boolean; door?: string }>(null);
  const space = useRef(false);
  const queued = useRef(false);
  // A block just lifted off the map, waiting to be put down: where it came from, to move markers with it.
  const floating = useRef<Box | null>(null);
  // Where each area's marker is now, by area number.
  const markers = useRef<Record<number, [number, number]>>(
    Object.fromEntries(pack.areas.filter((area) => area.at && area.pin !== false).map((area) => [area.id, [area.at![0], area.at![1]] as [number, number]])));
  // Where each of a place's other entrances is now, by the place's number, a colon and its place in the place's list ("50:2").
  const doorAt = useRef<Record<string, [number, number]>>(
    Object.fromEntries(pack.areas.flatMap((area) => (area.entrances ?? []).map((spot, n) => [`${area.id}:${n}`, [spot[0], spot[1]] as [number, number]]))));
  // Where each shop's marker is now, by its number in the pack's shops (moved like an area's, and saved with them).
  const shopAt = useRef<Record<number, [number, number]>>(
    Object.fromEntries((pack.shops ?? []).map((shop) => [shop.id, [shop.at[0], shop.at[1]] as [number, number]])));
  const names = useMemo(() => new Map(pack.areas.map((area) => [area.id, area.name])), [pack]);
  const shopNames = useMemo(() => new Map((pack.shops ?? []).map((shop) => [shop.id, shopName(pack, shop)])), [pack]);
  const sea = useRef<Stamp | null>(null);

  const [tool, setTool] = useState<Tool>("brush");
  const [previous, setPrevious] = useState<Tool>("brush");
  const [size, setSize] = useState(1);
  const [brush, setBrush] = useState<Stamp | null>(null);
  const [paletteIndex, setPaletteIndex] = useState<number | null>(null);
  const [colour, setColour] = useState("#3b82f6");
  const [grid, setGrid] = useState(true);
  const [box, setBox] = useState<Box | null>(null);
  const [gap, setGap] = useState<Gap>("sea");
  const [withMarkers, setWithMarkers] = useState(true);
  const [markersDirty, setMarkersDirty] = useState(false);
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [recent, setRecent] = useState<HTMLCanvasElement[]>([]);

  const select = (next: Box | null) => { selection.current = next; setBox(next); };

  // The palette's most used tile is the open sea, which fills the gap a moved block leaves.
  useEffect(() => {
    const info = pack.tileset!;
    const image = new Image();
    image.src = pictureUrl(pack, "tileset.png");
    image.decode().then(() => {
      const tile = document.createElement("canvas");
      tile.width = tile.height = info.tile;
      tile.getContext("2d")!.drawImage(image, 0, 0, info.tile, info.tile, 0, 0, info.tile, info.tile);
      sea.current = single(tile);
    }, () => undefined);
  }, [pack]);

  // Which area a tile belongs to, for the status line.
  const areaAt = useMemo(() => {
    const index = new Map<string, MapArea>();
    for (const area of pack.areas) for (const [x, y] of area.squares) index.set(`${x}_${y}`, area);
    return (gx: number, gy: number) => index.get(`${Math.floor(gx / pack.square)}_${Math.floor(gy / pack.square)}`);
  }, [pack]);

  // --- drawing ----------------------------------------------------------------------

  const draw = useCallback(() => {
    queued.current = false;
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext("2d")!;
    const ratio = window.devicePixelRatio || 1;
    const { clientWidth: width, clientHeight: height } = element;
    if (element.width !== Math.round(width * ratio)) { element.width = Math.round(width * ratio); element.height = Math.round(height * ratio); }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = "#1b2540";
    context.fillRect(0, 0, width, height);
    const { x, y, zoom } = view.current;
    const scale = zoom / doc.tile;
    const side = doc.side * scale;
    context.imageSmoothingEnabled = scale < 1;
    for (const [sx, sy] of pack.have) {
      const left = x + sx * side, top = y + sy * side;
      if (left > width || top > height || left + side < 0 || top + side < 0) continue;
      const square = doc.squares.get(`${sx}_${sy}`);
      if (square) context.drawImage(square, left, top, side, side);
      else { context.fillStyle = "#26335c"; context.fillRect(left, top, side, side); }
    }
    // The grid: every tile when close, and the edge of every square.
    if (grid && zoom >= 6) {
      context.strokeStyle = "rgba(255,255,255,0.16)";
      context.lineWidth = 1;
      context.beginPath();
      const first = Math.max(0, Math.floor(-x / zoom)), last = Math.min(pack.width, Math.ceil((width - x) / zoom));
      for (let gx = first; gx <= last; gx++) { context.moveTo(Math.round(x + gx * zoom) + 0.5, 0); context.lineTo(Math.round(x + gx * zoom) + 0.5, height); }
      const firstY = Math.max(0, Math.floor(-y / zoom)), lastY = Math.min(pack.height, Math.ceil((height - y) / zoom));
      for (let gy = firstY; gy <= lastY; gy++) { context.moveTo(0, Math.round(y + gy * zoom) + 0.5); context.lineTo(width, Math.round(y + gy * zoom) + 0.5); }
      context.stroke();
    }
    if (grid && zoom * pack.square >= 40) {
      context.strokeStyle = "rgba(255,200,60,0.55)";
      context.beginPath();
      for (const [sx, sy] of pack.have) context.rect(Math.round(x + sx * side) + 0.5, Math.round(y + sy * side) + 0.5, side, side);
      context.stroke();
    }
    // Unsaved squares are outlined.
    context.strokeStyle = "rgba(255,90,90,0.9)";
    context.lineWidth = 2;
    for (const name of doc.dirty) {
      const [sx, sy] = name.replace(".png", "").split("_").map(Number);
      context.strokeRect(x + sx * side + 1, y + sy * side + 1, side - 2, side - 2);
    }
    context.lineWidth = 1;
    // What the next click would paint.
    const at = hover.current;
    if (at && tool !== "select" && tool !== "pick" && tool !== "markers") {
      const count = tool === "brush" && brush && brush.width * brush.height === 1 ? size : 1;
      const offset = Math.floor(count / 2);
      context.imageSmoothingEnabled = false;
      if (tool === "pixel") {
        context.strokeStyle = "#fff";
        context.strokeRect(x + at.gx * zoom, y + at.gy * zoom, zoom, zoom);
      } else if (brush && tool === "stamp") {
        context.globalAlpha = 0.75;
        context.drawImage(brush.canvas, x + at.gx * zoom, y + at.gy * zoom, brush.width * zoom, brush.height * zoom);
        context.globalAlpha = 1;
        context.strokeStyle = "#ffcc33";
        context.strokeRect(x + at.gx * zoom, y + at.gy * zoom, brush.width * zoom, brush.height * zoom);
      } else if (brush && tool === "brush") {
        context.globalAlpha = 0.7;
        if (brush.width * brush.height === 1) {
          for (let dy = 0; dy < count; dy++) for (let dx = 0; dx < count; dx++) {
            context.drawImage(brush.canvas, x + (at.gx - offset + dx) * zoom, y + (at.gy - offset + dy) * zoom, zoom, zoom);
          }
        } else context.drawImage(brush.canvas, x + at.gx * zoom, y + at.gy * zoom, brush.width * zoom, brush.height * zoom);
        context.globalAlpha = 1;
        context.strokeStyle = "#ffcc33";
        context.strokeRect(x + (at.gx - offset) * zoom, y + (at.gy - offset) * zoom, (brush.width * brush.height === 1 ? count : brush.width) * zoom, (brush.width * brush.height === 1 ? count : brush.height) * zoom);
      } else {
        context.strokeStyle = "#ffcc33";
        context.strokeRect(x + at.gx * zoom, y + at.gy * zoom, zoom, zoom);
      }
    }
    const picked = selection.current;
    if (picked) {
      const { x0, y0, x1, y1 } = ordered(picked);
      context.strokeStyle = "#7fe0ff";
      context.setLineDash([6, 4]);
      context.strokeRect(x + x0 * zoom, y + y0 * zoom, (x1 - x0 + 1) * zoom, (y1 - y0 + 1) * zoom);
      context.setLineDash([]);
    }
    // The areas' markers (always shown with the Markers tool, so they can be found and dragged zoomed out).
    if (zoom >= 1.2 || tool === "markers") {
      context.font = "12px sans-serif";
      context.textBaseline = "top";
      for (const [id, [mx, my]] of Object.entries(markers.current)) {
        const sx = x + (mx + 0.5) * zoom, sy = y + (my + 0.5) * zoom;
        if (sx < -40 || sy < -20 || sx > width + 40 || sy > height + 20) continue;
        const radius = tool === "markers" ? 7 : 4;
        context.beginPath();
        context.arc(sx, sy, radius, 0, Math.PI * 2);
        context.fillStyle = drag.current?.id === Number(id) && !drag.current.shop && !drag.current.door ? "#ff7a7a" : "#ffd23f";
        context.fill();
        context.strokeStyle = "#10182c";
        context.lineWidth = 2;
        context.stroke();
        context.lineWidth = 1;
        if (zoom >= 5 || (tool === "markers" && zoom >= 2.5)) {
          const label = names.get(Number(id)) ?? "";
          context.fillStyle = "rgba(16,24,44,0.85)";
          context.fillRect(sx - 2, sy + radius + 2, context.measureText(label).width + 6, 16);
          context.fillStyle = "#fff";
          context.fillText(label, sx + 1, sy + radius + 4);
        }
      }
      // A place's other entrances: smaller squares in the same yellow, so they tell apart from the place's own disc.
      for (const [key, [mx, my]] of Object.entries(doorAt.current)) {
        const sx = x + (mx + 0.5) * zoom, sy = y + (my + 0.5) * zoom;
        if (sx < -40 || sy < -20 || sx > width + 40 || sy > height + 20) continue;
        const half = tool === "markers" ? 5 : 3;
        context.fillStyle = drag.current?.door === key ? "#ff7a7a" : "#ffd23f";
        context.fillRect(sx - half, sy - half, half * 2, half * 2);
        context.strokeStyle = "#10182c";
        context.lineWidth = 2;
        context.strokeRect(sx - half, sy - half, half * 2, half * 2);
        context.lineWidth = 1;
        if (zoom >= 5 || (tool === "markers" && zoom >= 2.5)) {
          const [id, n] = key.split(":").map(Number);
          const label = `${names.get(id) ?? ""} entrance ${n + 1}`;
          context.fillStyle = "rgba(16,24,44,0.85)";
          context.fillRect(sx - 2, sy + half + 2, context.measureText(label).width + 6, 16);
          context.fillStyle = "#fff";
          context.fillText(label, sx + 1, sy + half + 4);
        }
      }
      // The shops' markers: the Poké Dollar badge, so they tell apart from the areas' discs.
      for (const [id, [mx, my]] of Object.entries(shopAt.current)) {
        const sx = x + (mx + 0.5) * zoom, sy = y + (my + 0.5) * zoom;
        if (sx < -40 || sy < -20 || sx > width + 40 || sy > height + 20) continue;
        const radius = tool === "markers" ? 14 : 10;
        drawShopBadge(context, sx, sy, radius * 2, !!drag.current?.shop && drag.current.id === Number(id));
        if (zoom >= 5 || (tool === "markers" && zoom >= 2.5)) {
          const label = shopNames.get(Number(id)) ?? "Shop";
          context.fillStyle = "rgba(16,24,44,0.85)";
          context.fillRect(sx - 2, sy + radius + 2, context.measureText(label).width + 6, 16);
          context.fillStyle = "#fff";
          context.fillText(label, sx + 1, sy + radius + 4);
        }
      }
    }
  }, [doc, pack, grid, tool, brush, size, names, shopNames]);

  const redraw = useCallback(() => {
    if (queued.current) return;
    queued.current = true;
    requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => { doc.onChange = () => { setRevision((n) => n + 1); redraw(); }; }, [doc, redraw]);
  useEffect(() => { doc.loadAll(); }, [doc]);
  useEffect(redraw, [redraw]);

  // Start with the whole map in view. This runs once: choosing a tool or a tile must not move the view.
  const redrawNow = useRef(redraw);
  redrawNow.current = redraw;
  useEffect(() => {
    const element = frame.current!;
    const zoom = Math.min(element.clientWidth / pack.width, element.clientHeight / pack.height);
    view.current = { zoom, x: (element.clientWidth - pack.width * zoom) / 2, y: (element.clientHeight - pack.height * zoom) / 2 };
    redrawNow.current();
    const watcher = new ResizeObserver(() => redrawNow.current());
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [pack]);

  // --- doing things -------------------------------------------------------------------

  const tileAt = (event: { clientX: number; clientY: number }) => {
    const rect = canvas.current!.getBoundingClientRect();
    const { x, y, zoom } = view.current;
    return { gx: Math.floor((event.clientX - rect.left - x) / zoom), gy: Math.floor((event.clientY - rect.top - y) / zoom),
      px: Math.floor((event.clientX - rect.left - x) / zoom * doc.tile), py: Math.floor((event.clientY - rect.top - y) / zoom * doc.tile),
      sx: event.clientX - rect.left, sy: event.clientY - rect.top };
  };

  const remember = (tile: HTMLCanvasElement) => setRecent((now) => [tile, ...now].slice(0, 24));
  const choose = (next: Tool) => { setPrevious(tool === "pick" ? previous : tool); setTool(next); };

  /** Every tile on the line between two, so a fast drag leaves no gaps. */
  const along = (from: { x: number; y: number }, to: { x: number; y: number }, each: (x: number, y: number) => void) => {
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
    for (let i = 0; i <= steps; i++) each(Math.round(from.x + ((to.x - from.x) * i) / steps), Math.round(from.y + ((to.y - from.y) * i) / steps));
  };

  const paintAt = (gx: number, gy: number) => {
    if (!brush) return;
    if (brush.width * brush.height === 1) {
      const offset = Math.floor(size / 2);
      for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) doc.paintTile(gx - offset + dx, gy - offset + dy, brush);
    } else doc.paintStamp(gx, gy, brush);
  };

  /** Moves every marker inside a block by the same distance the block moved. */
  const shiftMarkers = (from: Box, dx: number, dy: number) => {
    const { x0, y0, x1, y1 } = ordered(from);
    let moved = 0;
    for (const [id, [mx, my]] of Object.entries(markers.current)) {
      if (mx >= x0 && mx <= x1 && my >= y0 && my <= y1) { markers.current[Number(id)] = [mx + dx, my + dy]; moved++; }
    }
    for (const [id, [mx, my]] of Object.entries(shopAt.current)) {
      if (mx >= x0 && mx <= x1 && my >= y0 && my <= y1) { shopAt.current[Number(id)] = [mx + dx, my + dy]; moved++; }
    }
    for (const [key, [mx, my]] of Object.entries(doorAt.current)) {
      if (mx >= x0 && mx <= x1 && my >= y0 && my <= y1) { doorAt.current[key] = [mx + dx, my + dy]; moved++; }
    }
    if (moved) setMarkersDirty(true);
    return moved;
  };

  const place = (gx: number, gy: number) => {
    if (!brush) return;
    doc.beginStroke();
    doc.paintStamp(gx, gy, brush);
    doc.endStroke();
    const from = floating.current;
    if (from) {
      const { x0, y0 } = ordered(from);
      const moved = withMarkers ? shiftMarkers(from, gx - x0, gy - y0) : 0;
      floating.current = null;
      select({ x0: gx, y0: gy, x1: gx + brush.width - 1, y1: gy + brush.height - 1 });
      setTool("select");
      setStatus(`Moved ${brush.width} × ${brush.height} tiles${moved ? ` and ${moved} marker${moved === 1 ? "" : "s"}` : ""}.`);
    }
    redraw();
  };

  const liftSelection = () => {
    if (!box) return;
    const { x0, y0, x1, y1 } = ordered(box);
    const filler = gap === "sea" ? sea.current : gap === "brush" && brush && brush.width * brush.height === 1 ? brush : null;
    if (gap !== "none" && !filler) { setMessage(gap === "sea" ? "The sea tile hasn't loaded yet." : "Pick a single tile to fill the gap with first."); return; }
    doc.beginStroke();
    const lifted = doc.lift(x0, y0, x1 - x0 + 1, y1 - y0 + 1, filler);
    doc.endStroke();
    floating.current = { x0, y0, x1, y1 };
    setBrush(lifted);
    setPaletteIndex(null);
    setTool("stamp");
    setStatus("Click where it goes, or press Enter. Arrow keys nudge it. Esc puts it back.");
    redraw();
  };

  const copySelection = useCallback(() => {
    const picked = selection.current;
    if (!picked) return;
    const { x0, y0, x1, y1 } = ordered(picked);
    const stamp = doc.copyRegion(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    floating.current = null;
    setBrush(stamp);
    setPaletteIndex(null);
    setTool("stamp");
    setStatus(`Copied ${stamp.width} × ${stamp.height} tiles. Click to paste, or use Rectangle to repeat it.`);
  }, [doc]);

  const onPointerDown = (event: React.PointerEvent) => {
    canvas.current!.setPointerCapture(event.pointerId);
    const at = tileAt(event);
    if (event.button === 1 || space.current || event.button === 2) {
      panning.current = { x: event.clientX, y: event.clientY };
      return;
    }
    if (tool === "markers") {
      const { x, y, zoom } = view.current;
      // The nearest marker within reach: an area's, a shop's, or one of a place's other entrances.
      let nearest: { id: number; distance: number; shop: boolean; door?: string } | null = null;
      for (const [shop, spots] of [[false, markers.current], [true, shopAt.current]] as const) {
        for (const [id, [mx, my]] of Object.entries(spots)) {
          const distance = Math.hypot(x + (mx + 0.5) * zoom - at.sx, y + (my + 0.5) * zoom - at.sy);
          if (distance <= 12 && (!nearest || distance < nearest.distance)) nearest = { id: Number(id), distance, shop };
        }
      }
      for (const [door, [mx, my]] of Object.entries(doorAt.current)) {
        const distance = Math.hypot(x + (mx + 0.5) * zoom - at.sx, y + (my + 0.5) * zoom - at.sy);
        if (distance <= 12 && (!nearest || distance < nearest.distance)) nearest = { id: Number(door.split(":")[0]), distance, shop: false, door };
      }
      if (nearest) drag.current = { kind: "marker", lastX: at.gx, lastY: at.gy, id: nearest.id, shop: nearest.shop, door: nearest.door };
      redraw();
      return;
    }
    if (event.altKey || tool === "pick") {
      const tile = doc.copyTile(at.gx, at.gy);
      if (tile) { setBrush(single(tile)); setPaletteIndex(null); remember(tile); }
      if (tool === "pick") setTool(previous);
      if (tool === "pixel") { const c = doc.pixelAt(at.px, at.py); if (c) setColour(`#${[c[0], c[1], c[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`); }
      return;
    }
    if (tool === "stamp") {
      place(at.gx, at.gy);
    } else if (tool === "brush") {
      if (!brush) { setMessage("Pick a tile from the palette first."); return; }
      doc.beginStroke();
      paintAt(at.gx, at.gy);
      drag.current = { kind: "paint", lastX: at.gx, lastY: at.gy };
    } else if (tool === "pixel") {
      doc.beginStroke();
      doc.paintPixel(at.px, at.py, colour);
      drag.current = { kind: "paint", lastX: at.px, lastY: at.py };
    } else if (tool === "fill") {
      if (!brush) { setMessage("Pick a tile from the palette first."); return; }
      doc.beginStroke();
      const count = doc.floodFill(at.gx, at.gy, brush);
      doc.endStroke();
      setStatus(`Filled ${count.toLocaleString()} tiles`);
    } else if (tool === "rect" || tool === "select") {
      drag.current = { kind: "rect", lastX: at.gx, lastY: at.gy, gx: at.gx, gy: at.gy };
      selection.current = { x0: at.gx, y0: at.gy, x1: at.gx, y1: at.gy };
    }
    redraw();
  };

  const onPointerMove = (event: React.PointerEvent) => {
    // The view can be dragged with the right or middle button (or Space) at any time, also while a
    // selection or a stroke is under way: the browser only reports the extra button here.
    if ((event.buttons & 6) || (space.current && event.buttons)) {
      if (panning.current) {
        view.current.x += event.clientX - panning.current.x;
        view.current.y += event.clientY - panning.current.y;
      }
      panning.current = { x: event.clientX, y: event.clientY };
    } else panning.current = null;
    const at = tileAt(event);
    hover.current = { gx: at.gx, gy: at.gy };
    lastTile.current = { gx: at.gx, gy: at.gy };
    const area = areaAt(at.gx, at.gy);
    setStatus(`Tile ${at.gx}, ${at.gy} · square ${Math.floor(at.gx / pack.square)}, ${Math.floor(at.gy / pack.square)}${area ? ` · ${area.name}` : ""}`);
    const action = drag.current;
    if (action?.kind === "paint") {
      if (tool === "pixel") {
        along({ x: action.lastX, y: action.lastY }, { x: at.px, y: at.py }, (px, py) => doc.paintPixel(px, py, colour));
        action.lastX = at.px; action.lastY = at.py;
      } else {
        along({ x: action.lastX, y: action.lastY }, { x: at.gx, y: at.gy }, paintAt);
        action.lastX = at.gx; action.lastY = at.gy;
      }
    } else if (action?.kind === "marker") {
      if (action.door) doorAt.current[action.door] = [at.gx, at.gy];
      else (action.shop ? shopAt.current : markers.current)[action.id!] = [at.gx, at.gy];
    } else if (action?.kind === "rect") {
      selection.current = { x0: action.gx!, y0: action.gy!, x1: at.gx, y1: at.gy };
    }
    redraw();
  };

  const onPointerUp = (event: React.PointerEvent) => {
    // Letting go of the right button only ends the dragging of the view.
    if (event.button === 1 || event.button === 2) { panning.current = null; return; }
    panning.current = null;
    const action = drag.current;
    drag.current = null;
    if (action?.kind === "paint") doc.endStroke();
    if (action?.kind === "marker") setMarkersDirty(true);
    if (action?.kind === "rect" && selection.current) {
      const picked = selection.current;
      if (tool === "rect") {
        if (brush) {
          const { x0, y0, x1, y1 } = ordered(picked);
          doc.beginStroke();
          doc.fillRect(x0, y0, x1, y1, brush);
          doc.endStroke();
        } else setMessage("Pick a tile from the palette first.");
        select(null);
      } else select(picked);
    }
    redraw();
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const rect = canvas.current!.getBoundingClientRect();
    const px = event.clientX - rect.left, py = event.clientY - rect.top;
    const { x, y, zoom } = view.current;
    const next = Math.min(MOST_ZOOM, Math.max(FEWEST_ZOOM, zoom * Math.exp(-event.deltaY * 0.0015)));
    view.current = { zoom: next, x: px - ((px - x) / zoom) * next, y: py - ((py - y) / zoom) * next };
    redraw();
  };
  useEffect(() => {
    const element = canvas.current!;
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  });

  // --- saving -------------------------------------------------------------------------

  const save = useCallback(async () => {
    const changed = [...doc.dirty];
    if ((!changed.length && !markersDirty) || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      pack.edits ??= {};
      let done = 0;
      const failed: string[] = [];
      const queue = [...changed];
      // Every square is tried, so one that fails leaves the others saved. A failed one stays unsaved.
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let name = queue.shift(); name; name = queue.shift()) {
          try {
            const { version } = await savePicture(pack.game, pack.fingerprint, name, await doc.png(name));
            pack.edits![name] = version;
            doc.dirty.delete(name);
            setStatus(`Saved ${++done} of ${changed.length}`);
          } catch {
            failed.push(name);
          }
        }
      }));
      if (done) {
        const { version } = await savePicture(pack.game, pack.fingerprint, "overview.png", await doc.overview(changed.filter((name) => !failed.includes(name))));
        pack.edits["overview.png"] = version;
      }
      if (markersDirty) {
        await saveMarkers(pack.game, pack.fingerprint, {
          ...markers.current, ...Object.fromEntries(Object.entries(shopAt.current).map(([id, spot]) => [`shop-${id}`, spot])),
          ...doorAt.current,
        });
        for (const area of pack.areas) {
          if (markers.current[area.id]) area.at = markers.current[area.id];
          if (area.entrances) area.entrances = area.entrances.map((door, n) => { const spot = doorAt.current[`${area.id}:${n}`]; return spot ? [spot[0], spot[1], ...door.slice(2)] as Door : door; });
        }
        for (const shop of pack.shops ?? []) if (shopAt.current[shop.id]) shop.at = shopAt.current[shop.id];
        setMarkersDirty(false);
      }
      // Ask the server what it has, so a save that didn't land is noticed now and not after a reload.
      const fresh = await fetch(`${apiBase()}/map?game=${encodeURIComponent(pack.game)}`, { cache: "no-store" }).then((r) => r.json());
      const behind = changed.filter((name) => !failed.includes(name) && fresh.edits?.[name] !== pack.edits![name]);
      if (failed.length) setMessage(`${failed.length} square${failed.length === 1 ? "" : "s"} did not save (${failed.slice(0, 6).join(", ")}${failed.length > 6 ? "…" : ""}). They are still marked unsaved and will be tried again.`);
      else if (behind.length) setMessage(`Saved, but the server still has an older picture of ${behind.length} square${behind.length === 1 ? "" : "s"} (${behind.slice(0, 6).join(", ")}). Save again.`);
      else setMessage(`Saved ${done} square${done === 1 ? "" : "s"}${markersDirty ? " and the markers" : ""} at ${new Date().toLocaleTimeString()}.`);
    } catch (error) {
      setMessage(`Couldn't save: ${(error as Error).message} Your edits are still here and unsaved.`);
    } finally {
      setBusy(false);
      redraw();
    }
  }, [doc, pack, busy, redraw, markersDirty]);

  // Edits are saved by themselves a little after the last change, and tried again if the server was away.
  const saveNow = useRef(save);
  saveNow.current = save;
  useEffect(() => {
    if (busy || !(doc.dirty.size || markersDirty)) return;
    const timer = setTimeout(() => saveNow.current(), 12000);
    return () => clearTimeout(timer);
  }, [busy, markersDirty, revision, doc]);

  const revertSquare = async () => {
    const at = lastTile.current;
    if (!at) return;
    const sx = Math.floor(at.gx / pack.square), sy = Math.floor(at.gy / pack.square);
    const name = `${sx}_${sy}.png`;
    if (!pack.edits?.[name] && !doc.dirty.has(name)) { setMessage(`Square ${sx}, ${sy} has no edits. Hover the square you want, then click Revert square.`); return; }
    setBusy(true);
    try {
      await revertPicture(pack.game, pack.fingerprint, name);
      delete pack.edits?.[name];
      await doc.reload(sx, sy);
      const { version } = await savePicture(pack.game, pack.fingerprint, "overview.png", await doc.overview([name]));
      pack.edits = { ...pack.edits, "overview.png": version };
      setMessage(`Square ${sx}, ${sy} is back as built.`);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
      redraw();
    }
  };

  const revertEverything = async () => {
    if (!window.confirm("Throw away every edit to this map, markers too, and go back to how it was built? This can't be undone.")) return;
    setBusy(true);
    try {
      await revertAll(pack.game, pack.fingerprint);
      pack.edits = {};
      window.location.reload();
    } catch (error) {
      setMessage((error as Error).message);
      setBusy(false);
    }
  };

  // --- keys ---------------------------------------------------------------------------

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (!plain(event.target)) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === "z") { event.preventDefault(); event.shiftKey ? doc.redo() : doc.undo(); }
        else if (key === "y") { event.preventDefault(); doc.redo(); }
        else if (key === "s") { event.preventDefault(); save(); }
        else if (key === "c") { event.preventDefault(); copySelection(); }
        return;
      }
      if (key === " ") { space.current = true; event.preventDefault(); return; }
      if (tool === "stamp" && hover.current) {
        const step = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] } as Record<string, number[]>)[key];
        if (step) { event.preventDefault(); hover.current = { gx: hover.current.gx + step[0], gy: hover.current.gy + step[1] }; redraw(); return; }
        if (key === "enter") { event.preventDefault(); place(hover.current.gx, hover.current.gy); return; }
      }
      const found = TOOLS.find((one) => one.key && one.key.toLowerCase() === key);
      if (found) choose(found.id);
      else if (key === "m") liftSelection();
      else if (key === "g") setGrid((on) => !on);
      else if (key === "[") setSize((n) => Math.max(1, n - 1));
      else if (key === "]") setSize((n) => Math.min(8, n + 1));
      else if (key === "escape") {
        if (floating.current) { doc.undo(); floating.current = null; setTool("select"); setStatus("Put back."); }
        else { select(null); if (tool === "stamp") setTool(previous); }
        redraw();
      }
    };
    const up = (event: KeyboardEvent) => { if (event.key === " ") space.current = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  });

  // Don't lose work by closing the tab.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (doc.dirty.size || markersDirty) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [doc, markersDirty]);

  const unsaved = doc.dirty.size + (markersDirty ? 1 : 0);
  const cursor = space.current || panning.current ? "grabbing" : tool === "pick" ? "copy" : tool === "markers" ? "move" : "crosshair";
  const selected = box && ordered(box);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#1b2540] text-white">
      <header className="flex flex-wrap items-center gap-2 border-b-2 border-black/40 bg-[#101a33] px-3 py-2">
        <Button onClick={() => { if (!unsaved || window.confirm("You have unsaved edits. Leave anyway?")) onExit(); }}>Back</Button>
        {games.length > 1 && (
          <select aria-label="Game" value={pack.game} onChange={(event) => { if (!unsaved || window.confirm("You have unsaved edits. Switch anyway?")) onGame(event.target.value); }}
            className="rounded-md border-2 border-white/30 bg-[#0f1730] px-1">
            {games.map((one) => <option key={one} value={one}>{one}</option>)}
          </select>
        )}
        <span className="mx-1 text-white/50">|</span>
        <div role="group" aria-label="Tools" className="flex flex-wrap gap-1">
          {TOOLS.filter((one) => one.id !== "stamp" || (brush && brush.width * brush.height > 1)).map((one) => (
            <button key={one.id} type="button" title={`${one.help}${one.key ? ` (${one.key})` : ""}`} aria-pressed={tool === one.id}
              onClick={() => choose(one.id)}
              className={`rounded-md border-2 px-2.5 py-0.5 ${tool === one.id ? "border-[#ffcc33] bg-[#ffcc33] text-[#1b2540]" : "border-white/30 bg-white/10 hover:bg-white/20"}`}>
              {one.label}{one.key && <span className="ml-1 text-xs opacity-60">{one.key}</span>}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1" title="How many tiles wide the brush is ([ and ])">
          Size
          <select value={size} onChange={(event) => setSize(Number(event.target.value))} className="rounded-md border-2 border-white/30 bg-[#0f1730] px-1">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1" title="The pixel tool's colour. Alt-click a pixel to take its colour.">
          Colour <input type="color" value={colour} onChange={(event) => setColour(event.target.value)} className="h-7 w-9 cursor-pointer rounded border-2 border-white/30 bg-transparent" />
        </label>
        <Button disabled={!doc.canUndo} onClick={() => doc.undo()} title="Undo (Ctrl+Z)">Undo</Button>
        <Button disabled={!doc.canRedo} onClick={() => doc.redo()} title="Redo (Ctrl+Y)">Redo</Button>
        <Button onClick={() => setGrid(!grid)} aria-pressed={grid} title="Show the grid (G)">Grid</Button>
        <span className="flex-1" />
        <Button onClick={revertSquare} disabled={busy} title="Take the edits off the last square you pointed at">Revert square</Button>
        <Button onClick={revertEverything} disabled={busy}>Revert all</Button>
        <Button variant="primary" onClick={save} disabled={busy || !unsaved} title="Ctrl+S">
          {busy ? "Saving…" : unsaved ? `Save${doc.dirty.size ? ` ${doc.dirty.size} square${doc.dirty.size === 1 ? "" : "s"}` : ""}${markersDirty ? `${doc.dirty.size ? " +" : ""} markers` : ""}` : "Saved"}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-72 shrink-0 flex-col border-r-2 border-black/40 bg-[#101a33] max-md:hidden">
          <div className="flex items-center gap-2 border-b border-white/10 p-2">
            <span className="grid size-12 shrink-0 place-items-center rounded border-2 border-white/30 bg-[#0f1730]">
              {brush ? <BrushPreview stamp={brush} /> : <span className="text-xs text-white/50">none</span>}
            </span>
            <p className="text-sm text-white/70">
              {brush ? (brush.width * brush.height === 1 ? "Painting with this tile" : `Holding a block, ${brush.width} × ${brush.height}`) : "Pick a tile below, or Alt-click one on the map"}
            </p>
          </div>
          {recent.length > 0 && (
            <div className="flex flex-wrap gap-1 border-b border-white/10 p-2" aria-label="Recent tiles">
              {recent.map((tile, index) => (
                <button key={index} type="button" onClick={() => { setBrush(single(tile)); setPaletteIndex(null); if (tool === "pick" || tool === "select" || tool === "stamp") setTool("brush"); }}
                  className="grid size-7 place-items-center rounded border border-white/30 bg-[#0f1730] hover:border-[#ffcc33]">
                  <BrushPreview stamp={single(tile)} small />
                </button>
              ))}
            </div>
          )}
          <div className="min-h-0 flex-1">
            <TilePalette pack={pack} selected={paletteIndex}
              onPick={(index, tile) => { setPaletteIndex(index); setBrush(single(tile)); remember(tile); if (tool === "pick" || tool === "select" || tool === "stamp") setTool("brush"); }} />
          </div>
        </aside>

        <div ref={frame} className="relative min-w-0 flex-1" style={{ cursor }}>
          <canvas ref={canvas} className="absolute inset-0 size-full touch-none"
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
            onPointerLeave={() => { hover.current = null; redraw(); }} onContextMenu={(event) => event.preventDefault()} />
          {doc.loaded < doc.total && (
            <p className="absolute left-3 top-3 rounded-md bg-black/60 px-2 py-1 text-sm">Loading the map… {doc.loaded} of {doc.total}</p>
          )}
          {message && (
            <p role="status" className="absolute inset-x-0 top-3 mx-auto w-fit max-w-xl rounded-md border-2 border-white/40 bg-[#101a33] px-3 py-1.5">
              {message} <button type="button" aria-label="Dismiss" className="ml-2 opacity-70" onClick={() => setMessage(null)}>×</button>
            </p>
          )}
          {selected && tool !== "stamp" && (
            <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-2 rounded-lg border-2 border-white/30 bg-[#101a33] px-3 py-2 text-sm">
              <span>{selected.x1 - selected.x0 + 1} × {selected.y1 - selected.y0 + 1} tiles</span>
              <Button onClick={liftSelection} title="Lift it off the map and put it down somewhere else (M)">Move</Button>
              <Button onClick={copySelection} title="Ctrl+C">Copy</Button>
              <label className="flex items-center gap-1" title="What takes the place of a block that moves away">
                Gap
                <select value={gap} onChange={(event) => setGap(event.target.value as Gap)} className="rounded-md border-2 border-white/30 bg-[#0f1730] px-1">
                  <option value="sea">Sea</option>
                  <option value="brush">The picked tile</option>
                  <option value="none">Leave it</option>
                </select>
              </label>
              <label className="flex items-center gap-1" title="Move the area markers inside the block with it">
                <input type="checkbox" checked={withMarkers} onChange={(event) => setWithMarkers(event.target.checked)} /> markers too
              </label>
            </div>
          )}
        </div>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-black/40 bg-[#101a33] px-3 py-1 text-sm text-white/80">
        <span>{status || "Scroll to zoom. Hold Space or use the right mouse button to drag."}</span>
        <span>{pack.game} · {pack.fingerprint.slice(0, 8)} · {Object.keys(pack.edits ?? {}).filter((n) => n !== "overview.png").length} edited</span>
      </footer>
    </div>
  );
}

/** A stamp drawn small, for the picked-tile boxes. */
function BrushPreview({ stamp, small = false }: { stamp: Stamp; small?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = ref.current!;
    const target = small ? 24 : 44;
    const scale = Math.min(target / stamp.canvas.width, target / stamp.canvas.height);
    const whole = scale >= 1 ? Math.floor(scale) : scale;
    element.width = Math.max(1, Math.round(stamp.canvas.width * whole));
    element.height = Math.max(1, Math.round(stamp.canvas.height * whole));
    const context = element.getContext("2d")!;
    context.imageSmoothingEnabled = false;
    context.drawImage(stamp.canvas, 0, 0, element.width, element.height);
  }, [stamp, small]);
  return <canvas ref={ref} style={{ imageRendering: "pixelated", maxWidth: small ? 24 : 44, maxHeight: small ? 24 : 44 }} />;
}
