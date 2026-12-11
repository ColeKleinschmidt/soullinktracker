import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AdminDashboard } from "../admin/AdminDashboard";
import { MapEditor } from "../admin/MapEditor";
import { EmulatorPanel } from "../emulator/EmulatorPanel";
import { ConnectHelper } from "../site/ConnectHelper";
import { PlayCard } from "../site/PlayCard";
import { configureApi } from "./api";
import { usePreview } from "./parts";
import { PreviewApp } from "./PreviewApp";
import "./preview.css";

configureApi({ base: "/preview-api", kind: "preview" });

/** The settings' Run page in the preview: the helper's Connect screen, backed by the preview server's stand-ins (the script and folder way is the live site's). */
function RunPage() {
  const { state } = usePreview();
  const mine = state.players.mine;
  const tracker = { status: mine.status, message: mine.message ?? "", via: mine.via ?? null, trainer: mine.trainer ?? null };
  return (
    <div className="space-y-3">
      <PlayCard tracker={tracker} />
      <details className="rounded-xl border-2 border-line bg-white/70 px-3 py-2" open={tracker.via === "helper"}>
        <summary className="cursor-pointer">Playing in DeSmuME on your computer instead</summary>
        <div className="mt-3"><ConnectHelper tracker={tracker} anotherWay={<p className="text-muted">The script and folder way is on the live site.</p>} /></div>
      </details>
    </div>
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
  // The game player runs here without a run to follow it (player null): the design preview has no sign-in.
  return <PreviewApp runPage={<RunPage />} emulator={(visible, partner, where) => <EmulatorPanel player={new URLSearchParams(location.search).get("player")} visible={visible} partner={partner} where={where} />} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
