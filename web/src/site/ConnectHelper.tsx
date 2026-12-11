// Getting a game connected through the helper: download it, pair it with a code, open the game. Three small steps that tick themselves off, and the helpers
// paired with the account listed at the bottom, where one can be removed. The script and folder way (ConnectGame) is under "Another way".
import { useEffect, useState, type ReactNode } from "react";
import { BIG_BUTTON, Stage } from "../components/Stage";
import { useHelper, type HelperDevice } from "../hooks/useHelper";
import { helperSteps, spacedCode, timeLeft } from "../lib/helperSetup";
import { Button } from "../preview/parts";
import type { TrackerState } from "../types";

const HAVE_IT = "soullink.helper.have";

function useNow(everyMs: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (everyMs === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

function HelperList({ devices, onRemove }: { devices: HelperDevice[]; onRemove: (id: string) => void }) {
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <div className="space-y-1.5">
      <p className="text-muted">Your helpers</p>
      <ul className="space-y-1">
        {devices.map((device) => (
          <li key={device.id} className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-line bg-white px-2 py-1">
            <span className="min-w-0 flex-1 truncate">
              {device.name}
              <span className="text-muted"> · {device.run ?? "a run you left"} · paired {new Date(device.created).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
            </span>
            {confirming === device.id ? (
              <span className="flex gap-2">
                <Button onClick={() => setConfirming(null)}>Keep</Button>
                <Button variant="primary" onClick={() => { setConfirming(null); onRemove(device.id); }}>Remove</Button>
              </span>
            ) : <Button onClick={() => setConfirming(device.id)}>Remove</Button>}
          </li>
        ))}
      </ul>
      <p className="text-muted">A removed helper stops at once. To use it again, pair it with a new code.</p>
    </div>
  );
}

export function ConnectHelper({ tracker, anotherWay }: {
  tracker: Pick<TrackerState, "status" | "message" | "via" | "trainer"> | null;
  /** The script and folder way, kept for anyone the helper does not suit. */
  anotherWay: ReactNode;
}) {
  const helper = useHelper();
  const [haveIt, setHaveIt] = useState(() => { try { return localStorage.getItem(HAVE_IT) === "1"; } catch { return false; } });
  const [reviewing, setReviewing] = useState(false);
  const now = useNow(helper.code ? 1000 : null);
  const keepHaving = () => { setHaveIt(true); try { localStorage.setItem(HAVE_IT, "1"); } catch { /* it is asked again next time */ } };

  const steps = helperSteps({ download: helper.download, devices: helper.devices, haveIt, game: tracker });
  const [download, pair, game] = steps;
  const allDone = steps.every((step) => step.state === "done");
  const current = steps.findIndex((step) => step.state !== "done");
  const isOpen = (index: number) => reviewing || index === current;
  // The script and folder are doing the job: the helper is offered, not pushed.
  const scriptInUse = tracker?.via === "page" && tracker.status === "ok";
  const devices = helper.devices ?? [];
  const link = helper.download?.link ?? "/download/SoulLinkHelperSetup.exe";
  const waiting = helper.code ? helper.code.expiresAt - now > 0 : false;

  const stepsPanel = (
    <ol className="space-y-2">
      <Stage number={1} step={download} open={isOpen(0)}>
        {helper.download?.available ? (
          <>
            <a className={BIG_BUTTON} href={link} download onClick={keepHaving}>Download the helper</a>
            <p className="text-muted">A small installer for Windows: run it, click Install (it asks for no administrator password), and the helper starts. It sits beside the clock and needs no folder, no script and no open tab.</p>
            <p className="text-muted">Windows may say it is from an unknown publisher, because it is not signed yet. Choose <b>More info</b>, then <b>Run anyway</b>.</p>
            {helper.download.sha256 && (
              <details className="text-muted">
                <summary className="cursor-pointer">Check the download{helper.download.version ? ` (version ${helper.download.version})` : ""}</summary>
                <p className="mt-1">The file's SHA-256 should be <code className="select-all break-all">{helper.download.sha256}</code></p>
              </details>
            )}
          </>
        ) : helper.download ? (
          <p className="text-muted">It is not published yet. The script and folder way, below, works in the meantime.</p>
        ) : null}
        {!haveIt && devices.length === 0 && <Button onClick={keepHaving}>I already have it</Button>}
      </Stage>

      <Stage number={2} step={pair} open={isOpen(1)}>
        {helper.code && waiting ? (
          <div className="space-y-2">
            <p>Run the helper. When it asks, type this code:</p>
            <p aria-label={`Pairing code ${helper.code.code.split("").join(" ")}`}
              className="select-all rounded-xl border-2 border-dashed border-ink bg-warn-soft px-4 py-2 text-center text-3xl tracking-[0.2em]">{spacedCode(helper.code.code)}</p>
            <p className="text-muted">It works once and runs out in <span className="tabular-nums">{timeLeft(helper.code.expiresAt, now)}</span>.</p>
            <Button onClick={helper.ask}>Get a new code</Button>
          </div>
        ) : (
          <div className="space-y-2">
            {helper.code && <p className="text-muted">That code ran out.</p>}
            <p className="text-muted">The helper asks for a code once, the first time it runs. It ties the helper to this account and this run.</p>
            <Button variant="primary" onClick={helper.ask}>{helper.code ? "Get a new code" : "Get my code"}</Button>
          </div>
        )}
      </Stage>

      <Stage number={3} step={game} open={isOpen(2)}>
        <p>Open DeSmuME and load your game. The helper finds it by itself: there is no script to start in DeSmuME.</p>
        <p className="text-muted">Keep the helper running while you play. Point at its icon beside the clock to see what it is doing.</p>
      </Stage>
    </ol>
  );

  // Everything done: one line, and the helpers.
  if (allDone && !reviewing) {
    return (
      <section className="panel space-y-3 p-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="size-3 shrink-0 rounded-full bg-good shadow-[0_0_8px] shadow-good" aria-hidden />
          <p role="status" className="min-w-[16rem] flex-1">
            Your game is connected through the helper
            {tracker?.trainer && <span className="text-muted"> · trainer {tracker.trainer.name}</span>}
          </p>
          <Button onClick={() => setReviewing(true)}>Setup help</Button>
          <Button onClick={() => { setReviewing(true); void helper.ask(); }}>Pair another computer</Button>
        </div>
        {helper.problem && <p role="alert" className="rounded-lg bg-bad-soft p-2">{helper.problem}</p>}
        {devices.length > 0 && <HelperList devices={devices} onRemove={helper.remove} />}
      </section>
    );
  }

  const panel = (
    <section className="overflow-hidden rounded-xl border-2 border-line bg-white/90">
      <div className="nav-title flex items-center justify-between gap-2 px-3 py-1.5">
        <span>Connect your game</span>
        <span>{allDone ? "All done" : `Step ${current + 1} of 3`}</span>
      </div>
      <div className="space-y-3 p-3">
        <p className="text-muted">
          You need a Windows PC with <b>DeSmuME</b> and your <b>Pokémon game</b>. Each player does this on their own computer, once.
          The helper reads the game from outside DeSmuME, so this page can be closed while you play.
        </p>
        {helper.problem && <p role="alert" className="rounded-lg bg-bad-soft p-2">{helper.problem}</p>}
        {stepsPanel}
        {devices.length > 0 && <HelperList devices={devices} onRemove={helper.remove} />}
        {allDone && <Button onClick={() => setReviewing(false)}>Hide the steps</Button>}
        <details className="rounded-xl border-2 border-line bg-white/70 px-3 py-2" open={helper.download?.available === false}>
          <summary className="cursor-pointer">Another way: the script and a folder</summary>
          <div className="mt-3 space-y-3">{anotherWay}</div>
        </details>
      </div>
    </section>
  );

  // The script and folder are working: they stay as they are, and the helper is something to switch to.
  if (scriptInUse) {
    return (
      <div className="space-y-3">
        {anotherWay}
        <details className="rounded-xl border-2 border-line bg-white/70 px-3 py-2">
          <summary className="cursor-pointer">Use the helper instead</summary>
          <div className="mt-3 space-y-3">
            {helper.problem && <p role="alert" className="rounded-lg bg-bad-soft p-2">{helper.problem}</p>}
            {stepsPanel}
            {devices.length > 0 && <HelperList devices={devices} onRemove={helper.remove} />}
          </div>
        </details>
      </div>
    );
  }
  return panel;
}
