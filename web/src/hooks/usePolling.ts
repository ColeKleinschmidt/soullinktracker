import { useEffect, useRef } from "react";

/**
 * Runs `task` now and then again after each run finishes. Pauses while the page
 * is hidden, since nobody can see the result.
 */
export function usePolling(task: () => Promise<void>, delayMs: number) {
  const latest = useRef(task);
  latest.current = task;

  useEffect(() => {
    let timer: number | undefined;
    let running = false;
    let stopped = false;

    async function run() {
      window.clearTimeout(timer);
      if (running || stopped || document.hidden) return;
      running = true;
      try {
        await latest.current();
      } finally {
        running = false;
        if (!stopped) timer = window.setTimeout(run, delayMs);
      }
    }

    document.addEventListener("visibilitychange", run);
    void run();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [delayMs]);
}
