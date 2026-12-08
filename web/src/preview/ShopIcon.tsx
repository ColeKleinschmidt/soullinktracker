// What marks a shop: a Poké Dollar on a small round blue ball, drawn in whole pixels like the rest of the game's menus (10 by 10, shown at
// 20 px or 30 px so every pixel is a whole number of screen pixels). The Poké Dollar is a P whose stem is crossed by two bars, four pixels
// across and six high, and sits exactly in the middle of the ball. Every shop (a Poké Mart, the department store, the herb shop) uses it.

import { pixelPaths } from "./pixelPaths";

const SIZE = 10;
const COLOURS: Record<string, string> = { k: "#10203a", l: "#8cc4ff", b: "#3b82e0", d: "#2456ad", w: "#ffffff" };
const GLYPH = ["###.", "#..#", "####", "#...", "####", "#..."];

/** The ball: a true pixel circle (rows 6, 8, 10, 10, 10, 10, 10, 10, 8, 6 pixels wide) with an outline (k), the blue (b), a small light spot (l) and a shade (d). */
const BALL = [
  "..kkkkkk..",
  ".kklbbbkk.",
  "kklbbbbbkk",
  "kbbbbbbbbk",
  "kbbbbbbbbk",
  "kbbbbbbbbk",
  "kbbbbbbbdk",
  "kkbbbbbdkk",
  ".kkbbbbkk.",
  "..kkkkkk..",
];
function ball(): string[][] {
  return BALL.map((row) => [...row]);
}

/** Every pixel of the badge: its column, row and colour. */
export const SHOP_PIXELS: [number, number, string][] = (() => {
  const grid = ball();
  const top = (SIZE - GLYPH.length) / 2, left = (SIZE - GLYPH[0].length) / 2;
  GLYPH.forEach((row, y) => [...row].forEach((mark, x) => { if (mark === "#") grid[top + y][left + x] = "w"; }));
  return grid.flatMap((row, y) => row.flatMap((mark, x) => (mark === "." ? [] : [[x, y, COLOURS[mark]] as [number, number, string]])));
})();

/** The badge's shapes, made once: a path for each colour, not a rect for each pixel. */
const SHAPES = pixelPaths(SHOP_PIXELS);

export function ShopIcon({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} shapeRendering="crispEdges" aria-hidden className={`shrink-0 ${className}`}>
      {SHAPES}
    </svg>
  );
}

/** The same badge on a canvas (the map editor), about `size` pixels across, centred on (x, y). */
export function drawShopBadge(context: CanvasRenderingContext2D, x: number, y: number, size: number, lit = false) {
  const pixel = Math.max(1, Math.round(size / SIZE));
  const left = Math.round(x - (SIZE / 2) * pixel), top = Math.round(y - (SIZE / 2) * pixel);
  if (lit) {
    context.fillStyle = "#ff7a7a";
    context.fillRect(left - pixel, top + pixel, (SIZE + 2) * pixel, (SIZE - 2) * pixel);
    context.fillRect(left + pixel, top - pixel, (SIZE - 2) * pixel, (SIZE + 2) * pixel);
  }
  for (const [px, py, fill] of SHOP_PIXELS) {
    context.fillStyle = fill;
    context.fillRect(left + px * pixel, top + py * pixel, pixel, pixel);
  }
}
