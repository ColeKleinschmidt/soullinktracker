// The step-by-step instructions for getting a game connected.
import type { ReactNode } from "react";
import type { FolderSync } from "../hooks/useFolderSync";
import type { Step, StepState } from "../lib/setup";
import { Alert, Button, LinkButton } from "./ui";

const LUA_DLLS =
  "https://github.com/TASEmulators/desmume/blob/master/desmume/src/frontend/windows/lua/lua.7z";

const MARKS: Record<StepState, { symbol: string; className: string; label: string }> = {
  done: { symbol: "✓", className: "bg-good/20 text-good", label: "Done" },
  current: { symbol: "", className: "border-2 border-accent animate-pulse", label: "Do this now" },
  problem: { symbol: "!", className: "bg-warn/20 text-warn", label: "Needs attention" },
  upcoming: { symbol: "", className: "border-2 border-line", label: "Not started" },
};

/** A part of setup. Its instructions fold away once it is working. */
function Stage({ step, showAll, extra, children }: {
  step: Step;
  showAll: boolean;
  extra?: ReactNode;
  children: ReactNode;
}) {
  const mark = MARKS[step.state];
  const open = showAll || step.state !== "done";
  return (
    <section className={`rounded-xl border p-4 ${step.state === "current" ? "border-accent/60" : step.state === "problem" ? "border-warn/50" : "border-line"}`}>
      <div className="flex items-center gap-3">
        <span role="img" aria-label={mark.label}
          className={`grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold ${mark.className}`}>
          {mark.symbol}
        </span>
        <h4 className="flex-1 font-semibold">{step.title}</h4>
        {extra}
      </div>
      {step.detail && <p className="mt-2 pl-8 text-sm text-warn">{step.detail}</p>}
      {open && <div className="mt-3 sm:pl-8">{children}</div>}
    </section>
  );
}

function Numbered({ number, title, children }: {
  number: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-raised text-xs font-semibold">
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium">{title}</p>
        <div className="space-y-2 text-sm leading-relaxed text-muted">{children}</div>
      </div>
    </li>
  );
}

