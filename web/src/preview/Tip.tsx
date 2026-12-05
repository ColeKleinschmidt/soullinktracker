// A word that shows more when the pointer rests on it (or it is focused): a small card that never leaves the screen.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { emuRight } from "./emu";

/** `children` get a dotted underline; `tip` is what appears beside them. The card is fixed, so no scrolling box clips it,
    and it is moved to stay inside the window (and out of the space DeSmuME mode keeps for the emulator). */
export function Tip({ tip, children }: { tip: ReactNode; children: ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !anchor.current || !card.current) { setSpot(null); return; }
    const near = anchor.current.getBoundingClientRect();
    const size = card.current.getBoundingClientRect();
    const room = window.innerWidth - emuRight();
    const below = near.bottom + 6;
    setSpot({
      left: Math.max(8, Math.min(near.left, room - size.width - 8)),
      top: below + size.height > window.innerHeight - 8 ? Math.max(8, near.top - size.height - 6) : below,
    });
  }, [open]);
  const show = () => setOpen(true);
  const hide = () => setOpen(false);
  return (
    <span ref={anchor} tabIndex={0} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
      className="cursor-help rounded-sm border-b-2 border-dotted border-current outline-offset-2">
      {children}
      {open && (
        <span ref={card} role="tooltip" style={{ left: spot?.left ?? 0, top: spot?.top ?? 0, visibility: spot ? "visible" : "hidden" }}
          className="pointer-events-none fixed z-[100] block max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border-2 border-ink bg-white p-2 text-left text-base font-normal text-ink shadow-[0_5px_0_#10182c40,0_10px_24px_#10182c40]">
          {tip}
        </span>
      )}
    </span>
  );
}
