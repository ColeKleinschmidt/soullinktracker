// What a player sees after opening an invite link: which run it is for, and a question before joining it.
import { useEffect, useState } from "react";
import { chooseRun, errorText, post } from "../api";
import { Spinner } from "../components/ui";
import { GAMES } from "../lib/catalogue";
import { MODES, modeOf } from "../lib/modes";
import { Button } from "../preview/parts";
import type { InvitePeek, User } from "../types";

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
    <main className="mx-auto max-w-xl space-y-4 px-4 py-16">
      <section className="panel space-y-4 p-6 text-center">
        <h1 className="text-3xl">You're invited to a run</h1>
        {!peek && !problem && <Spinner label="Looking at the invite…" />}
        {problem && <p role="alert" className="rounded-lg bg-bad-soft p-2">{problem}</p>}
        {peek && (
          <>
            <p className="text-xl">{peek.name}</p>
            <p className="text-muted">{MODES[modeOf(peek.mode)].title} · {GAMES.find((one) => one.id === peek.game)?.full ?? "Pokémon"}</p>
            <p className="text-muted">
              {peek.players.length ? `In it already: ${peek.players.join(" and ")}. ` : ""}You would join as {user.name}.
            </p>
            {blocked && <p role="status" className="rounded-lg bg-warn-soft p-2">{blocked}</p>}
          </>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          {peek && !blocked && <Button variant="primary" disabled={busy} onClick={join}>Join run</Button>}
          <Button onClick={onDone}>{peek && !blocked ? "Not now" : "Continue"}</Button>
          <Button onClick={onSignOut}>Log out</Button>
        </div>
      </section>
    </main>
  );
}