/** Something to click or type, picked out from the sentence around it. */
function Ui({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-slate-100">{children}</strong>;
}

function MissingDll() {
  return (
    <details className="rounded-lg border border-line bg-canvas/60 px-3 py-2">
      <summary className="cursor-pointer text-slate-100">
        DeSmuME says <code>lua51.dll was not found</code>?
      </summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>
          Download <a className="text-accent underline" href={LUA_DLLS} target="_blank" rel="noreferrer">
            DeSmuME's lua.7z
          </a>. To open it you may need a free program such as 7-Zip.
        </li>
        <li>Open the <Ui>x64</Ui> folder for 64-bit DeSmuME, or <Ui>win32</Ui> for 32-bit.</li>
        <li>
          Copy <code>lua51.dll</code> and <code>lua5.1.dll</code> into the folder that has the
          DeSmuME program.
        </li>
        <li>Close DeSmuME, open it again and repeat steps 4 and 5.</li>
      </ol>
    </details>
  );
}

export function SetupGuide({ sync, steps, dragging, showAll }: {
  sync: FolderSync;
  steps: Step[];
  dragging: boolean;
  /** Show every instruction, even for parts already working. */
  showAll: boolean;
}) {
  const [folder, script, save] = steps;
  const { folderState } = sync;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        You need a Windows PC, desktop <Ui>Chrome</Ui> or <Ui>Edge</Ui>, <Ui>DeSmuME</Ui> and
        your <Ui>Pokémon Platinum (US English)</Ui> game. Each player does these steps on their
        own computer.
      </p>

      <Stage step={folder} showAll={showAll}
        extra={folderState === "connected" && (
          <Button variant="ghost" className="py-1" onClick={sync.choose}>Change folder</Button>
        )}>
        {folderState === "needs-permission" ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/50 bg-accent/10 p-3">
            <p className="min-w-0 flex-1 basis-64 text-sm">
              Click <Ui>Reconnect</Ui> and allow access. If your browser offers{" "}
              <Ui>Allow on every visit</Ui>, choose it to skip this next time.
            </p>
            <Button variant="primary" onClick={sync.reconnect}>Reconnect</Button>
            <Button variant="ghost" onClick={sync.choose}>Use another folder</Button>
          </div>
        ) : (
          <ol className="space-y-5">
            <Numbered number={1} title="Download the tracker folder">
              <LinkButton variant={folderState === "none" ? "primary" : "secondary"}
                href="/download/SoulLinkTracker.zip" download>
                Download tracker folder
              </LinkButton>
              <p>You'll get <code>SoulLinkTracker.zip</code>, usually in your Downloads folder.</p>
            </Numbered>
            <Numbered number={2} title="Extract the zip">
              <p>
                Right-click the zip, choose <Ui>Extract All…</Ui>, then <Ui>Extract</Ui>. You now
                have a normal folder called <code>SoulLinkTracker</code>. Put it somewhere it can
                stay, such as Documents.
              </p>
              <p>
                <Ui>Don't skip this.</Ui> Windows lets you look inside a zip, but the tracker
                won't work from in there.
              </p>
            </Numbered>
            <Numbered number={3} title="Connect that folder to this page">
              {folderState === "none" && (
                <div className={`flex flex-col items-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors ${dragging ? "border-accent bg-accent/15" : "border-line bg-canvas/60"}`}>
                  <p className="font-medium text-slate-100">
                    {dragging ? "Drop it here" : "Drag the SoulLinkTracker folder onto this page"}
                  </p>
                  <p className="my-1">or</p>
                  <Button variant="primary" onClick={sync.choose}>Choose folder</Button>
                </div>
              )}
              <p>
                Choose the extracted folder itself, the one with <code>platinum_reader.lua</code>{" "}
                in it. If your browser asks whether this site may view the files, allow it.
              </p>
              <p>
                This is how the website sees your game: the script in this folder saves your
                party and PC into the same folder, and this page reads them from there.
              </p>
            </Numbered>
          </ol>
        )}
        {folderState === "unsupported" && (
          <div className="mt-3"><Alert>Open this site in desktop Chrome or Edge to connect a folder.</Alert></div>
        )}
      </Stage>

      <Stage step={script} showAll={showAll}>
        <ol className="space-y-5">
          <Numbered number={4} title="Open your game in DeSmuME">
            <p>Open Pokémon Platinum and load your save, so your character is in the game.</p>
          </Numbered>
          <Numbered number={5} title="Run the script">
            <p>
              In DeSmuME's top menu, choose{" "}
              <Ui>Tools → Lua Scripting → New Lua Script Window</Ui>.
            </p>
            <p>
              In the window that opens, click <Ui>Browse</Ui>, go to the same{" "}
              <code>SoulLinkTracker</code> folder and open <code>platinum_reader.lua</code>. If
              it doesn't start by itself, click <Ui>Run</Ui>.
            </p>
            <p>
              It's working when that window says <code>sending party and PC data</code>. Leave
              the window open while you play.
            </p>
            <MissingDll />
          </Numbered>
        </ol>
      </Stage>

      <Stage step={save} showAll={showAll}>
        <ol>
          <Numbered number={6} title="Check that your Pokémon appear">
            <p>
              Within a few seconds this page shows <Ui>Connected</Ui> with your trainer name, and
              your Pokémon appear below. Keep this tab open while you play.
            </p>
          </Numbered>
        </ol>
      </Stage>

      <p className="text-sm text-muted">
        <Ui>Next time:</Ui> open your game, run the script again (steps 4 and 5) and open this
        site. Click <Ui>Reconnect</Ui> if it asks. You don't need to download the folder again.
      </p>
    </div>
  );
}
