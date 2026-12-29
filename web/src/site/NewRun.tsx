// A signed-in player with no run yet (or adding another): choose how to play (a Nuzlocke on their own, a Soul Link with a partner), choose the game, name the run; or join a
// partner's. The choices are the tables in lib/modes.ts and lib/catalogue.ts, so another challenge or another game appears here by being added there (the owner, 2026-12-28:
// "this will be a scalable application to hopefully one day fully support all sorts of challenge runs but those are the main two for now").
import { useState, type FormEvent } from "react";
import { chooseRun, errorText, post } from "../api";
import { GAMES, playable } from "../lib/catalogue";
import { MODES, type RunMode } from "../lib/modes";
import { Icon } from "../preview/icons";
import { Button } from "../preview/parts";
import type { User } from "../types";
import { GamePicker } from "./GamePicker";

const NEXT: Record<RunMode, string[]> = {
  nuzlocke: [
    "Create the run above. It is yours alone: there is nobody to invite.",
    "Connect your game. Settings, under Run, walks you through it.",
    "Play. Your party, your encounters and every Pokémon that falls are kept for you as you go.",
  ],
  soullink: [
    "Create or join the run above. Only one of you creates it.",
    "Each of you connects your own game. Settings, under Run, walks you through it.",
    "Once you're both in, you can see each other's Pokémon and link them.",
  ],
};

export function NewRun({ user, onChanged, onSignOut, onCancel }: {
  user: User;
  /** Goes back to the runs you already have. */
  onCancel?: () => void;
  onChanged: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [mode, setMode] = useState<RunMode>("nuzlocke");
  const [game, setGame] = useState(() => playable()[0]?.id ?? GAMES[0].id);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = MODES[mode];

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
      {error && <p role="alert" className="panel bg-bad-soft! p-3 text-center">{error}</p>}

      <form className="panel space-y-5 p-5" onSubmit={(event) => submit(event, "/api/runs", { name, mode, game })}>
        <h2 className="text-2xl">Start a new run</h2>

        <fieldset className="space-y-2">
          <legend className="text-xl">1 · How do you want to play?</legend>
          <div role="radiogroup" aria-label="How to play" className="grid gap-3 md:grid-cols-2">
            {(Object.entries(MODES) as [RunMode, (typeof MODES)[RunMode]][]).map(([id, one]) => (
              <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)}
                className={`space-y-1.5 rounded-xl border-2 p-3 text-left ${mode === id ? "border-ink bg-warn-soft" : "border-line bg-white hover:border-ink"}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className="text-2xl">{one.title}</span>
                  <span className="rounded bg-raised px-1.5 text-muted">{one.players === 1 ? "1 player" : `${one.players} players`}</span>
                </span>
                <span className="block">{one.line}</span>
                <ul className="space-y-0.5 text-muted">
                  {one.keeps.map((keep) => <li key={keep} className="flex items-start gap-1.5"><Icon name="check" className="mt-0.5 size-4 text-good" />{keep}</li>)}
                </ul>
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-xl">2 · Which game?</legend>
          <GamePicker value={game} onChange={setGame} />
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-xl">3 · Name your run</legend>
          <input className="w-full" value={name} onChange={(e) => setName(e.target.value)}
            maxLength={40} required placeholder="Run name" aria-label="Run name" />
          <p className="text-muted">
            {chosen.players > 1 ? "You'll get an invite link to send your partner. A run's way of playing can't be changed afterwards." : "Just you: nobody is invited. A run's way of playing can't be changed afterwards."}
          </p>
        </fieldset>

        <Button type="submit" variant="primary" disabled={busy} className="w-full">Create {chosen.title} run</Button>
      </form>

      <section className="panel space-y-3 p-5">
        <h2 className="text-2xl">Join your partner</h2>
        <p className="text-muted">Someone sent you an invite to a Soul Link? Open the link they sent you. Or paste the link (or just its code) here.</p>
        <form className="flex flex-wrap gap-3" onSubmit={(event) => submit(event, "/api/runs/join", { code })}>
          <input className="min-w-0 flex-1 basis-60" value={code} onChange={(e) => setCode(e.target.value)} maxLength={300}
            required autoComplete="off" spellCheck={false} placeholder="Invite link or code" aria-label="Invite link or code" />
          <Button type="submit" disabled={busy}>Join run</Button>
        </form>
      </section>

      <section className="panel space-y-2 p-5">
        <h2 className="text-2xl">What happens next</h2>
        <ol className="list-decimal space-y-1 pl-6">{NEXT[mode].map((line) => <li key={line}>{line}</li>)}</ol>
        <p className="text-muted">
          Have ready: a computer with desktop Chrome or Edge, and your own copy of the game.
        </p>
      </section>
    </main>
  );
}
