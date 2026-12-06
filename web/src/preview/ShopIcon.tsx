// The Poké Dollar, drawn in whole pixels like the rest of the game's lettering, on a blue disc: what marks a shop.

// A P with two bars through it, nine pixels across.
const POKE_DOLLAR = [
  ".#####...",
  ".##..##..",
  ".##..##..",
  "########.",
  ".#####...",
  "########.",
  ".##......",
  ".##......",
  ".##......",
];

export function ShopIcon({ className = "size-6" }: { className?: string }) {
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-[#2a6fdb] ${className}`}>
      <svg viewBox="0 0 9 9" shapeRendering="crispEdges" className="size-[58%] text-white">
        {POKE_DOLLAR.flatMap((row, y) => [...row].map((mark, x) => mark === "#" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="currentColor" /> : null))}
      </svg>
    </span>
  );
}
