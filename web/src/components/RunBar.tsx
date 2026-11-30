import { useState } from "react";
import { errorText, post } from "../api";
import type { Run } from "../types";
import { Alert, Avatar, Button, Card, Dialog } from "./ui";

function Invite({ code }: { code: string }) {
  const [label, setLabel] = useState("Copy");
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setLabel("Copied");
    } catch {
      setLabel("Select and copy");
    }
    window.setTimeout(() => setLabel("Copy"), 2000);
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-accent/50 bg-accent/10 px-3 py-2">
      <span className="text-xs text-muted">Invite code</span>
      <code className="select-all font-mono text-sm tracking-widest">{code}</code>
      <Button variant="ghost" className="px-2 py-1" onClick={copy}>{label}</Button>
    </div>
  );
}

export function RunBar({ run, onChanged }: { run: Run; onChanged: () => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alone = run.players.length === 1;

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
    <>
      {error && <Alert tone="bad">{error}</Alert>}
      <Card className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold tracking-tight">{run.name}</h2>
          <ul className="mt-1.5 flex flex-wrap gap-4 text-sm">
            {run.players.map((player, index) => (
              <li key={index} className="flex items-center gap-2">
                <Avatar user={player} className="size-6 text-xs" />
                {player.name}
                {player.you && <span className="text-muted">(you)</span>}
              </li>
            ))}
            {alone && <li className="text-muted">Waiting for your partner…</li>}
          </ul>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {run.invite && <Invite code={run.invite} />}
          <Button variant="ghost" onClick={() => setConfirming(true)}>Leave run</Button>
        </div>
      </Card>

      {confirming && (
        <Dialog label="Leave run" onClose={() => setConfirming(false)}
          className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-2xl">
          <div className="p-6">
            <h3 className="font-semibold">Leave this run?</h3>
            <p className="mt-2 text-sm text-muted">
              {alone
                ? "You are the only player, so this deletes the run. You can't return to it."
                : "To come back, you'll need the new invite code from your partner."}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button onClick={() => setConfirming(false)}>Stay</Button>
              <Button variant="danger" onClick={leave}>Leave run</Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
