// The grip on the column's left edge: drag it to make the game bigger or smaller (the owner, 2026-12-14). No words: a slim bar with dots on the edge, the pointer changes over it, it can be
// moved with the arrow keys, and a double click gives the choosing back to the page. While it is dragged only the column and the game change (straight on the page, not through the
// app's state); the tabs beside it take their new room once it is let go, so they are not laid out again at every step.
import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { DOCK_EXTRA_PX, DOCK_MIN_PIXELS } from "./emu";

const KEY_STEP_PX = 16;
const GRIP_WIDTH_PX = 14;

export function DockGrip({ pixels, most, top, height, onChange, onReset }: {
  /** The picture's width in the column now, and the most it may be. */
  pixels: number;
  most: number;
  /** Where the grip is: the column's top, and as tall as the game's panel. */
  top: number;
  height: number;
  /** The drag is over (or a key moved it), at this width; and the player gave the choosing back. */
  onChange: (pixels: number) => void;
  onReset: () => void;
}) {
  const grip = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startX: number; startPixels: number; latest: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const clamp = (value: number) => Math.round(Math.min(most, Math.max(DOCK_MIN_PIXELS, value)));
  /** The column and the grip at this picture width, straight on the page. */
  const show = (width: number) => {
    document.querySelector<HTMLElement>(".emu-dock")?.style.setProperty("--dock-width", `${width + DOCK_EXTRA_PX}px`);
    if (grip.current) grip.current.style.right = `${width + DOCK_EXTRA_PX - GRIP_WIDTH_PX / 2}px`;
  };

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startPixels: pixels, latest: pixels };
    setDragging(true);
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const now = drag.current;
    if (!now) return;
    // Dragged to the left the column is wider.
    now.latest = clamp(now.startPixels + (now.startX - event.clientX));
    show(now.latest);
  };
  const up = () => {
    const now = drag.current;
    drag.current = null;
    setDragging(false);
    if (now && now.latest !== pixels) onChange(now.latest);
  };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") onChange(clamp(pixels + KEY_STEP_PX));
    else if (event.key === "ArrowRight") onChange(clamp(pixels - KEY_STEP_PX));
    else if (event.key === "Home") onReset();
    else return;
    event.preventDefault();
  };

  return (
    <div ref={grip} role="separator" aria-orientation="vertical" aria-label="Resize the game" aria-valuemin={DOCK_MIN_PIXELS} aria-valuemax={Math.round(most)} aria-valuenow={pixels}
      tabIndex={0} data-dragging={dragging || undefined} className="emu-grip" style={{ top, height, right: pixels + DOCK_EXTRA_PX - GRIP_WIDTH_PX / 2, width: GRIP_WIDTH_PX }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={onReset} onKeyDown={key} />
  );
}
