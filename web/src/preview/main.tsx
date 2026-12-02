import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AdminDashboard } from "../admin/AdminDashboard";
import { MapEditor } from "../admin/MapEditor";
import { configureApi } from "./api";
import { PreviewApp } from "./PreviewApp";
import "./preview.css";

configureApi({ base: "/preview-api", kind: "preview" });

/** The design preview, and at #admin and #editor the admin pages, which here have no sign-in to pass. */
function Root() {
  const [page, setPage] = useState(location.hash);
  useEffect(() => {
    const change = () => setPage(location.hash);
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  if (page === "#editor") return <MapEditor onExit={() => { location.hash = "#admin"; }} />;
  if (page === "#admin") return <AdminDashboard onEditor={() => { location.hash = "#editor"; }} onExit={() => { location.hash = ""; }} />;
  // Nothing in the preview links to the admin pages: open them by their address.
  return <PreviewApp />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
