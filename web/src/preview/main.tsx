import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AdminDashboard } from "../admin/AdminDashboard";
import { MapEditor } from "../admin/MapEditor";
import { ConnectHelper } from "../site/ConnectHelper";
import { configureApi } from "./api";
import { usePreview } from "./parts";
import { PreviewApp } from "./PreviewApp";
import "./preview.css";

configureApi({ base: "/preview-api", kind: "preview" });

/** The settings' Run page in the preview: the helper's Connect screen, backed by the preview server's stand-ins (the script and folder way is the live site's). */
function RunPage() {
  const { state } = usePreview();
  const mine = state.players.mine;
  return (
    <ConnectHelper tracker={{ status: mine.status, message: mine.message ?? "", via: mine.via ?? null, trainer: mine.trainer ?? null }}
      anotherWay={<p className="text-muted">The script and folder way is on the live site.</p>} />
  );
}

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
  return <PreviewApp runPage={<RunPage />} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
