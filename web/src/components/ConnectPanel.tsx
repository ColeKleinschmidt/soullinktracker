import { useEffect, useState } from "react";
import type { FolderSync } from "../hooks/useFolderSync";
import { setupSteps } from "../lib/setup";
import type { TrackerState } from "../types";
import { SetupGuide } from "./SetupGuide";
import { Alert, Button, Card } from "./ui";

/** Lets the folder be dropped anywhere on the page while it is needed. */
export function useFolderDrop(active: boolean, onDrop: (data: DataTransfer) => void) {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!active) return;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false); // left the window
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      onDrop(event.dataTransfer!);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      setDragging(false);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [active, onDrop]);
  return dragging;
}

export function ConnectPanel({ sync, tracker }: {
  sync: FolderSync;
  tracker: TrackerState | null;
}) {
  const { folderState } = sync;
  const needsFolder = folderState === "none";
  const dragging = useFolderDrop(needsFolder, sync.drop);
  // Reading the instructions again once everything already works.
  const [reviewing, setReviewing] = useState(false);
  const steps = setupSteps({ folder: folderState, sync: sync.sync, game: tracker });

  // Wait for the first look at the folder, so the checklist doesn't just flash.
  if (folderState === "loading" || (folderState === "connected" && !sync.sync)) return null;

  const connected = steps.every((step) => step.state === "done");
  const trainer = tracker?.trainer;

  return (
    <>
      {connected && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <p role="status" className="flex items-center gap-2 text-sm">
            <span className="size-2 rounded-full bg-good shadow-[0_0_8px] shadow-good" />
            Connected
            {trainer && <span className="text-muted">· Trainer {trainer.name} (ID {trainer.id})</span>}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" className="py-1" aria-expanded={reviewing}
              onClick={() => setReviewing(!reviewing)}>
              {reviewing ? "Hide instructions" : "Setup instructions"}
            </Button>
            <Button variant="ghost" className="py-1" onClick={sync.choose}>Change folder</Button>
          </div>
        </div>
      )}
      {connected && sync.error && <Alert>{sync.error}</Alert>}
      {(!connected || reviewing) && (
        <Card className="p-5">
          <h3 className="mb-1 font-semibold">Set up your game</h3>
          {!connected && sync.error && <div className="my-3"><Alert>{sync.error}</Alert></div>}
          <SetupGuide sync={sync} steps={steps} dragging={dragging} showAll={reviewing} />
        </Card>
      )}
    </>
  );
}
