// A little person in whole pixels, for the people the map points out (a move tutor, the Move Relearner, the Move Deleter): a figure in their own colour of
// shirt, with a dark outline, so they read as someone standing on the map and not as one more marker.
import type { ReactNode } from "react";

/** Eleven rows of nine pixels: hair, face, shirt, hands, legs. h hair, s skin, k eye, b shirt, l trousers. */
const FIGURE = [
  "..hhhhh..",
  ".hhhhhhh.",
  ".hsssssh.",
  ".hskssks.",
  "..sssss..",
  ".bbbbbbb.",
  "bbbbbbbbb",
  "sbbbbbbbs",
  ".bbbbbbb.",
  "..ll.ll..",
  "..ll.ll..",
];
const INK = "#10182c";
const COLOURS: Record<string, string> = { h: "#5a3a26", s: "#f6cfa6", k: INK, l: "#2c3b6b" };
/** The shirt of each kind of person. */
const SHIRTS: Record<string, string> = { tutor: "#3f7ed8", relearner: "#e8a91c", deleter: "#d24b43" };

/** The cells of the outline: every empty cell next to a filled one (including diagonally, so the corners are round). */
function outline(): [number, number][] {
  const filled = (x: number, y: number) => FIGURE[y]?.[x] !== undefined && FIGURE[y][x] !== ".";
  const cells: [number, number][] = [];
  for (let y = -1; y <= FIGURE.length; y++) {
    for (let x = -1; x <= FIGURE[0].length; x++) {
      if (filled(x, y)) continue;
      if ([-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => (dx || dy) && filled(x + dx, y + dy)))) cells.push([x, y]);
    }
  }
  return cells;
}
const OUTLINE = outline();

/** One person: `kind` picks the colour of their shirt. */
export function PersonFigure({ kind, className = "size-6" }: { kind: string; className?: string }): ReactNode {
  const shirt = SHIRTS[kind] ?? "#7a8499";
  const pixels: ReactNode[] = [];
  FIGURE.forEach((row, y) => [...row].forEach((code, x) => {
    if (code !== ".") pixels.push(<rect key={`${x},${y}`} x={x} y={y} width="1" height="1" fill={code === "b" ? shirt : COLOURS[code]} />);
  }));
  return (
    <svg viewBox={`-1 -1 ${FIGURE[0].length + 2} ${FIGURE.length + 2}`} shapeRendering="crispEdges" aria-hidden className={`${className} drop-shadow-[0_2px_0_#10182c66]`}>
      {OUTLINE.map(([x, y]) => <rect key={`o${x},${y}`} x={x} y={y} width="1" height="1" fill={INK} />)}
      {pixels}
    </svg>
  );
}
