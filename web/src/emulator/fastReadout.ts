// The speed Fast Forward is really running at, for the button that shows it ("Fast 400%"). The worker reports the game's frames a second twice a second; this keeps the speed
// to the nearest 10 percent and tells the readout only when that changes, so the panel is not drawn again twice a second for it (see speedPercent).
import { speedPercent } from "./speed";

let percent = 0;
const listeners = new Set<() => void>();

export const fastReadout = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  /** The speed as a percentage of the game's own, 0 when it is not known (Fast Forward is off, or has only just been turned on). */
  get(): number {
    return percent;
  },
  /** The frames a second the game last ran at; null forgets the speed (Fast Forward was turned off). */
  report(fps: number | null) {
    const next = fps === null ? 0 : speedPercent(fps);
    if (next === percent) return;
    percent = next;
    listeners.forEach((listener) => listener());
  },
};
