import { useSyncExternalStore } from "react";

const query = window.matchMedia("(prefers-reduced-motion: reduce)");

function subscribe(onChange: () => void) {
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Whether the player's device asks for less movement. */
export const useReducedMotion = () => useSyncExternalStore(subscribe, () => query.matches);
