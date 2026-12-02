// The map editor, for the site's administrator. It paints on a game's map with the game's own
// tiles. Edits are kept apart from the map the pack was built with, so they can be reverted.
//
// Keys: B brush, R rectangle, F fill, I pick, S select, P pixel, G grid, [ ] brush size,
// Ctrl+Z / Ctrl+Y undo and redo, Ctrl+C copy the selection, Ctrl+S save, Space or middle mouse to drag.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMapPack, type MapArea } from "../preview/mapPack";
import { Button } from "../preview/parts";
import { listPacks, revertAll, revertPicture, savePicture, type PackInfo } from "./editorApi";
import { MapDocument, type Stamp } from "./editorCore";
import { TilePalette } from "./TilePalette";

type Tool = "brush" | "rect" | "fill" | "pick" | "select" | "pixel" | "stamp";

const TOOLS: { id: Tool; label: string; key: string; help: string }[] = [
  { id: "brush", label: "Brush", key: "B", help: "Paint tiles. Drag to draw." },
  { id: "rect", label: "Rectangle", key: "R", help: "Drag a block and fill it with the tile (or repeat the copied block across it)." },
  { id: "fill", label: "Fill", key: "F", help: "Replace the joined-up tiles that look like the one you click." },
  { id: "pick", label: "Pick", key: "I", help: "Click a tile on the map to paint with it. Alt-click does this from any tool." },
  { id: "select", label: "Select", key: "S", help: "Drag a block. Ctrl+C copies it to paste with." },
  { id: "pixel", label: "Pixel", key: "P", help: "Paint single pixels with the colour. Zoom in first." },
  { id: "stamp", label: "Paste", key: "", help: "Click to place the copied block." },
];

const MOST_ZOOM = 64;
const FEWEST_ZOOM = 0.25;

interface View { x: number; y: number; zoom: number }

const plain = (target: EventTarget | null) => !(target instanceof HTMLElement && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));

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
          This map pack has no tile palette. Rebuild it with tools/build_map_pack.py to edit it.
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
      <div className="p-3"><Button onClick={onExit}>Back to the app</Button></div>
      {children}
    </div>
  );
}

