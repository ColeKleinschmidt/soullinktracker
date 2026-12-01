import { useRef, useState } from "react";
import { ApiError, errorText, get } from "../api";
import type { PartnerState, Reply, TrackerState } from "../types";
import { usePolling } from "./usePolling";

const REFRESH_MS = 1000;

// The partner's game changes no faster, and doesn't need to feel as immediate.
const PARTNER_REFRESH_MS = 2000;
// Signed out, no longer in this run, or the partner has left.
const ACCOUNT_CHANGED = [401, 404, 409];

type Shared = PartnerState & { message?: string };

/** A game as the server last saw it, kept up to date. */
function useServerGame<State extends Shared>(
  path: string, refreshMs: number, onAccountChanged: () => void) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<State | null>(null);

  usePolling(async () => {
    try {
      const since = current.current?.revision;
      const reply = await get<Reply<State>>(
        since ? `${path}?since=${encodeURIComponent(since)}` : path);
      const previous = current.current;
      setError(null);
      if (previous && !reply.pokemon && reply.status === previous.status
          && reply.message === previous.message) {
        return;
      }
      // Reuse the same list when unchanged, so the cards are not redrawn.
      const next = { ...reply, pokemon: reply.pokemon ?? previous?.pokemon ?? [] } as State;
      current.current = next;
      setState(next);
    } catch (problem) {
      if (problem instanceof ApiError && ACCOUNT_CHANGED.includes(problem.status)) {
        onAccountChanged();
      }
      setError(errorText(problem));
    }
  }, refreshMs);

  return { state, error };
}

/** The player's own game. */
export const useTracker = (onAccountChanged: () => void) =>
  useServerGame<TrackerState>("/api/state", REFRESH_MS, onAccountChanged);

/** The partner's game. Only fetched while it is on screen. */
export const usePartner = (onAccountChanged: () => void) =>
  useServerGame<PartnerState>("/api/partner/state", PARTNER_REFRESH_MS, onAccountChanged);
