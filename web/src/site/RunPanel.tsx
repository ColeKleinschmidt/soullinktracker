// The settings menu's Run page: who is in the run, the invite, connecting the game, leaving.
import { useState } from "react";
import { errorText, post } from "../api";
import { ConnectGame } from "./ConnectGame";
import { ConnectHelper } from "./ConnectHelper";
import { PlayCard } from "./PlayCard";
import type { FolderSync } from "../hooks/useFolderSync";
import { useTracker } from "../hooks/useTracker";
import { connectionLine } from "../lib/helperSetup";
import { Button, usePreview } from "../preview/parts";
import { GAMES } from "../lib/catalogue";
import { MODES, modeOf } from "../lib/modes";
import type { Run } from "../types";

export function RunPanel({ run, sync, onChanged }: { run: Run; sync: FolderSync; onChanged: () => Promise<void> }) {
  // The game's own status is only watched while this page is open.
  const { state } = useTracker(onChanged);
  // How each player's game is being read, from the run's own screens' data (the same the partner's tag in the top bar uses).
  const { state: view } = usePreview();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mode = MODES[modeOf(run.mode)];
  const solo = mode.players < 2;
  const alone = run.players.length === 1 && !solo;
  const game = GAMES.find((one) => one.id === run.game);
  // What the partner opens: this page, which asks them to join.
  const link = `${location.origin}/?join=${run.invite}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Select the link and copy it by hand.");
    }
  }

  async function leave() {
    try {
      await post("/api/runs/leave");
      await onChanged();
    } catch (problem) {
      setConfirming(false);
      setError(errorText(problem));
    }
  }

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="rounded-lg bg-bad-soft p-2">{error}</p>}
      <section className="overflow-hidden rounded-xl border-2 border-line bg-white">
        <div className="nav-title px-3 py-1.5">{run.name}</div>
        <div className="space-y-2 p-3">
          <p className="text-muted">{mode.title}{game ? ` · ${game.full}` : ""}</p>
          <ul className="space-y-1">
            {run.players.map((player, index) => {
              const line = connectionLine(player.you ? view.players.mine : view.players.theirs);
              return (
                <li key={index} className="flex flex-wrap items-baseline gap-x-2">
                  <span>{player.name}{player.you && <span className="text-muted"> (you)</span>}</span>
                  <span className={line.tone === "good" ? "text-good" : line.tone === "warn" ? "text-bad" : "text-muted"}>{line.text}</span>
                </li>
              );
            })}
            {alone && <li className="text-muted">Waiting for your partner…</li>}
          </ul>
          {run.invite && (
            <div className="space-y-1">
              <p className="text-muted">Send this link to your partner</p>
              <p className="flex flex-wrap items-center gap-2">
                <input readOnly value={link} onFocus={(event) => event.currentTarget.select()} aria-label="Invite link"
                  className="min-w-0 flex-1 rounded-md border-2 border-line bg-white px-2 py-0.5 text-ink" />
                <Button onClick={copy}>{copied ? "Copied" : "Copy link"}</Button>
              </p>
              <p className="text-muted">Or they can enter the code <code className="select-all rounded border-2 border-dashed border-line px-1 tracking-widest">{run.invite}</code> after signing in.</p>
            </div>
          )}
        </div>
      </section>
      <PlayCard tracker={state} />
      {/* The helper and the script are for a game played in DeSmuME on the player's own computer: open while one of them is in use. */}
      <details className="rounded-xl border-2 border-line bg-white/70 px-3 py-2" open={state?.via === "helper" || state?.via === "page"}>
        <summary className="cursor-pointer">Playing in DeSmuME on your computer instead</summary>
        <div className="mt-3"><ConnectHelper tracker={state} anotherWay={<ConnectGame sync={sync} tracker={state} />} /></div>
      </details>
      <section className="overflow-hidden rounded-xl border-2 border-line bg-white">
        <div className="nav-title px-3 py-1.5">Leave the run</div>
        <div className="space-y-2 p-3">
          {confirming ? (
            <>
              <p>{alone || solo ? "You are the only player, so this deletes the run. You can't return to it."
                : "To come back, you'll need a new invite link from your partner."}</p>
              <span className="flex gap-2">
                <Button onClick={() => setConfirming(false)}>Stay</Button>
                <Button variant="primary" onClick={leave}>Leave run</Button>
              </span>
            </>
          ) : <Button onClick={() => setConfirming(true)}>Leave run</Button>}
        </div>
      </section>
    </div>
  );
}
