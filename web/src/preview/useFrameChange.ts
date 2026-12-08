// Changes to a view that come faster than the screen can show them (a mouse sends a thousand moves a second, a wheel a burst of turns, a finger two moves for each
// frame) are gathered and made together, once for each frame, so the page is built and drawn once for each frame at most.
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";

/** A function that takes a change (the view as it is now, to the view it should be) and makes it, with every other change made before the next frame, at that frame. */
export function useFrameChange<T extends object>(set: Dispatch<SetStateAction<T | null>>): (how: (now: T) => T) => void {
  const queued = useRef<((now: T) => T)[]>([]);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  return useCallback((how) => {
    queued.current.push(how);
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const todo = queued.current;
      queued.current = [];
      set((now) => (now ? todo.reduce((view, next) => next(view), now) : now));
    });
  }, [set]);
}
