import { useEffect, useState } from "react";
import type { FolderSync } from "../hooks/useFolderSync";
import { setupSteps, type Step, type StepState } from "../lib/setup";
import type { TrackerState } from "../types";
import { Alert, Button, Card, LinkButton } from "./ui";

const LUA_DLLS =
  "https://github.com/TASEmulators/desmume/blob/master/desmume/src/frontend/windows/lua/lua.7z";

const MARKS: Record<StepState, { symbol: string; className: string; label: string }> = {
  done: { symbol: "✓", className: "bg-good/20 text-good", label: "Done" },
  current: { symbol: "", className: "border-2 border-accent animate-pulse", label: "In progress" },
  problem: { symbol: "!", className: "bg-warn/20 text-warn", label: "Needs attention" },
  upcoming: { symbol: "", className: "border-2 border-line", label: "Not started" },
};

function Checklist({ steps }: { steps: Pick<Step, "title" | "detail" | "state">[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((step) => {
        const mark = MARKS[step.state];
        return (
          <li key={step.title} className="flex gap-3">
            <span role="img" aria-label={mark.label}
              className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold ${mark.className}`}>
              {mark.symbol}
            </span>
            <div>
              <p className={`text-sm font-medium ${step.state === "upcoming" ? "text-muted" : ""}`}>
                {step.title}
              </p>
              {step.detail && <p className="mt-0.5 text-sm text-muted">{step.detail}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Lets the folder be dropped anywhere on the page while it is needed. */
function useFolderDrop(active: boolean, onDrop: (data: DataTransfer) => void) {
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

function DropZone({ dragging, onChoose }: { dragging: boolean; onChoose: () => void }) {
  return (
    <div className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-5 py-8 text-center transition-colors ${dragging ? "border-accent bg-accent/15" : "border-line bg-canvas/60"}`}>
      <p className="font-medium">
        {dragging ? "Drop it here" : "Drag your SoulLinkTracker folder here"}
      </p>
      <p className="mt-1 text-sm text-muted">or</p>
      <Button variant="primary" className="mt-3" onClick={onChoose}>Choose folder</Button>
      <p className="mt-6 text-sm text-muted">Don't have it yet?</p>
      <LinkButton className="mt-2" href="/download/SoulLinkTracker.zip" download>
        Download tracker folder
      </LinkButton>
      <p className="mt-2 text-xs text-muted">Extract the zip before you drop the folder.</p>
    </div>
  );
}

export function ConnectPanel({ sync, tracker }: {
  sync: FolderSync;
  tracker: TrackerState | null;
}) {
  const { folderState } = sync;
  const needsFolder = folderState === "none";
  const dragging = useFolderDrop(needsFolder, sync.drop);
  const steps = setupSteps({ folder: folderState, sync: sync.sync, game: tracker });

  // Wait for the first look at the folder, so the checklist doesn't just flash.
  if (folderState === "loading" || (folderState === "connected" && !sync.sync)) return null;

  if (steps.every((step) => step.state === "done")) {
    const trainer = tracker?.trainer;
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <p role="status" className="flex items-center gap-2 text-sm">
            <span className="size-2 rounded-full bg-good shadow-[0_0_8px] shadow-good" />
            Connected
            {trainer && <span className="text-muted">· Trainer {trainer.name} (ID {trainer.id})</span>}
          </p>
          <Button variant="ghost" className="py-1" onClick={sync.choose}>Change folder</Button>
        </div>
        {sync.error && <Alert>{sync.error}</Alert>}
      </>
    );
  }

  return (
    <Card className="p-5">
      <h3 className="font-semibold">Connect your game</h3>
      {sync.error && <div className="mt-3"><Alert>{sync.error}</Alert></div>}

      {folderState === "needs-permission" && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/50 bg-accent/10 p-4">
          <p className="text-sm">
            One click to resume. If your browser offers{" "}
            <strong>Allow on every visit</strong>, choose it to skip this next time.
          </p>
          <div className="flex gap-2">
            <Button variant="primary" onClick={sync.reconnect}>Reconnect</Button>
            <Button variant="ghost" onClick={sync.choose}>Use another folder</Button>
          </div>
        </div>
      )}

      <div className={`mt-4 grid gap-6 ${needsFolder ? "md:grid-cols-2" : ""}`}>
        <Checklist steps={[
          { title: "Signed in and in a run", detail: "", state: "done" },
          ...steps,
        ]} />
        {needsFolder && <DropZone dragging={dragging} onChoose={sync.choose} />}
      </div>

      <div className="mt-5 flex flex-wrap items-start justify-between gap-3 border-t border-line pt-4 text-sm text-muted">
        <details className="max-w-xl">
          <summary className="cursor-pointer hover:text-slate-100">Help with setup</summary>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5">
            <li>Download the tracker folder, then right-click the zip and choose Extract All.</li>
            <li>Connect the extracted folder here.</li>
            <li>
              In DeSmuME, load your save. Open Tools → Lua Scripting → New Lua Script Window,
              browse to <code>platinum_reader.lua</code> in that folder and click Run.
            </li>
            <li>
              If it says <code>lua51.dll</code> is missing, get{" "}
              <a className="text-accent underline" href={LUA_DLLS} target="_blank" rel="noreferrer">
                DeSmuME's lua.7z
              </a>{" "}
              and copy <code>lua51.dll</code> and <code>lua5.1.dll</code> for your version (x64 or
              win32) next to DeSmuME. Then restart it.
            </li>
          </ol>
        </details>
        {folderState === "connected" && (
          <div className="flex gap-2">
            <LinkButton variant="ghost" className="py-1" href="/download/SoulLinkTracker.zip" download>
              Download tracker folder
            </LinkButton>
            <Button variant="ghost" className="py-1" onClick={sync.choose}>Change folder</Button>
          </div>
        )}
      </div>
    </Card>
  );
}
