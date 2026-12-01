import { useState, type FormEvent } from "react";
import { errorText, post } from "../api";
import { Alert, Button, Card } from "./ui";

export function StartRun({ onChanged }: { onChanged: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent, path: string, body: object) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post(path, body);
      await onChanged();
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-3xl pt-8">
      <h2 className="text-center text-2xl font-semibold tracking-tight">Set up your run</h2>
      <p className="mt-2 text-center text-sm text-muted">
        One of you creates the run. The other joins with its invite code.
      </p>
      {error && <div className="mt-5"><Alert tone="bad">{error}</Alert></div>}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Card className="p-6">
          <h3 className="font-semibold">Start a new run</h3>
          <p className="mt-1 text-sm text-muted">You'll get a code to send your partner.</p>
          <form className="mt-4 space-y-3"
            onSubmit={(event) => submit(event, "/api/runs", { name })}>
            <input className="w-full" value={name} onChange={(e) => setName(e.target.value)}
              maxLength={40} required placeholder="Run name" aria-label="Run name" />
            <Button type="submit" variant="primary" disabled={busy} className="w-full">
              Create run
            </Button>
          </form>
        </Card>
        <Card className="p-6">
          <h3 className="font-semibold">Join your partner</h3>
          <p className="mt-1 text-sm text-muted">Enter the code they sent you.</p>
          <form className="mt-4 space-y-3"
            onSubmit={(event) => submit(event, "/api/runs/join", { code })}>
            <input className="w-full font-mono uppercase tracking-widest placeholder:font-sans placeholder:normal-case placeholder:tracking-normal"
              value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} required
              autoComplete="off" spellCheck={false} placeholder="Invite code" aria-label="Invite code" />
            <Button type="submit" disabled={busy} className="w-full">Join run</Button>
          </form>
        </Card>
      </div>
      <Card className="mt-4 p-6">
        <h3 className="font-semibold">What happens next</h3>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
          <li>Create or join the run above. Only one of you creates it.</li>
          <li>
            Each of you connects your own game. The next page walks you through it one step at a
            time.
          </li>
          <li>Once you're both in, you can see each other's Pokémon and link them.</li>
        </ol>
        <p className="mt-3 text-sm text-muted">
          Have ready: a Windows PC, desktop Chrome or Edge, DeSmuME and your Pokémon Platinum (US
          English) game.
        </p>
      </Card>
    </section>
  );
}
