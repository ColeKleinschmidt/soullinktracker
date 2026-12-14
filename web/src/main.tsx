import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./preview/preview.css";
import { SiteApp } from "./site/SiteApp";

// Keeps the Pokémon and item pictures in the browser (public/sw.js). Not in development, where a kept file would hide a change.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => undefined); });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SiteApp />
  </StrictMode>,
);
