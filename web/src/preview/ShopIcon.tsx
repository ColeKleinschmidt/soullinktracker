// What marks a shop: a Poké Dollar on a small round blue badge with a white rim. Every shop (a Poké Mart, the department store, the
// herb shop) uses it. The glyph is a P whose stem is crossed by two bars, drawn with strokes so it stays clean at every size.

const GLYPH = "M3.2 1.6H5.4a1.8 1.8 0 0 1 0 3.6H3.2M3.2 1.6V8.8M1.4 6.2h5.2M1.4 7.6h5.2";

export function ShopIcon({ className = "size-5" }: { className?: string }) {
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full border-2 border-white ${className}`}
      style={{ background: "radial-gradient(circle at 35% 28%, #82bcff, #2f6fd4 60%, #2456ad)", boxShadow: "0 0 0 1px #10203a, 0 2px 0 1px #10203a55" }}>
      <svg viewBox="0 0 8 10" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="square" className="h-[74%]">
        <path d={GLYPH} />
      </svg>
    </span>
  );
}

/** The same badge on a canvas (the map editor), `size` pixels across, centred on (x, y). */
export function drawShopBadge(context: CanvasRenderingContext2D, x: number, y: number, size: number, lit = false) {
  const radius = size / 2;
  context.save();
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = lit ? "#ff7a7a" : "#2f6fd4";
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = "#fff";
  context.stroke();
  context.beginPath();
  context.arc(x, y, radius + 1, 0, Math.PI * 2);
  context.lineWidth = 1;
  context.strokeStyle = "#10203a";
  context.stroke();
  // The glyph lives in an 8 by 10 box; draw it centred and about two thirds of the badge tall.
  const scale = (size * 0.7) / 10;
  context.translate(x - 4 * scale, y - 5 * scale);
  context.scale(scale, scale);
  context.lineWidth = 1.5;
  context.lineCap = "square";
  context.strokeStyle = "#fff";
  context.stroke(new Path2D(GLYPH));
  context.restore();
}
