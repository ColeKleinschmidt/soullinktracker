// A piece of state a screen remembers, so leaving it and coming back (or reloading) finds it as it was left.
import { useCallback, useState } from "react";

const PREFIX = "soullink.remember.";

/** Like useState, but kept in the browser. `allowed` says which saved values are still good (a tab that no longer exists is ignored). */
export function useRemembered<T extends string>(name: string, initial: T, allowed: readonly T[]): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(PREFIX + name) as T | null;
      return saved && allowed.includes(saved) ? saved : initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback((next: T) => {
    setValue(next);
    try { localStorage.setItem(PREFIX + name, next); } catch { /* private mode: it just isn't remembered */ }
  }, [name]);
  return [value, set];
}
