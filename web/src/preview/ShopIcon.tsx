// What marks a shop: a Poké Dollar, drawn in whole pixels, white on the same two-band blue as the game's menu slots, in a rounded badge
// with a dark outline, a light inner edge and a flat drop underneath. Every shop (a Poké Mart, the department store, the herb shop) uses it.

// A P with two bars through its stem, eight pixels across, nine high.
export const POKE_DOLLAR = [
  ".#####..",
  ".##..##.",
  ".##..##.",
  "########",
  ".#####..",
  "########",
  ".##.....",
  ".##.....",
  ".##.....",
];

export function ShopIcon({ className = "size-6" }: { className?: string }) {
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-[28%] border-2 border-[#10203a] ${className}`}
      style={{ background: "linear-gradient(#55abe6 0 48%, #3f8fd6 48% 100%)", boxShadow: "inset 0 0 0 1px #b6e2ff, 0 2px 0 #10203a66" }}>
      <svg viewBox="0 0 8 9" shapeRendering="crispEdges" className="h-[62%] drop-shadow-[0_1px_0_#10203a]">
        {POKE_DOLLAR.flatMap((row, y) => [...row].map((mark, x) => mark === "#" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#fff" /> : null))}
      </svg>
    </span>
  );
}

/** The same badge on a canvas (the map editor), `size` pixels across, centred on (x, y). */
export function drawShopBadge(context: CanvasRenderingContext2D, x: number, y: number, size: number, lit = false) {
  const left = x - size / 2, top = y - size / 2, radius = size * 0.28;
  context.save();
  context.beginPath();
  context.roundRect(left, top, size, size, radius);
  context.fillStyle = lit ? "#ff7a7a" : "#3f8fd6";
  context.fill();
  context.beginPath();
  context.roundRect(left, top, size, size / 2, [radius, radius, 0, 0]);
  context.fillStyle = lit ? "#ff9a9a" : "#55abe6";
  context.fill();
  context.beginPath();
  context.roundRect(left, top, size, size, radius);
  context.lineWidth = 2;
  context.strokeStyle = "#10203a";
  context.stroke();
  const pixel = Math.max(1, Math.floor(size * 0.62 / 9));
  const gx = Math.round(x - (8 * pixel) / 2), gy = Math.round(y - (9 * pixel) / 2);
  context.fillStyle = "#fff";
  POKE_DOLLAR.forEach((row, dy) => [...row].forEach((mark, dx) => { if (mark === "#") context.fillRect(gx + dx * pixel, gy + dy * pixel, pixel, pixel); }));
  context.restore();
}
