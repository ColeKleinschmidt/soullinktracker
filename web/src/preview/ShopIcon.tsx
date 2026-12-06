// What marks a shop: a Poké Dollar on a small round blue badge, drawn in whole pixels like the rest of the game's menus (10 by 10, shown at
// 20 px or 30 px so every pixel is a whole number of screen pixels). Every shop (a Poké Mart, the department store, the herb shop) uses it.

// The ball: k outline, l light, b blue, d shade.
const BALL = [
  "..kkkkkk..",
  ".kllbbbbk.",
  "kllbbbbbbk",
  "klbbbbbbbk",
  "kbbbbbbbbk",
  "kbbbbbbbbk",
  "kbbbbbbbdk",
  "kbbbbbbddk",
  ".kbbbbddk.",
  "..kkkkkk..",
];
const COLOURS: Record<string, string> = { k: "#10203a", l: "#8cc4ff", b: "#3b82e0", d: "#2456ad", w: "#ffffff" };
// A P whose stem is crossed by two bars, five pixels across and seven high, put at column 3, row 2.
const GLYPH = [".###.", ".#..#", ".#..#", ".###.", "#####", ".#...", "#####"];

/** Every pixel of the badge: its row, column and colour. */
export const SHOP_PIXELS: [number, number, string][] = (() => {
  const grid = BALL.map((row) => [...row]);
  GLYPH.forEach((row, y) => [...row].forEach((mark, x) => { if (mark === "#") grid[y + 2][x + 3] = "w"; }));
  return grid.flatMap((row, y) => row.flatMap((mark, x) => (mark === "." ? [] : [[x, y, COLOURS[mark]] as [number, number, string]])));
})();

export function ShopIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 10 10" shapeRendering="crispEdges" aria-hidden className={`shrink-0 ${className}`}>
      {SHOP_PIXELS.map(([x, y, fill]) => <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={fill} />)}
    </svg>
  );
}

/** The same badge on a canvas (the map editor), about `size` pixels across, centred on (x, y). */
export function drawShopBadge(context: CanvasRenderingContext2D, x: number, y: number, size: number, lit = false) {
  const pixel = Math.max(1, Math.round(size / 10));
  const left = Math.round(x - 5 * pixel), top = Math.round(y - 5 * pixel);
  if (lit) {
    context.fillStyle = "#ff7a7a";
    context.fillRect(left - pixel, top + pixel, 12 * pixel, 8 * pixel);
    context.fillRect(left + pixel, top - pixel, 8 * pixel, 12 * pixel);
  }
  for (const [px, py, fill] of SHOP_PIXELS) {
    context.fillStyle = fill;
    context.fillRect(left + px * pixel, top + py * pixel, pixel, pixel);
  }
}
