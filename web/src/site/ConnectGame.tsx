// Getting a game connected, as three small steps that tick themselves off.
// Only the step you are on is open, so there is always one thing to do.
import { useState, type ReactNode } from "react";
import { useFolderDrop } from "../components/ConnectPanel";
import type { FolderSync } from "../hooks/useFolderSync";
import { setupSteps, type Step, type StepState } from "../lib/setup";
import { NavIcon } from "../preview/NavIcon";
import { Button } from "../preview/parts";
import type { TrackerState } from "../types";

const LUA_DLLS =
  "https://github.com/TASEmulators/desmume/blob/master/desmume/src/frontend/windows/lua/lua.7z";

const BIG_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-lg border-2 border-ink bg-accent px-4 py-2 text-white shadow-[0_3px_0_#1c2947] hover:brightness-110 active:translate-y-0.5 active:shadow-none";

const BADGE: Record<StepState, string> = {
  done: "bg-soul text-white",
  current: "bg-warn-soft",
  problem: "bg-bad-soft",
  upcoming: "bg-raised text-muted",
};

function Stage({ number, step, open, children }: { number: number; step: Step; open: boolean; children: ReactNode }) {
  return (
    <li className={`rounded-xl border-2 p-3 ${step.state === "current" || step.state === "problem" ? "border-ink bg-white" : "border-line bg-white/70"}`}>
      <div className="flex items-center gap-3">
        <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-lg border-2 border-ink ${BADGE[step.state]}`}>
          {step.state === "done" ? <NavIcon name="tick" className="size-[18px]" /> : number}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-lg">{step.title}</p>
          {step.detail && <p className={step.state === "problem" ? "text-bad" : "text-muted"}>{step.detail}</p>}
        </div>
      </div>
      {open && <div className="mt-3 space-y-3 sm:pl-11">{children}</div>}
    </li>
  );
}

function MissingDll() {
  return (
    <details className="rounded-lg border-2 border-line bg-raised/60 px-3 py-2">
      <summary className="cursor-pointer">DeSmuME says <code>lua51.dll was not found</code>?</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
        <li>
          Download <a className="underline" href={LUA_DLLS} target="_blank" rel="noreferrer">DeSmuME's lua.7z</a>.
          You may need a free program such as 7-Zip to open it.
        </li>
        <li>Open the <b>x64</b> folder for 64-bit DeSmuME, or <b>win32</b> for 32-bit.</li>
        <li>Copy <code>lua51.dll</code> and <code>lua5.1.dll</code> into the folder that has the DeSmuME program.</li>
        <li>Close DeSmuME, open it again and run the script again.</li>
      </ol>
    </details>
  );
}

export function ConnectGame({ sync, tracker }: { sync: FolderSync; tracker: TrackerState | null }) {
  const { folderState } = sync;
  const dragging = useFolderDrop(folderState === "none", sync.drop);
  const [reviewing, setReviewing] = useState(false);
  const steps = setupSteps({ folder: folderState, sync: sync.sync, game: tracker });
  // Wait for the first look at the folder, so the steps don't just flash.
  if (folderState === "loading" || (folderState === "connected" && !sync.sync)) return null;

  const [folder, script, save] = steps;
  const allDone = steps.every((step) => step.state === "done");
  const trainer = tracker?.trainer;

  if (allDone && !reviewing) {
    return (
      <section className="panel flex flex-wrap items-center gap-3 p-3">
        <span className="size-3 shrink-0 rounded-full bg-good shadow-[0_0_8px] shadow-good" aria-hidden />
        <p role="status" className="min-w-0 flex-1">
          Your game is connected
          {trainer && <span className="text-muted"> · trainer {trainer.name}</span>}
        </p>
        <Button onClick={() => setReviewing(true)}>Setup help</Button>
        <Button onClick={sync.choose}>Change folder</Button>
        {sync.error && <p role="alert" className="w-full rounded-lg bg-bad-soft p-2">{sync.error}</p>}
      </section>
    );
  }

  const current = steps.findIndex((step) => step.state !== "done");
  const isOpen = (index: number) => reviewing || index === current;

  return (
    <section className="overflow-hidden rounded-xl border-2 border-line bg-white/90">
      <div className="nav-title flex items-center justify-between gap-2 px-3 py-1.5">
        <span>Connect your game</span>
        <span>{allDone ? "All done" : `Step ${current + 1} of 3`}</span>
      </div>
      <div className="space-y-3 p-3">
        <p className="text-muted">
          You need a Windows PC with desktop <b>Chrome</b> or <b>Edge</b>, <b>DeSmuME</b> and your
          <b> Pokémon game</b>. Each player does this on their own computer, once.
        </p>
        {sync.error && <p role="alert" className="rounded-lg bg-bad-soft p-2">{sync.error}</p>}

        <ol className="space-y-2">
          <Stage number={1} step={folder} open={isOpen(0)}>
            {folderState === "unsupported" ? (
              <p className="rounded-lg bg-warn-soft p-2">Open this site in desktop Chrome or Edge to connect your game.</p>
            ) : folderState === "needs-permission" ? (
              <div className="space-y-2">
                <p>Your browser forgets this permission when the page reloads. One click and you're back.</p>
                <span className="flex flex-wrap gap-2">
                  <Button variant="primary" onClick={sync.reconnect}>Reconnect</Button>
                  <Button onClick={sync.choose}>Use another folder</Button>
                </span>
                <p className="text-muted">
                  If Chrome offers <b>Allow on every visit</b>, pick it and this won't come up again.
                </p>
              </div>
            ) : folderState === "connected" ? (
              <Button onClick={sync.choose}>Change folder</Button>
            ) : (
              <>
                <div className="space-y-1">
                  <p><b>A.</b> Download the tracker, then right-click the zip and choose <b>Extract All</b>.</p>
                  <a className={BIG_BUTTON} href="/download/SoulLinkTracker.zip" download>Download the tracker</a>
                  <p className="text-muted">Don't skip extracting: it won't work from inside the zip.</p>
                </div>
                <div className="space-y-1">
                  <p><b>B.</b> Show the extracted folder to this page.</p>
                  <div className={`flex flex-col items-center rounded-xl border-2 border-dashed px-4 py-5 text-center ${dragging ? "border-ink bg-warn-soft" : "border-line bg-raised/60"}`}>
                    <p>{dragging ? "Drop it here" : "Drag the SoulLinkTracker folder onto this page"}</p>
                    <p className="my-1 text-muted">or</p>
                    <Button variant="primary" onClick={sync.choose}>Choose folder</Button>
                  </div>
                  <p className="text-muted">If your browser asks to view the files, allow it. That's how this page reads your game.</p>
                </div>
              </>
            )}
          </Stage>

          <Stage number={2} step={script} open={isOpen(1)}>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Open your Pokémon game in DeSmuME and load your save.</li>
              <li>In DeSmuME's menu choose <b>Tools → Lua Scripting → New Lua Script Window</b>.</li>
              <li>Click <b>Browse</b>, open the same SoulLinkTracker folder and pick the reader script, the <code>.lua</code> file (<code>platinum_reader.lua</code> for Platinum). Click <b>Run</b> if it doesn't start.</li>
              <li>It's working when the window says <code>sending party and PC data</code>. Leave it open while you play.</li>
            </ol>
            <MissingDll />
          </Stage>

          <Stage number={3} step={save} open={isOpen(2)}>
            <p className="text-muted">
              Within a few seconds your Pokémon appear here. Keep this tab open while you play.
            </p>
          </Stage>
        </ol>

        {allDone && <Button onClick={() => setReviewing(false)}>Hide the steps</Button>}
      </div>
    </section>
  );
}
