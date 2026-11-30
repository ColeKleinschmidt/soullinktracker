import { useRef, useState } from "react";
import { ApiError, errorText, get } from "../api";
import type { TrackerReply, TrackerState } from "../types";
import { usePolling } from "./usePolling";

const REFRESH_MS = 1000;

/** The player's own game as the server last saw it. */
export function useTracker(onAccountChanged: () => void) {
  const [state, setState] = useState<TrackerState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<TrackerState | null>(null);

  usePolling(async () => {
    try {
      const since = current.current?.revision;
      const reply = await get<TrackerReply>(
        since ? `/api/state?since=${encodeURIComponent(since)}` : "/api/state");
      const previous = current.current;
      setError(null);
      if (previous && !reply.pokemon && reply.status === previous.status
          && reply.message === previous.message) {
        return;
      }
      // Reuse the same list when unchanged, so the cards are not redrawn.
      const next = { ...reply, pokemon: reply.pokemon ?? previous?.pokemon ?? [] };
      current.current = next;
      setState(next);
    } catch (problem) {
      // Signed out, or no longer in this run.
      if (problem instanceof ApiError && (problem.status === 401 || problem.status === 409)) {
        onAccountChanged();
      }
      setError(errorText(problem));
    }
  }, REFRESH_MS);

  return { state, error };
}
