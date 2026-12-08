// Pictures made of whole pixels (the icons, a shop's badge, a person's figure) as a few shapes and not a shape for every pixel. A 16 by 16 icon drawn with
// one `<rect>` for each pixel is a hundred elements of the page; drawn as one `<path>` for each colour it is four, and a map with a hundred buildings on it
// has ten thousand elements fewer for the browser to lay out and to style again each time the zoom changes.
import type { ReactNode } from "react";

/** One `<path>` for each colour of `pixels` ([column, row, colour]); a row of pixels of one colour is one stroke of the path. */
export function pixelPaths(pixels: readonly (readonly [number, number, string])[]): ReactNode[] {
  const byColour = new Map<string, [number, number][]>();
  for (const [x, y, colour] of pixels) byColour.set(colour, [...(byColour.get(colour) ?? []), [x, y]]);
  return [...byColour].map(([colour, cells]) => {
    cells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    let d = "";
    for (let i = 0; i < cells.length;) {
      const [x, y] = cells[i];
      let run = 1;
      while (i + run < cells.length && cells[i + run][1] === y && cells[i + run][0] === x + run) run++;
      d += `M${x} ${y}h${run}v1h-${run}z`;
      i += run;
    }
    return <path key={colour} fill={colour} d={d} />;
  });
}

/** The pixels of a picture drawn as rows of marks: `colours` says what each mark is (a mark it does not know, and ".", are empty). */
export function pixelsOfRows(rows: readonly string[], colours: Record<string, string>): [number, number, string][] {
  return rows.flatMap((row, y) => [...row].flatMap((mark, x) => (colours[mark] ? [[x, y, colours[mark]] as [number, number, string]] : [])));
}
