// The icon for a missed encounter: a red badge with a white cross, drawn in whole pixels (8 by 8, so it is crisp at 16 and 24 pixels).
const GRID = [
  "..rrrr..",
  ".rrrrrr.",
  "rrwrrwrr",
  "rrrwwrrr",
  "rrrwwrrr",
  "rrwrrwrr",
  ".rrrrrr.",
  "..rrrr..",
];

export function MissedIcon({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden className={`shrink-0 ${className}`}>
      {GRID.flatMap((row, y) => [...row].map((mark, x) => mark === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={mark === "w" ? "#fff" : "#cf4a42"} />))}
    </svg>
  );
}
