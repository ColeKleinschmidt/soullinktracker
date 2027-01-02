// A signed-in player with no run yet (or adding another): choose how to play (a Nuzlocke on their own, a Soul Link with a partner), choose the game, name the run; or join a
// partner's. The choices are the tables in lib/modes.ts and lib/catalogue.ts, so another challenge or another game appears here by being added there (the owner, 2026-12-28:
// "this will be a scalable application to hopefully one day fully support all sorts of challenge runs but those are the main two for now"). The page has the start page's look
// (SetupFrame, landing.css): the owner, 2026-12-28, wanted the run setup to match the main website.
import { useState, type FormEvent } from "react";
import { chooseRun, errorText, post } from "../api";
import { GAMES, playable } from "../lib/catalogue";
import { MODES, type RunMode } from "../lib/modes";
import type { User } from "../types";
import { GamePicker } from "./GamePicker";
import { ModeBadge } from "./ModeBadge";
import { SetupFrame } from "./SetupFrame";

const NEXT: Record<RunMode, [string, string][]> = {
  nuzlocke: [
    ["Create the run", "It is yours alone: there is nobody to invite."],
    ["Connect your game", "Settings, under Run, walks you through it."],
    ["Play", "Your party, your encounters and every Pokémon that falls are kept for you as you go."],
  ],
  soullink: [
    ["Create or join the run", "Only one of you creates it. The other opens its invite link."],
    ["Connect your game", "Each of you connects your own. Settings, under Run, walks you through it."],
    ["Play together", "Once you're both in, you can see each other's Pokémon and link them."],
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
    <SetupFrame user={user} onSignOut={onSignOut} onBack={onCancel}>
      <h1>Set up your run</h1>
      <p className="lede lp-muted">Choose how you want to play and which game, then give the run a name.</p>
      {error && <p role="alert" className="lp-error">{error}</p>}

      <form className="lp-form" onSubmit={(event) => submit(event, "/api/runs", { name, mode, game })}>
        <fieldset className="lp-step">
          <legend><span className="n">1</span>How do you want to play?</legend>
          <div className="lp-modes">
            {(Object.entries(MODES) as [RunMode, (typeof MODES)[RunMode]][]).map(([id, one]) => (
              <div key={id} className="lp-mode lp-pick" data-mode={id}>
                <input type="radio" name="mode" id={`mode-${id}`} className="lp-radio" checked={mode === id} onChange={() => setMode(id)} />
                <label htmlFor={`mode-${id}`}>
                  <span className="top"><span className="kind">{one.who}</span><span className="chip">{one.players === 1 ? "1 player" : `${one.players} players`}</span><span className="dot" aria-hidden="true" /></span>
                  <span className="name">{one.title}<ModeBadge mode={id} /></span>
                </label>
                <p className="lp-muted">{one.line}</p>
                <ul className="lp-ticks">{one.keeps.map((keep) => <li key={keep}>{keep}</li>)}</ul>
              </div>
            ))}
          </div>
        </fieldset>

        <fieldset className="lp-step">
          <legend><span className="n">2</span>Which game?</legend>
          <GamePicker value={game} onChange={setGame} />
        </fieldset>

        <fieldset className="lp-step">
          <legend><span className="n">3</span>Name your run</legend>
          <input className="lp-input" value={name} onChange={(event) => setName(event.target.value)}
            maxLength={40} required placeholder="Run name" aria-label="Run name" />
          <p className="lp-muted lp-hint">
            {chosen.players > 1 ? "You'll get an invite link to send your partner. " : "Just you: nobody is invited. "}
            A run's way of playing can't be changed afterwards.
          </p>
        </fieldset>

        <button type="submit" className="lp-btn" disabled={busy}>Create {chosen.title} run</button>
      </form>

      <section className="lp-join" aria-label="Join your partner">
        <h2>Join your partner</h2>
        <p className="lp-muted">Someone sent you an invite to a Soul Link? Open the link they sent you. Or paste the link (or just its code) here.</p>
        <form className="lp-row" onSubmit={(event) => submit(event, "/api/runs/join", { code })}>
          <input className="lp-input" value={code} onChange={(event) => setCode(event.target.value)} maxLength={300}
            required autoComplete="off" spellCheck={false} placeholder="Invite link or code" aria-label="Invite link or code" />
          <button type="submit" className="lp-btn alt" disabled={busy}>Join run</button>
        </form>
      </section>

      <section className="lp-next" aria-label="What happens next">
        <h2>What happens next</h2>
        <ol className="lp-steps">
          {NEXT[mode].map(([title, text], index) => <li key={title}><span className="n">{index + 1}</span><h3>{title}</h3><p className="lp-muted">{text}</p></li>)}
        </ol>
        <p className="lp-muted lp-hint">Have ready: a computer with desktop Chrome or Edge, and your own copy of the game.</p>
      </section>
    </SetupFrame>
  );
}
