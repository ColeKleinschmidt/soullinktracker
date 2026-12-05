// A signed-in player with no run yet: start one, or join their partner's.
import { useState, type FormEvent } from "react";
import { chooseRun, errorText, post } from "../api";
import { Button } from "../preview/parts";
import type { User } from "../types";

export function NewRun({ user, onChanged, onSignOut, onCancel }: {
  user: User;
  /** Goes back to the runs you already have. */
  onCancel?: () => void;
  onChanged: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent, path: string, body: object) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // The run just made or joined is the one to look at.
      const made = await post<{ id: string }>(path, body);
      chooseRun(made.id);
      await onChanged();
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-10">
      <header className="panel flex flex-wrap items-center justify-between gap-3 p-4">
        <h1 className="text-3xl">Set up your run</h1>
        <span className="flex items-center gap-3">
          <span className="text-muted">Signed in as {user.name}</span>
          {onCancel && <Button onClick={onCancel}>Back to my runs</Button>}
          <Button onClick={onSignOut}>Log out</Button>
        </span>
      </header>
      <p className="on-color text-center">One of you creates the run and sends the other its invite link. The other opens the link, or pastes it below.</p>
      {error && <p role="alert" className="panel bg-bad-soft! p-3 text-center">{error}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="panel space-y-3 p-5">
          <h2 className="text-2xl">Start a new run</h2>
          <p className="text-muted">You'll get an invite link to send your partner.</p>
          <form className="space-y-3" onSubmit={(event) => submit(event, "/api/runs", { name })}>
            <input className="w-full" value={name} onChange={(e) => setName(e.target.value)}
              maxLength={40} required placeholder="Run name" aria-label="Run name" />
            <Button type="submit" variant="primary" disabled={busy} className="w-full">Create run</Button>
          </form>
        </section>
        <section className="panel space-y-3 p-5">
          <h2 className="text-2xl">Join your partner</h2>
          <p className="text-muted">Open the link they sent you. Or paste the link (or just its code) here.</p>
          <form className="space-y-3" onSubmit={(event) => submit(event, "/api/runs/join", { code })}>
            <input className="w-full" value={code} onChange={(e) => setCode(e.target.value)} maxLength={300}
              required autoComplete="off" spellCheck={false} placeholder="Invite link or code" aria-label="Invite link or code" />
            <Button type="submit" disabled={busy} className="w-full">Join run</Button>
          </form>
        </section>
      </div>
      <section className="panel space-y-2 p-5">
        <h2 className="text-2xl">What happens next</h2>
        <ol className="list-decimal space-y-1 pl-6">
          <li>Create or join the run above. Only one of you creates it.</li>
          <li>Each of you connects your own game. Settings, under Run, walks you through it.</li>
          <li>Once you're both in, you can see each other's Pokémon and link them.</li>
        </ol>
        <p className="text-muted">
          Have ready: a Windows PC, desktop Chrome or Edge, DeSmuME and your Pokémon game.
        </p>
      </section>
    </main>
  );
}
