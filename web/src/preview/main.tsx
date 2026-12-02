import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { configureApi } from "./api";
import { useEffect, useState } from "react";
import { MapEditor } from "../admin/MapEditor";
import { PreviewApp } from "./PreviewApp";
import "./preview.css";

configureApi({ base: "/preview-api", kind: "preview" });

/** The design preview, and at #editor the map editor, which here has no sign-in to pass. */
function Root() {
  const [editing, setEditing] = useState(location.hash === "#editor");
  useEffect(() => {
    const change = () => setEditing(location.hash === "#editor");
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  return editing ? <MapEditor onExit={() => { location.hash = ""; }} /> : <PreviewApp onEditor={() => { location.hash = "#editor"; }} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
