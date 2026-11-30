import { useState } from "react";
import { errorText, post } from "./api";
import { Header } from "./components/Header";
import { RunView } from "./components/RunView";
import { SignIn } from "./components/SignIn";
import { StartRun } from "./components/StartRun";
import { Alert, Spinner } from "./components/ui";
import { useAccount } from "./hooks/useAccount";

export function App() {
  const { me, error, refresh } = useAccount();
  const [notice, setNotice] = useState<string | null>(null);

  async function signOut() {
    try {
      await post("/auth/logout");
      setNotice(null);
      await refresh();
    } catch (problem) {
      setNotice(errorText(problem));
    }
  }

  let page;
  if (!me) page = error ? null : <Spinner label="Loading…" />;
  else if (!me.user) page = <SignIn />;
  else if (!me.run || !me.player) page = <StartRun onChanged={refresh} />;
  // The key restarts everything when the account or run changes.
  else page = <RunView key={me.player} player={me.player} run={me.run} onChanged={refresh} />;

  return (
    <>
      <Header user={me?.user ?? null} onSignOut={signOut} />
      <main className="mx-auto max-w-6xl space-y-4 px-4 pb-16 sm:px-6">
        {error && <Alert tone="bad">{error} Retrying…</Alert>}
        {notice && <Alert tone="bad">{notice}</Alert>}
        {page}
      </main>
    </>
  );
}
