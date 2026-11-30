import { useCallback, useRef, useState } from "react";
import { errorText, get } from "../api";
import type { Me } from "../types";
import { usePolling } from "./usePolling";

// How often to look for a partner joining, or the account changing in another tab.
const REFRESH_MS = 5000;

export function useAccount() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = useRef("");

  const refresh = useCallback(async () => {
    try {
      const next = await get<Me>("/api/me");
      const text = JSON.stringify(next);
      // Only update on a real change, so nothing re-renders needlessly.
      if (text !== shown.current) {
        shown.current = text;
        setMe(next);
      }
      setError(null);
    } catch (problem) {
      setError(errorText(problem));
    }
  }, []);

  usePolling(refresh, REFRESH_MS);
  return { me, error, refresh };
}
