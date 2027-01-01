// The screens' tabs: a tab's picture sways (`tab-sway` in preview.css) for as long as the pointer or the keyboard is on the tab. When it leaves, the swing is
// let to reach upright (the next half turn of the sway) and only then stopped, so the picture never halts in the middle of a swing: the owner could tell when a
// CSS hover rule ended it ("you can tell when they stop"). It is a few timers and attributes on the tabs, nothing that runs every frame.

const TABS = 'nav[aria-label="Screens"] .menu-tile';
/** A tab that has been let go and is swinging on to upright: the timer that will stop it. */
const finishing = new WeakMap<Element, number>();

const tabOf = (node: EventTarget | null): HTMLElement | null => (node instanceof Element ? node.closest<HTMLElement>(TABS) : null);

function start(tab: HTMLElement): void {
  window.clearTimeout(finishing.get(tab));
  finishing.delete(tab);
  tab.setAttribute("data-wiggle", "");
}

function stop(tab: HTMLElement): void {
  if (!tab.hasAttribute("data-wiggle") || finishing.has(tab)) return;
  const swing = tab.querySelector(":scope > span.grid > :is(img, svg)")?.getAnimations().find((one) => (one as CSSAnimation).animationName === "tab-sway");
  const timing = swing?.effect?.getComputedTiming();
  // Not swinging (motion is off, or it has not started): nothing to finish.
  if (!timing || timing.progress == null || !timing.duration) {
    tab.removeAttribute("data-wiggle");
    return;
  }
  // The sway is upright at the start, halfway and the end of each turn.
  const upright = timing.progress < 0.5 ? 0.5 : 1;
  const wait = (upright - timing.progress) * Number(timing.duration);
  finishing.set(tab, window.setTimeout(() => {
    finishing.delete(tab);
    tab.removeAttribute("data-wiggle");
  }, wait));
}

/** Starts watching the screens' tabs; returns what stops it. */
export function watchTabs(): () => void {
  const over = (event: PointerEvent) => {
    const tab = tabOf(event.target);
    if (tab) start(tab);
  };
  const out = (event: PointerEvent) => {
    const tab = tabOf(event.target);
    // Moving from one part of the tab to another is not leaving it, and a tab the keyboard is on keeps swaying.
    if (tab && !(event.relatedTarget instanceof Node && tab.contains(event.relatedTarget)) && !tab.matches(":focus-visible")) stop(tab);
  };
  const focused = (event: FocusEvent) => {
    const tab = tabOf(event.target);
    if (tab?.matches(":focus-visible")) start(tab);
  };
  const blurred = (event: FocusEvent) => {
    const tab = tabOf(event.target);
    if (tab && !tab.matches(":hover")) stop(tab);
  };
  const options = { capture: true, passive: true } as const;
  document.addEventListener("pointerover", over, options);
  document.addEventListener("pointerout", out, options);
  document.addEventListener("focusin", focused, options);
  document.addEventListener("focusout", blurred, options);
  return () => {
    document.removeEventListener("pointerover", over, options);
    document.removeEventListener("pointerout", out, options);
    document.removeEventListener("focusin", focused, options);
    document.removeEventListener("focusout", blurred, options);
  };
}
