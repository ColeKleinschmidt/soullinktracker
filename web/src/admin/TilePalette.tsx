// Every repeated tile of the game, most common first, to paint with. Only the rows on screen are
// drawn, so thousands of tiles scroll as easily as a few.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MapPack } from "../preview/mapPack";
import { pictureUrl } from "../preview/mapPack";

const SCALE = 3;
const GAP = 2;

export function TilePalette({ pack, selected, onPick }: {
  pack: MapPack;
  selected: number | null;
  onPick: (index: number, tile: HTMLCanvasElement) => void;
}) {
  const info = pack.tileset!;
  const cell = info.tile * SCALE + GAP;
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [atlas, setAtlas] = useState<HTMLImageElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [top, setTop] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const image = new Image();
    image.src = pictureUrl(pack, "tileset.png");
    image.decode().then(() => setAtlas(image), () => setAtlas(null));
  }, [pack]);

  useLayoutEffect(() => {
    const element = scroller.current!;
    const watcher = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);

  const columns = Math.max(1, Math.floor(size.width / cell));
  const rows = Math.ceil(info.count / columns);

  // Draw just what is in view.
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || !atlas || !size.width) return;
    element.width = size.width;
    element.height = size.height;
    const context = element.getContext("2d")!;
    context.imageSmoothingEnabled = false;
    const first = Math.floor(top / cell);
    const last = Math.min(rows, first + Math.ceil(size.height / cell) + 1);
    for (let row = first; row < last; row++) {
      for (let column = 0; column < columns; column++) {
        const index = row * columns + column;
        if (index >= info.count) break;
        const x = column * cell, y = row * cell - top;
        context.drawImage(atlas, (index % info.columns) * info.tile, Math.floor(index / info.columns) * info.tile,
          info.tile, info.tile, x, y, info.tile * SCALE, info.tile * SCALE);
        if (index === selected) {
          context.strokeStyle = "#ffcc33";
          context.lineWidth = 2;
          context.strokeRect(x - 1, y - 1, info.tile * SCALE + 2, info.tile * SCALE + 2);
        }
      }
    }
  }, [atlas, size, top, columns, rows, cell, info, selected]);

  const indexAt = (event: React.PointerEvent) => {
    const box = scroller.current!.getBoundingClientRect();
    const column = Math.floor((event.clientX - box.left) / cell);
    const row = Math.floor((event.clientY - box.top + scroller.current!.scrollTop) / cell);
    const index = row * columns + column;
    return column < columns && index >= 0 && index < info.count ? index : null;
  };

  const pick = (index: number) => {
    if (!atlas) return;
    const tile = document.createElement("canvas");
    tile.width = tile.height = info.tile;
    tile.getContext("2d")!.drawImage(atlas, (index % info.columns) * info.tile, Math.floor(index / info.columns) * info.tile,
      info.tile, info.tile, 0, 0, info.tile, info.tile);
    onPick(index, tile);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <p className="px-2 py-1 text-sm text-white/70">
        {hover === null ? `${info.count.toLocaleString()} tiles, most used first` : `Tile ${hover + 1} of ${info.count.toLocaleString()}`}
      </p>
      <div ref={scroller} onScroll={(event) => setTop(event.currentTarget.scrollTop)}
        className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-[#0f1730]">
        <div style={{ height: rows * cell }} />
        <canvas ref={canvas} aria-label="Tile palette" style={{ position: "absolute", top, left: 0, width: size.width, height: size.height, cursor: "pointer" }}
          onPointerMove={(event) => setHover(indexAt(event))} onPointerLeave={() => setHover(null)}
          onClick={(event) => { const index = indexAt(event as unknown as React.PointerEvent); if (index !== null) pick(index); }} />
      </div>
    </div>
  );
}
