// A signed-in player with no run yet (or adding another): start one, or join a partner's. Starting one is three steps, one at a time (how to play, which game, a name), each in the
// same box, so the page never changes size as you choose (the owner, 2026-12-31: "i dont like how selecting nuzlocke versus soul link on the run setup changes the size of the container
// ... make the run setup a bit cleaner and easier to step through logically ... should also be an example link on the run setup page"). The choices are the tables in lib/modes.ts
// and lib/catalogue.ts, so another challenge or another game appears here by being added there (the owner, 2026-12-28: "this will be a scalable application to hopefully one day fully
// support all sorts of challenge runs"). The page has the start page's look (SetupFrame, landing.css).
// Every step of starting a run is in the page at once, one on top of another in the same grid cell, and the ones that are not shown are `inert`: the box is as tall as the tallest step from
// the start, and nothing moves when you change step or mode. (Joining is another page of its own and is simply swapped in.) What has been chosen is kept in the tab, so looking at an example and coming back finds the setup where it was.
import { useEffect, useState, type FormEvent } from "react";
import { chooseRun, errorText, post } from "../api";
import { GAMES, playable } from "../lib/catalogue";
import { MODES, type RunMode } from "../lib/modes";
import type { User } from "../types";
import { GamePicker } from "./GamePicker";
import { ModeBadge } from "./ModeBadge";
import { SetupFrame } from "./SetupFrame";

const STEPS = ["How you play", "Game", "Name"] as const;
type Tab = "new" | "join";

/** What happens after the run is made, for each way to play (both are in the page at once, so the box keeps its height). */
const NEXT: Record<RunMode, [string, string][]> = {
  nuzlocke: [
    ["Create the run", "It is yours alone: there is nobody to invite."],
    ["Connect your game", "Settings, under Run, walks you through it."],
    ["Play", "Your party, encounters and every Pokémon that falls are kept as you go."],
  ],
  soullink: [
    ["Create the run", "You get an invite link to send your partner."],
    ["Connect your game", "Each of you connects your own. Settings, under Run, walks you through it."],
    ["Play together", "Once you're both in, you see each other's Pokémon and link them."],
  ],
};

interface Draft { tab: Tab; step: number; mode: RunMode; game: string; name: string }
/** The tab's key for the setup as it was left (SiteApp clears it when someone signs out). */
export const NEWRUN_KEPT = "soul-link-newrun";
const firstGame = () => playable()[0]?.id ?? GAMES[0].id;

/** The setup as it was left in this tab (looking at an example leaves the page), if it makes sense. */
function kept(): Draft {
  const fresh: Draft = { tab: "new", step: 0, mode: "nuzlocke", game: firstGame(), name: "" };
  try {
    const saved = JSON.parse(sessionStorage.getItem(NEWRUN_KEPT) ?? "null");
    if (!saved) return fresh;
    return {
      tab: saved.tab === "join" ? "join" : "new",
      step: [0, 1, 2].includes(saved.step) ? saved.step : 0,
      mode: saved.mode in MODES ? saved.mode : fresh.mode,
      game: playable().some((one) => one.id === saved.game) ? saved.game : fresh.game,
      name: typeof saved.name === "string" ? saved.name.slice(0, 40) : "",
    };
  } catch {
    return fresh;
  }
}

