// The website: before signing in you see the example run; after, your own.
import { useEffect, useRef, useState } from "react";
import { errorText, post } from "../api";
import { Spinner } from "../components/ui";
import { useAccount } from "../hooks/useAccount";
import { useFolderSync } from "../hooks/useFolderSync";
import { setupSteps } from "../lib/setup";
import { configureApi } from "../preview/api";
import { PreviewApp } from "../preview/PreviewApp";
import type { Me, Run, User } from "../types";
import { NewRun } from "./NewRun";
import { RunPanel } from "./RunPanel";

const PROBLEMS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in attempt expired. Try again.",
  failed: "Discord sign-in failed. Try again in a moment.",
};

export function SiteApp() {
  const { me, error, refresh } = useAccount();
  const [notice, setNotice] = useState<string | null>(null);
  // Read once from the address Discord sent the player back to, then tidied away.
  const [problem] = useState(() => PROBLEMS[new URLSearchParams(location.search).get("signin") ?? ""]);
  useEffect(() => {
    if (location.search) history.replaceState(null, "", location.pathname + location.hash);
  }, []);

  async function signOut() {
    try {
      await post("/auth/logout");
      await refresh();
    } catch (failure) {
      setNotice(errorText(failure));
    }
  }

  // A run that was there and is gone: deleted, possibly by the partner.
  const hasRun = !!me?.user && !!me.run;
  const hadRun = useRef(false);
  useEffect(() => {
    const gone = hadRun.current && !hasRun && !!me?.user;
    hadRun.current = hasRun;
    if (!gone) return;
    setNotice("Your run was deleted or you are no longer in it.");
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [hasRun, me?.user]);

  if (!me) {
    return error
      ? <p role="alert" className="panel mx-auto mt-20 max-w-xl p-6 text-center">{error}</p>
      : <Spinner label="Loading…" />;
  }
  const messages = [problem, notice].filter(Boolean);
  return (
    <>
      {messages.map((text) => (
        <p key={text} role="alert" className="panel fixed inset-x-0 top-2 z-50 mx-auto w-fit max-w-xl bg-bad-soft! px-4 py-2 text-center">{text}</p>
      ))}
      <Screen me={me} refresh={refresh} onSignOut={signOut} />
    </>
  );
}

function Screen({ me, refresh, onSignOut }: { me: Me; refresh: () => Promise<void>; onSignOut: () => void }) {
  if (!me.user) {
    configureApi({ base: "/api", kind: "example" });
    return <PreviewApp mode="example" />;
  }
  if (!me.run || !me.player) return <NewRun user={me.user} onChanged={refresh} onSignOut={onSignOut} />;
  // The key restarts everything when the account or run changes.
  return <Live key={me.player} player={me.player} user={me.user} run={me.run} refresh={refresh} onSignOut={onSignOut} />;
}

function Live({ player, user, run, refresh, onSignOut }: {
  player: string;
  user: User;
  run: Run;
  refresh: () => Promise<void>;
  onSignOut: () => void;
}) {
  configureApi({ base: "/api", kind: "live" });
  const [adding, setAdding] = useState(false);
  // The game stays connected while any screen is open.
  const sync = useFolderSync(player);
  const connected = setupSteps({ folder: sync.folderState, sync: sync.sync, game: null })
    .slice(0, 2).every((step) => step.state === "done");
  if (adding) {
    return <NewRun user={user} onSignOut={onSignOut} onCancel={() => setAdding(false)}
      onChanged={async () => { await refresh(); setAdding(false); }} />;
  }
  return (
    <PreviewApp mode="live" onLogOut={onSignOut} onNewRun={() => setAdding(true)}
      onDeleteRun={async () => { await post("/api/runs/delete"); await refresh(); }} setupNeeded={sync.folderState !== "loading" && !connected}
      runPage={<RunPanel run={run} sync={sync} onChanged={refresh} />} />
  );
}
