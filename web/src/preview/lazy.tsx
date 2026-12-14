// A long list that is all there but not all drawn at once (the owner, 2026-12-14: "make the pokedex and moves tabs render faster ... do not compromise quality"). Every item of the list is in
// the page from the start, holding its place, so the list is the right length, scrolls true and nothing is out of order; what is inside an item is drawn when the item comes near the window,
// and anything not drawn by then is drawn in the browser's idle time, a few at a time, from the top. Once drawn, an item stays drawn: scrolling back finds it as it was, and the page's own
// search for a word finds everything once the list has filled in (a second or so).
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { whenNear } from "./near";

const waiting = new Set<() => void>();
let scheduled = false;
/** How many are drawn in each idle slice: a few milliseconds of work, drawn together. */
const SLICE = 14;

function fill() {
  scheduled = false;
  let drawn = 0;
  for (const draw of waiting) {
    waiting.delete(draw);
    draw();
    if (++drawn >= SLICE) break;
  }
  if (waiting.size) schedule();
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  if (typeof requestIdleCallback === "function") requestIdleCallback(fill, { timeout: 600 });
  else setTimeout(fill, 50);
}

/** A `li` that draws `children` when it is near the window. `height` is what it holds in the meantime (the same as the real one, so nothing moves when it is drawn). */
export function LazyItem({ height, className, style, children }: { height: string; className?: string; style?: CSSProperties; children: ReactNode }) {
  const element = useRef<HTMLLIElement>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const box = element.current;
    if (drawn || !box) return;
    const draw = () => setDrawn(true);
    const stop = whenNear(box, draw, 900);
    waiting.add(draw);
    schedule();
    return () => { stop(); waiting.delete(draw); };
  }, [drawn]);
  return <li ref={element} className={className} style={drawn ? style : { ...style, minHeight: height }}>{drawn ? children : null}</li>;
}
