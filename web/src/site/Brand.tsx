// The mark and name, which head the start page and the pages of setting up a run, so they look like one site (the owner, 2026-12-28).
import type { MouseEvent } from "react";

export const NAME = "The Nuzlocke Tracker";

/** The mark and name, a link to the start page. Already on the start page it only goes back to the top: a real load of "/" would show the loading screen and start the page over
 *  (the owner, 2026-12-28: pressing it on the main screen should not take you to the loading screen). A click with a modifier key still opens a new tab, as a link does. */
export function Brand() {
  const toTop = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // Any other page (about, privacy...) is left by the link itself.
    if (location.pathname !== "/") return;
    event.preventDefault();
    if (location.hash) history.replaceState(null, "", location.pathname);
    window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return <a className="lp-brand" href="/" onClick={toTop}><img src="/logo.svg" alt="" />{NAME}</a>;
}