function Editor({ pack, onExit, games, onGame }: {
  pack: NonNullable<ReturnType<typeof useMapPack>["map"]>["pack"];
  onExit: () => void;
  games: string[];
  onGame: (game: string) => void;
}) {
  const doc = useMemo(() => new MapDocument(pack), [pack]);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ x: 0, y: 0, zoom: 4 });
  const hover = useRef<{ gx: number; gy: number } | null>(null);
  const selection = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const drag = useRef<null | { kind: "pan" | "paint" | "rect"; lastX: number; lastY: number; gx?: number; gy?: number }>(null);
  const space = useRef(false);
  const queued = useRef(false);

  const [tool, setTool] = useState<Tool>("brush");
  const [previous, setPrevious] = useState<Tool>("brush");
  const [size, setSize] = useState(1);
  const [brush, setBrush] = useState<Stamp | null>(null);
  const [paletteIndex, setPaletteIndex] = useState<number | null>(null);
  const [colour, setColour] = useState("#3b82f6");
  const [grid, setGrid] = useState(true);
  const [, setRevision] = useState(0);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [recent, setRecent] = useState<HTMLCanvasElement[]>([]);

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
      for (const [sx, sy] of pack.have) {
        context.rect(Math.round(x + sx * side) + 0.5, Math.round(y + sy * side) + 0.5, side, side);
      }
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
    if (at && tool !== "select" && tool !== "pick") {
      const count = tool === "brush" && brush && brush.width * brush.height === 1 ? size : 1;
      const offset = Math.floor(count / 2);
      if (tool === "pixel") {
        context.strokeStyle = "#fff";
        context.strokeRect(x + at.gx * zoom, y + at.gy * zoom, zoom, zoom);
      } else if (brush && (tool === "stamp" || (tool === "brush" && brush.width * brush.height > 1))) {
        context.globalAlpha = 0.7;
        context.imageSmoothingEnabled = false;
        brush.tiles.forEach((tile, index) => {
          context.drawImage(tile, x + (at.gx + (index % brush.width)) * zoom, y + (at.gy + Math.floor(index / brush.width)) * zoom, zoom, zoom);
        });
        context.globalAlpha = 1;
      } else if (brush && tool === "brush") {
        context.globalAlpha = 0.7;
        context.imageSmoothingEnabled = false;
        for (let dy = 0; dy < count; dy++) for (let dx = 0; dx < count; dx++) {
          context.drawImage(brush.tiles[0], x + (at.gx - offset + dx) * zoom, y + (at.gy - offset + dy) * zoom, zoom, zoom);
        }
        context.globalAlpha = 1;
      }
      context.strokeStyle = "#ffcc33";
      context.strokeRect(x + (at.gx - (tool === "brush" ? offset : 0)) * zoom, y + (at.gy - (tool === "brush" ? offset : 0)) * zoom,
        (tool === "brush" ? count : tool === "stamp" && brush ? brush.width : 1) * zoom, (tool === "brush" ? count : tool === "stamp" && brush ? brush.height : 1) * zoom);
    }
    const box = selection.current;
    if (box) {
      const [a, b, c, d] = [Math.min(box.x0, box.x1), Math.min(box.y0, box.y1), Math.max(box.x0, box.x1), Math.max(box.y0, box.y1)];
      context.strokeStyle = "#7fe0ff";
      context.setLineDash([6, 4]);
      context.strokeRect(x + a * zoom, y + b * zoom, (c - a + 1) * zoom, (d - b + 1) * zoom);
      context.setLineDash([]);
    }
  }, [doc, pack, grid, tool, brush, size]);

  const redraw = useCallback(() => {
    if (queued.current) return;
    queued.current = true;
    requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => { doc.onChange = () => { setRevision((n) => n + 1); redraw(); }; }, [doc, redraw]);
  useEffect(() => { doc.loadAll(); }, [doc]);
  useEffect(redraw, [redraw]);

  // Start with the whole map in view.
  useEffect(() => {
    const element = frame.current!;
    const fit = () => {
      const zoom = Math.min(element.clientWidth / pack.width, element.clientHeight / pack.height);
      view.current = { zoom, x: (element.clientWidth - pack.width * zoom) / 2, y: (element.clientHeight - pack.height * zoom) / 2 };
      redraw();
    };
    fit();
    const watcher = new ResizeObserver(redraw);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [pack, redraw]);

  // --- doing things -------------------------------------------------------------------

  const tileAt = (event: { clientX: number; clientY: number }) => {
    const box = canvas.current!.getBoundingClientRect();
    const { x, y, zoom } = view.current;
    return { gx: Math.floor((event.clientX - box.left - x) / zoom), gy: Math.floor((event.clientY - box.top - y) / zoom),
      px: Math.floor((event.clientX - box.left - x) / zoom * doc.tile), py: Math.floor((event.clientY - box.top - y) / zoom * doc.tile) };
  };

  const single = (tile: HTMLCanvasElement): Stamp => ({ width: 1, height: 1, tiles: [tile] });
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
      for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) doc.paintTile(gx - offset + dx, gy - offset + dy, brush.tiles[0]);
    } else doc.paintStamp(gx, gy, brush);
  };

  const onPointerDown = (event: React.PointerEvent) => {
    canvas.current!.setPointerCapture(event.pointerId);
    const at = tileAt(event);
    if (event.button === 1 || space.current || event.button === 2) {
      drag.current = { kind: "pan", lastX: event.clientX, lastY: event.clientY };
      return;
    }
    if (event.altKey || tool === "pick") {
      const tile = doc.copyTile(at.gx, at.gy);
      if (tile) { setBrush(single(tile)); setPaletteIndex(null); remember(tile); }
      if (tool === "pick") setTool(previous);
      if (tool === "pixel") { const c = doc.pixelAt(at.px, at.py); if (c) setColour(`#${[c[0], c[1], c[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`); }
      return;
    }
    if (tool === "brush" || tool === "stamp") {
      if (!brush) { setMessage("Pick a tile from the palette first."); return; }
      doc.beginStroke();
      paintAt(at.gx, at.gy);
      drag.current = { kind: "paint", lastX: at.gx, lastY: at.gy };
      if (tool === "stamp") { doc.endStroke(); drag.current = null; }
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
    const at = tileAt(event);
    hover.current = { gx: at.gx, gy: at.gy };
    const area = areaAt(at.gx, at.gy);
    setStatus(`Tile ${at.gx}, ${at.gy} · square ${Math.floor(at.gx / pack.square)}, ${Math.floor(at.gy / pack.square)}${area ? ` · ${area.name}` : ""}`);
    const action = drag.current;
    if (action?.kind === "pan") {
      view.current.x += event.clientX - action.lastX;
      view.current.y += event.clientY - action.lastY;
      action.lastX = event.clientX; action.lastY = event.clientY;
    } else if (action?.kind === "paint") {
      if (tool === "pixel") {
        along({ x: action.lastX, y: action.lastY }, { x: at.px, y: at.py }, (px, py) => doc.paintPixel(px, py, colour));
        action.lastX = at.px; action.lastY = at.py;
      } else {
        along({ x: action.lastX, y: action.lastY }, { x: at.gx, y: at.gy }, paintAt);
        action.lastX = at.gx; action.lastY = at.gy;
      }
    } else if (action?.kind === "rect") {
      selection.current = { x0: action.gx!, y0: action.gy!, x1: at.gx, y1: at.gy };
    }
    redraw();
  };

  const onPointerUp = () => {
    const action = drag.current;
    drag.current = null;
    if (action?.kind === "paint") doc.endStroke();
    if (action?.kind === "rect" && selection.current && tool === "rect") {
      const box = selection.current;
      if (brush) {
        doc.beginStroke();
        doc.fillRect(Math.min(box.x0, box.x1), Math.min(box.y0, box.y1), Math.max(box.x0, box.x1), Math.max(box.y0, box.y1), brush);
        doc.endStroke();
      } else setMessage("Pick a tile from the palette first.");
      selection.current = null;
    }
    redraw();
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const box = canvas.current!.getBoundingClientRect();
    const px = event.clientX - box.left, py = event.clientY - box.top;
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

  const copySelection = useCallback(() => {
    const box = selection.current;
    if (!box) return;
    const x = Math.min(box.x0, box.x1), y = Math.min(box.y0, box.y1);
    const stamp = doc.copyRegion(x, y, Math.abs(box.x1 - box.x0) + 1, Math.abs(box.y1 - box.y0) + 1);
    setBrush(stamp);
    setPaletteIndex(null);
    setTool("stamp");
    setStatus(`Copied ${stamp.width} × ${stamp.height} tiles. Click to paste, or use Rectangle to repeat it.`);
  }, [doc]);

  // --- saving -------------------------------------------------------------------------

  const save = useCallback(async () => {
    const names = [...doc.dirty];
    if (!names.length || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      pack.edits ??= {};
      let done = 0;
      const queue = [...names];
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let name = queue.shift(); name; name = queue.shift()) {
          const { version } = await savePicture(pack.game, pack.fingerprint, name, await doc.png(name));
          pack.edits![name] = version;
          setStatus(`Saved ${++done} of ${names.length}`);
        }
      }));
      const { version } = await savePicture(pack.game, pack.fingerprint, "overview.png", await doc.overview(names));
      pack.edits["overview.png"] = version;
      for (const name of names) doc.dirty.delete(name);
      setMessage(`Saved ${names.length} square${names.length === 1 ? "" : "s"}.`);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
      redraw();
    }
  }, [doc, pack, busy, redraw]);

  const revertSquare = async () => {
    const at = hover.current;
    if (!at) return;
    const sx = Math.floor(at.gx / pack.square), sy = Math.floor(at.gy / pack.square);
    const name = `${sx}_${sy}.png`;
    if (!pack.edits?.[name] && !doc.dirty.has(name)) { setMessage("That square has no edits."); return; }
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
    if (!window.confirm("Throw away every edit to this map and go back to how it was built? This can't be undone.")) return;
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
      const found = TOOLS.find((one) => one.key.toLowerCase() === key);
      if (found) choose(found.id);
      else if (key === "g") setGrid((on) => !on);
      else if (key === "[") setSize((n) => Math.max(1, n - 1));
      else if (key === "]") setSize((n) => Math.min(8, n + 1));
      else if (key === "escape") { selection.current = null; if (tool === "stamp") setTool(previous); redraw(); }
    };
    const up = (event: KeyboardEvent) => { if (event.key === " ") space.current = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  });

  // Don't lose work by closing the tab.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (doc.dirty.size) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [doc]);

  const unsaved = doc.dirty.size;
  const unsavedCount = () => doc.dirty.size;
  const cursor = space.current || drag.current?.kind === "pan" ? "grabbing" : tool === "pick" ? "copy" : "crosshair";

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#1b2540] text-white">
      <header className="flex flex-wrap items-center gap-2 border-b-2 border-black/40 bg-[#101a33] px-3 py-2">
        <Button onClick={() => { if (!unsaved || window.confirm("You have unsaved edits. Leave anyway?")) onExit(); }}>Back to the app</Button>
        {games.length > 1 && (
          <select aria-label="Game" value={pack.game} onChange={(event) => { if (!unsavedCount() || window.confirm("You have unsaved edits. Switch anyway?")) onGame(event.target.value); }}
            className="rounded-md border-2 border-white/30 bg-[#0f1730] px-1">
            {games.map((one) => <option key={one} value={one}>{one}</option>)}
          </select>
        )}
        <span className="mx-1 text-white/50">|</span>
        <div role="group" aria-label="Tools" className="flex flex-wrap gap-1">
          {TOOLS.filter((one) => one.id !== "stamp" || brush && brush.width * brush.height > 1).map((one) => (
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
        <Button onClick={revertSquare} disabled={busy} title="Take the edits off the square under the cursor">Revert square</Button>
        <Button onClick={revertEverything} disabled={busy}>Revert all</Button>
        <Button variant="primary" onClick={save} disabled={busy || !unsaved} title="Ctrl+S">
          {busy ? "Saving…" : unsaved ? `Save ${unsaved} square${unsaved === 1 ? "" : "s"}` : "Saved"}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-72 shrink-0 flex-col border-r-2 border-black/40 bg-[#101a33] max-md:hidden">
          <div className="flex items-center gap-2 border-b border-white/10 p-2">
            <span className="grid size-12 shrink-0 place-items-center rounded border-2 border-white/30 bg-[#0f1730]">
              {brush ? <BrushPreview stamp={brush} /> : <span className="text-xs text-white/50">none</span>}
            </span>
            <p className="text-sm text-white/70">
              {brush ? (brush.width * brush.height === 1 ? "Painting with this tile" : `Copied block, ${brush.width} × ${brush.height}`) : "Pick a tile below, or Alt-click one on the map"}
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
          {selection.current && tool === "select" && (
            <p className="absolute bottom-3 left-3 rounded-md bg-black/60 px-2 py-1 text-sm">Ctrl+C to copy the selection</p>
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
  const tile = stamp.tiles[0].width;
  useEffect(() => {
    const element = ref.current!;
    const target = small ? 24 : 44;
    const scale = Math.max(1, Math.floor(target / Math.max(stamp.width, stamp.height) / tile)) ;
    element.width = stamp.width * tile * scale;
    element.height = stamp.height * tile * scale;
    const context = element.getContext("2d")!;
    context.imageSmoothingEnabled = false;
    stamp.tiles.forEach((one, index) => context.drawImage(one, (index % stamp.width) * tile * scale, Math.floor(index / stamp.width) * tile * scale, tile * scale, tile * scale));
  }, [stamp, small, tile]);
  return <canvas ref={ref} style={{ imageRendering: "pixelated", maxWidth: small ? 24 : 44, maxHeight: small ? 24 : 44 }} />;
}
