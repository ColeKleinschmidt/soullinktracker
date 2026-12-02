// The settings menu's Run page: who is in the run, the invite, connecting the game, leaving.
import { useState } from "react";
import { errorText, post } from "../api";
import { ConnectPanel } from "../components/ConnectPanel";
import type { FolderSync } from "../hooks/useFolderSync";
import { useTracker } from "../hooks/useTracker";
import { Button } from "../preview/parts";
import type { Run } from "../types";

export function RunPanel({ run, sync, onChanged }: { run: Run; sync: FolderSync; onChanged: () => Promise<void> }) {
  // The game's own status is only watched while this page is open.
  const { state } = useTracker(onChanged);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const alone = run.players.length === 1;

  async function copy() {
    try {
      await navigator.clipboard.writeText(run.invite!);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Select the code and copy it by hand.");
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

  async function remove() {
    try {
      await post("/api/runs/delete");
      await onChanged();
    } catch (problem) {
      setDeleting(false);
      setError(errorText(problem));
    }
  }

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="rounded-lg bg-bad-soft p-2">{error}</p>}
      <section className="overflow-hidden rounded-xl border-2 border-line bg-white">
        <div className="nav-title px-3 py-1.5">{run.name}</div>
        <div className="space-y-2 p-3">
          <ul className="space-y-1">
            {run.players.map((player, index) => (
              <li key={index}>{player.name}{player.you && <span className="text-muted"> (you)</span>}</li>
            ))}
            {alone && <li className="text-muted">Waiting for your partner…</li>}
          </ul>
          {run.invite && (
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-muted">Invite code</span>
              <code className="select-all rounded border-2 border-dashed border-line px-2 tracking-widest">{run.invite}</code>
              <Button onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
            </p>
          )}
        </div>
      </section>
      <ConnectPanel sync={sync} tracker={state} />
      <section className="overflow-hidden rounded-xl border-2 border-line bg-white">
        <div className="nav-title px-3 py-1.5">Leave the run</div>
        <div className="space-y-2 p-3">
          {confirming ? (
            <>
              <p>{alone ? "You are the only player, so this deletes the run. You can't return to it."
                : "To come back, you'll need the new invite code from your partner."}</p>
              <span className="flex gap-2">
                <Button onClick={() => setConfirming(false)}>Stay</Button>
                <Button variant="primary" onClick={leave}>Leave run</Button>
              </span>
            </>
          ) : <Button onClick={() => setConfirming(true)}>Leave run</Button>}
        </div>
      </section>
      <section className="overflow-hidden rounded-xl border-2 border-bad bg-white">
        <div className="nav-title px-3 py-1.5">Delete the run</div>
        <div className="space-y-2 p-3">
          <p>
            Deletes {run.name} for {alone ? "you" : "both of you"}: its links, fallen pairs, rules and history, and the
            saved copies of the games it has read. Your games themselves are not touched. It can't be undone.
          </p>
          {deleting ? (
            <>
              <label className="block space-y-1">
                <span>Type the run's name to confirm</span>
                <input className="w-full" value={typed} onChange={(event) => setTyped(event.target.value)}
                  placeholder={run.name} autoComplete="off" spellCheck={false} />
              </label>
              <span className="flex gap-2">
                <Button onClick={() => { setDeleting(false); setTyped(""); }}>Keep it</Button>
                <Button variant="primary" disabled={typed.trim() !== run.name} onClick={remove}>Delete for everyone</Button>
              </span>
            </>
          ) : <Button onClick={() => setDeleting(true)}>Delete run…</Button>}
        </div>
      </section>
    </div>
  );
}
