// The partner on the map: where their game says they are, gliding between the few samples a second the server has.
import { useEffect, useRef, useState } from "react";

/** How long a glide to the next sample takes: about the time between samples, so a walk looks continuous. */
const GLIDE_MS = 900;
/** A jump farther than this (a door, a warp, a fly) snaps instead of sweeping across the map. */
const SNAP_TILES = 24;

/** The spot to draw, moving toward `target` in tiles (so panning and zooming stay exact: they only change how tiles are
 *  drawn). Only this small component re-renders on each frame of a glide. */
function useGlide(target: [number, number]): [number, number] {
  const [shown, setShown] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    const from = current.current;
    const far = Math.hypot(target[0] - from[0], target[1] - from[1]) > SNAP_TILES;
    const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (far || still || (from[0] === target[0] && from[1] === target[1])) {
      current.current = target;
      setShown(target);
      return;
    }
    let frame = 0;
    const started = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / GLIDE_MS);
      const at: [number, number] = [from[0] + (target[0] - from[0]) * t, from[1] + (target[1] - from[1]) * t];
      current.current = at;
      setShown(at);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target[0], target[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return shown;
}

export function PartnerMarker({ name, avatar, place, target, view, size }: {
  name: string;
  avatar: string | null;
  place: string;
  /** Where they are, in the map's tiles. */
  target: [number, number];
  view: { zoom: number; x: number; y: number };
  size: { width: number; height: number };
}) {
  const at = useGlide(target);
  const x = view.x + (at[0] + 0.5) * view.zoom;
  const y = view.y + (at[1] + 0.5) * view.zoom;
  if (x < -20 || y < -20 || x > size.width + 20 || y > size.height + 20) return null;
  return (
    <div title={`${name} is at ${place}`} className="pointer-events-none absolute z-[8] -translate-x-1/2 -translate-y-1/2" style={{ left: x, top: y }}>
      <span className="absolute -inset-1.5 animate-ping rounded-full bg-[#ff5d8f]/50" />
      {avatar
        ? <img src={avatar} alt={name} className="relative size-8 rounded-full border-[3px] border-[#ff5d8f] bg-white shadow-[0_2px_0_#10182c80]" />
        : <span className="relative grid size-8 place-items-center rounded-full border-[3px] border-[#ff5d8f] bg-white font-bold shadow-[0_2px_0_#10182c80]">{name.slice(0, 1)}</span>}
    </div>
  );
}
