// "When this box comes near the window": one watcher for each distance, shared by everything that asks (a long list's rows, a Pokémon's picture), so a thousand boxes are a thousand
// entries in a map and not a thousand observers.
const watchers = new Map<number, { observer: IntersectionObserver; waiting: Map<Element, () => void> }>();

/** Calls `then` once, the first time `element` is within `margin` pixels (above or below) of the window; the returned function stops watching. Without the browser's observer it is called at once. */
export function whenNear(element: Element, then: () => void, margin = 700): () => void {
  if (typeof IntersectionObserver === "undefined") {
    then();
    return () => undefined;
  }
  let watcher = watchers.get(margin);
  if (!watcher) {
    const waiting = new Map<Element, () => void>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const callback = waiting.get(entry.target);
        waiting.delete(entry.target);
        observer.unobserve(entry.target);
        callback?.();
      }
    }, { rootMargin: `${margin}px 0px` });
    watcher = { observer, waiting };
    watchers.set(margin, watcher);
  }
  const { observer, waiting } = watcher;
  waiting.set(element, then);
  observer.observe(element);
  return () => { waiting.delete(element); observer.unobserve(element); };
}
