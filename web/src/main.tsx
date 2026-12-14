import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./preview/preview.css";
import { configureApi } from "./preview/api";
import { LAST_GAME, preloadMap } from "./preview/mapPack";
import { RETURNING, SiteApp } from "./site/SiteApp";
import { legalPageFor } from "./site/legal";

// Privacy, terms and credits: their own pages, with no sign-in and none of the app's early loading.
const LegalPages = lazy(() => import("./site/LegalPages"));
const legalPage = legalPageFor(location.pathname);

// Keeps the Pokémon and item pictures in the browser (public/sw.js). Not in development, where a kept file would hide a change.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => undefined); });
}

// A returning player's game map starts coming now, before the page has drawn anything: the run's cards (the level cap, the next key trainer) are made from it, and it should not have to
// wait for the run's own answer to say which game it is. (The kept game id is the one last seen; none kept, nothing is started, and the page asks when it knows.)
try {
  if (!legalPage && localStorage.getItem(RETURNING)) {
    configureApi({ base: "/api", kind: "live" });
    preloadMap(localStorage.getItem(LAST_GAME) ?? "");
  }
} catch { /* storage not allowed: the page asks for the map when it needs it */ }

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {legalPage ? <Suspense fallback={null}><LegalPages page={legalPage} /></Suspense> : <SiteApp />}
  </StrictMode>,
);