export function NewRun({ user, onChanged, onSignOut, onCancel }: {
  user: User;
  /** Goes back to the runs you already have. */
  onCancel?: () => void;
  onChanged: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [draft, setDraft] = useState(kept);
  const { tab, step, mode, game, name } = draft;
  const change = (next: Partial<Draft>) => setDraft((now) => ({ ...now, ...next }));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = MODES[mode];
  const picked = GAMES.find((one) => one.id === game);
  useEffect(() => {
    try { sessionStorage.setItem(NEWRUN_KEPT, JSON.stringify(draft)); } catch { /* not kept */ }
  }, [draft]);

  async function submit(event: FormEvent, path: string, body: object) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // The run just made or joined is the one to look at.
      const made = await post<{ id: string }>(path, body);
      try { sessionStorage.removeItem(NEWRUN_KEPT); } catch { /* nothing kept */ }
      chooseRun(made.id);
      await onChanged();
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  }

  /** A step's place in the box: the one shown is usable, the others are there (so the box is as tall as the tallest) and cannot be reached. */
  const pane = (index: number) => (step === index ? {} : { inert: true, "aria-hidden": true });

  return (
    <SetupFrame user={user} onSignOut={onSignOut} onBack={onCancel}>
      <h1>Set up your run</h1>
      <p className="lede lp-muted">Start a new run, or join the one your partner started.</p>
      <div className="lp-switch" role="group" aria-label="What to do">
        <button type="button" aria-pressed={tab === "new"} onClick={() => change({ tab: "new" })}>Start a new run</button>
        <button type="button" aria-pressed={tab === "join"} onClick={() => change({ tab: "join" })}>Join a partner's run</button>
      </div>
      {error && <p role="alert" className="lp-error">{error}</p>}

      {tab === "new" ? (
        <form className="lp-wiz"
          onSubmit={(event) => submit(event, "/api/runs", { name: name.trim(), mode, game })}>
          <ol className="lp-stepper" aria-label="Steps">
            {STEPS.map((label, index) => (
              <li key={label} className={index < step ? "done" : undefined}>
                <button type="button" aria-current={index === step ? "step" : undefined} onClick={() => change({ step: index })}>
                  <span className="n">{index < step ? "\u2713" : index + 1}</span>{label}
                </button>
                {index < STEPS.length - 1 && <span className="bar" aria-hidden="true" />}
              </li>
            ))}
          </ol>

          <div className="lp-stage">
            <fieldset className="lp-pane" {...pane(0)}>
              <legend>How do you want to play?</legend>
              <div className="lp-modes">
                {(Object.entries(MODES) as [RunMode, (typeof MODES)[RunMode]][]).map(([id, one]) => (
                  <div key={id} className="lp-mode lp-pick" data-mode={id}>
                    <input type="radio" name="mode" id={`mode-${id}`} className="lp-radio" checked={mode === id} onChange={() => change({ mode: id })} />
                    <label htmlFor={`mode-${id}`}>
                      <span className="top"><span className="kind">{one.who}</span><span className="chip">{one.players === 1 ? "1 player" : `${one.players} players`}</span><span className="dot" aria-hidden="true" /></span>
                      <span className="name">{one.title}<ModeBadge mode={id} /></span>
                    </label>
                    <p className="lp-muted">{one.line}</p>
                    <ul className="lp-ticks">{one.keeps.map((keep) => <li key={keep}>{keep}</li>)}</ul>
                    <p className="more"><a className="lp-link" href={id === "soullink" ? "#example-soullink" : "#example"}>See the example {one.title}</a></p>
                  </div>
                ))}
              </div>
            </fieldset>

            <fieldset className="lp-pane" {...pane(1)}>
              <legend>Which game?</legend>
              <GamePicker value={game} onChange={(id) => change({ game: id })} />
            </fieldset>

            <fieldset className="lp-pane" {...pane(2)}>
              <legend>Name your run</legend>
              <div className="lp-name">
                <div>
                  <label htmlFor="run-name" className="lp-label">Run name</label>
                  <input id="run-name" className="lp-input" value={name} onChange={(event) => change({ name: event.target.value })}
                    maxLength={40} placeholder="Run name" autoComplete="off" />
                  <p className="lp-muted lp-hint">A run's way of playing can't be changed afterwards.</p>
                </div>
                <dl className="lp-recap">
                  <div><dt>Way to play</dt><dd>{chosen.title}<span>{chosen.players === 1 ? "Just you" : "You and a partner"}</span></dd></div>
                  <div><dt>Game</dt><dd>{picked?.full ?? game}</dd></div>
                </dl>
              </div>
              <h2 className="lp-then-title">What happens next</h2>
              <div className="lp-stack">
                {(Object.keys(NEXT) as RunMode[]).map((id) => (
                  <ol key={id} className="lp-then" {...(id === mode ? {} : { "aria-hidden": true })}>
                    {NEXT[id].map(([title, text], index) => <li key={title}><span className="n">{index + 1}</span><b>{title}</b><span className="lp-muted">{text}</span></li>)}
                  </ol>
                ))}
              </div>
            </fieldset>
          </div>

          <div className="lp-wiz-bar">
            <button type="button" className="lp-btn alt" style={{ visibility: step === 0 ? "hidden" : undefined }} onClick={() => change({ step: step - 1 })}>Back</button>
            <span className="sum">{chosen.title} · {picked?.title ?? game}{name.trim() ? ` · ${name.trim()}` : ""}</span>
            {step < 2
              ? <button type="button" className="lp-btn" onClick={() => change({ step: step + 1 })}>Next: {STEPS[step + 1].toLowerCase()}</button>
              : <button type="submit" className="lp-btn" disabled={busy || !name.trim()}>Create {chosen.title} run</button>}
          </div>
        </form>
      ) : (
        <section className="lp-join" aria-label="Join your partner">
          <h2>Join your partner</h2>
          <p className="lp-muted">Someone sent you an invite to a Soul Link? Open the link they sent you. Or paste the link (or just its code) here.</p>
          <form className="lp-row" onSubmit={(event) => submit(event, "/api/runs/join", { code })}>
            <input className="lp-input" value={code} onChange={(event) => setCode(event.target.value)} maxLength={300}
              required autoComplete="off" spellCheck={false} placeholder="Invite link or code" aria-label="Invite link or code" />
            <button type="submit" className="lp-btn" disabled={busy}>Join run</button>
          </form>
        </section>
      )}
      <p className="lp-muted lp-hint lp-ready">Have ready: a computer with desktop Chrome or Edge, and your own copy of the game.</p>
    </SetupFrame>
  );
}
