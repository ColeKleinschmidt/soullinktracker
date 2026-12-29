// What a player sees after opening an invite link: which run it is for, and a question before joining it. The start page's look (SetupFrame), like the new-run page.
import { useEffect, useState } from "react";
import { chooseRun, errorText, post } from "../api";
import { GAMES } from "../lib/catalogue";
import { MODES, modeOf } from "../lib/modes";
import type { InvitePeek, User } from "../types";
import { SetupFrame } from "./SetupFrame";

export function JoinInvite({ code, user, onDone, onChanged, onSignOut }: {
  /** The code from the link. */
  code: string;
  user: User;
  /** The link has been dealt with, whatever came of it. */
  onDone: () => void;
  onChanged: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [peek, setPeek] = useState<InvitePeek | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    post<InvitePeek>("/api/runs/peek", { code }).then(
      (found) => current && setPeek(found),
      (failure) => current && setProblem(errorText(failure)));
    return () => { current = false; };
  }, [code]);

  async function join() {
    setBusy(true);
    try {
      const joined = await post<{ id: string }>("/api/runs/join", { code });
      // The run just joined is the one to look at.
      chooseRun(joined.id);
      await onChanged();
      onDone();
    } catch (failure) {
      setProblem(errorText(failure));
      setBusy(false);
    }
  }

  const blocked = peek && (peek.joined ? "You're already in this run."
    : peek.full ? "This run already has two players."
    : peek.limit ? "You're already in as many runs as you may be. Leave or delete one first, then open the link again." : null);

  return (
    <SetupFrame user={user} onSignOut={onSignOut} wide={false}>
      <h1>You're invited to a run</h1>
      {!peek && !problem && <p role="status" className="lede lp-muted">Looking at the invite…</p>}
      {problem && <p role="alert" className="lp-error">{problem}</p>}
      {peek && (
        <div className="lp-mode lp-invite">
          <p className="kind">{MODES[modeOf(peek.mode)].title} · {GAMES.find((one) => one.id === peek.game)?.full ?? "Pokémon"}</p>
          <p className="name">{peek.name}</p>
          <p className="lp-muted">
            {peek.players.length ? `In it already: ${peek.players.join(" and ")}. ` : ""}You would join as {user.name}.
          </p>
          {blocked && <p role="status" className="lp-note">{blocked}</p>}
        </div>
      )}
      <div className="lp-cta">
        {peek && !blocked && <button type="button" className="lp-btn" disabled={busy} onClick={join}>Join run</button>}
        <button type="button" className="lp-btn alt" onClick={onDone}>{peek && !blocked ? "Not now" : "Continue"}</button>
      </div>
    </SetupFrame>
  );
}
