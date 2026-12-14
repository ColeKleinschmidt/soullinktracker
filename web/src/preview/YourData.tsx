// Settings, Your data: a copy of everything the site keeps about the signed-in player, and the way to delete all of it (the privacy page says both are here: /privacy).
import { useState } from "react";
import { CHOSEN_RUN_KEY } from "../api";
import { Icon } from "./icons";
import { Button } from "./parts";

const RETURNING = "soul-link-returning";

export function YourData() {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setProblem(null);
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "X-Soul-Link": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      if (!response.ok) throw new Error(String(response.status));
      try { localStorage.removeItem(RETURNING); localStorage.removeItem(CHOSEN_RUN_KEY); } catch { /* nothing kept */ }
      location.replace("/");
    } catch {
      setProblem("Your account could not be deleted just now, and nothing was changed. Try again in a moment.");
      setBusy(false);
    }
  }

  return (
    <>
      <section className="overflow-hidden rounded-xl border-2 border-line bg-white">
        <div className="nav-title px-3 py-1.5">Download my data</div>
        <div className="space-y-2 p-3">
          <p className="text-muted">A file with your account, your runs, what your game reported, your soul links and your saved game copies. It has nothing of your partner's.</p>
          <a href="/api/account/export" download className="inline-flex items-center gap-2 rounded-lg border-2 border-ink bg-white px-3.5 py-1.5 text-ink shadow-[0_3px_0_#1c2947] hover:bg-raised">
            <Icon name="download" />Download my data
          </a>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border-2 border-line bg-white">
        <div className="nav-title px-3 py-1.5">Delete my account</div>
        <div className="space-y-2 p-3">
          <p className="text-muted">
            This removes your account, your sign-ins, your game saves on the account, your helpers, what your game reported in every run, and the soul links that name your Pokémon.
            A run with a partner carries on for them with a new invite code. A run only you were in is deleted. It cannot be undone, so download your data first if you want it.
          </p>
          <p className="text-muted">Games and saves kept in this browser stay on this device until you clear them in your browser's settings.</p>
          {!asking ? (
            <Button onClick={() => setAsking(true)}><Icon name="trash" />Delete my account…</Button>
          ) : (
            <div role="alertdialog" aria-label="Delete my account" className="space-y-2 rounded-lg border-2 border-ink bg-warn-soft p-3">
              <p>Delete your account and everything it keeps, for good?</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" disabled={busy} onClick={remove}><Icon name="trash" />{busy ? "Deleting" : "Yes, delete everything"}</Button>
                <Button disabled={busy} onClick={() => setAsking(false)}>Keep my account</Button>
              </div>
            </div>
          )}
          {problem && <p role="alert">{problem}</p>}
        </div>
      </section>

      <p className="text-muted">
        <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline decoration-dotted underline-offset-2">Privacy</a> · <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline decoration-dotted underline-offset-2">Terms</a> · <a href="/credits" target="_blank" rel="noopener noreferrer" className="underline decoration-dotted underline-offset-2">Credits</a>
      </p>
    </>
  );
}
