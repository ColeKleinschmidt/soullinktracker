import { useRef, useState } from "react";
import { ApiError, errorText, get, post } from "../api";
import type { Link } from "../types";
import { usePolling } from "./usePolling";

// How soon a link the partner makes or removes shows up here.
const REFRESH_MS = 3000;

/** The run's links, shared with the partner. */
export function useLinks(onAccountChanged: () => void) {
  const [links, setLinks] = useState<Link[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = useRef("");
  // Counts changes made here, so a slower, older reply can't undo one on screen.
  const generation = useRef(0);

  async function refresh() {
    const asked = generation.current;
    try {
      const reply = await get<{ links: Link[] }>("/api/links");
      if (asked !== generation.current) return;
      const text = JSON.stringify(reply.links);
      // Only update on a real change, so the cards are not redrawn.
      if (text !== shown.current) {
        shown.current = text;
        setLinks(reply.links);
      }
      setLoadError(null);
    } catch (problem) {
      if (problem instanceof ApiError && (problem.status === 401 || problem.status === 409)) {
        onAccountChanged();
      }
      setLoadError(errorText(problem));
    }
  }

  usePolling(refresh, REFRESH_MS);

  async function change(path: string, body: object) {
    setBusy(true);
    setActionError(null);
    try {
      await post(path, body);
    } catch (problem) {
      setActionError(errorText(problem));
    }
    generation.current += 1;
    await refresh();
    setBusy(false);
  }

  return {
    links,
    busy,
    error: actionError ?? loadError,
    link: (mine: string, theirs: string) => change("/api/links", { mine, theirs }),
    unlink: (id: string) => change("/api/links/remove", { id }),
  };
}

export type LinkControls = ReturnType<typeof useLinks>;
