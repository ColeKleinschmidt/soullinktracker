// The website: a start page before you sign in (with the example run a click away),
// then your own run.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { chooseRun, errorText, post } from "../api";
import { Loading } from "../preview/Loading";
import { useAccount } from "../hooks/useAccount";
import { useFolderSync } from "../hooks/useFolderSync";
import { EmulatorPanel } from "../emulator/EmulatorPanel";
import type { RunMode } from "../lib/modes";
import { setupSteps } from "../lib/setup";
import { configureApi } from "../preview/api";
import { PreviewApp } from "../preview/PreviewApp";
import type { Me, Run, User } from "../types";
import { ExampleGame } from "./ExampleGame";
import { JoinInvite } from "./JoinInvite";
import { Landing } from "./Landing";
import { NEWRUN_KEPT, NewRun } from "./NewRun";
import { RunPanel } from "./RunPanel";

// An expired attempt isn't worth a message: the start page is already showing, and
// trying again is one click.
const PROBLEMS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  failed: "Discord sign-in failed. Try again in a moment.",
};
const EXAMPLE = "#example";
/** Which example the address asks for: #example is the Nuzlocke, #example-soullink the Soul Link; anything else is the start page. */
const exampleAt = (hash: string): RunMode | null => (hash === EXAMPLE ? "nuzlocke" : hash === `${EXAMPLE}-soullink` ? "soullink" : null);
// Set while signed in. Someone coming back to the start page with it set is sent straight
// through Discord, which (having approved the site before) sends them back at once.
export const RETURNING = "soul-link-returning";
// The code of an invite link the player opened, kept until they have signed in and answered it (they may be sent through Discord first).
const JOINING = "soul-link-join";
/** Set while a player who has runs is setting up another (see Live). */
const ADDING = "soul-link-adding";
/** What the tab kept of a run being set up (the page it was on, what was chosen) is not for whoever signs in here next. */
const forgetSetup = () => { try { sessionStorage.removeItem(ADDING); sessionStorage.removeItem(NEWRUN_KEPT); } catch { /* nothing kept */ } };

export function SiteApp() {
  const { me, error, refresh } = useAccount();
  const [messages, setMessages] = useState<string[]>(() => {
    // Read once from the address Discord sent the player back to.
    const text = PROBLEMS[new URLSearchParams(location.search).get("signin") ?? ""];
    // A failed or cancelled attempt shouldn't be retried by itself.
    if (text) localStorage.removeItem(RETURNING);
    return text ? [text] : [];
  });
  const tell = (text: string) => setMessages((now) => (now.includes(text) ? now : [...now, text]));
  const [joining, setJoining] = useState<string | null>(() => {
    const opened = new URLSearchParams(location.search).get("join")?.slice(0, 300);
    try {
      if (opened) localStorage.setItem(JOINING, opened);
      return opened ?? localStorage.getItem(JOINING);
    } catch {
      return opened ?? null;
    }
  });
  const stopJoining = () => { try { localStorage.removeItem(JOINING); } catch { /* nothing kept */ } setJoining(null); };
  useEffect(() => {
    if (location.search) history.replaceState(null, "", location.pathname + location.hash);
  }, []);
  // Messages go by themselves, and can be closed.
  useEffect(() => {
    if (!messages.length) return;
    const timer = setTimeout(() => setMessages((now) => now.slice(1)), 8000);
    return () => clearTimeout(timer);
  }, [messages]);

  async function signOut() {
    localStorage.removeItem(RETURNING);
    forgetSetup();
    try {
      await post("/auth/logout");
      await refresh();
    } catch (failure) {
      tell(errorText(failure));
    }
  }

  // Signing in again goes straight through Discord for someone who approved the site, so it would put the same account back:
  // to use another, log out here and go to Discord's own screen, which is where an account is chosen.
  async function switchAccount() {
    localStorage.removeItem(RETURNING);
    forgetSetup();
    try {
      await post("/auth/logout");
    } catch (failure) {
      tell(errorText(failure));
      return;
    }
    location.assign("/auth/discord/login?switch=1");
  }

  useEffect(() => {
    if (me?.user) localStorage.setItem(RETURNING, "1");
  }, [me?.user]);

  // A run that was there and is gone: deleted, possibly by the partner.
  const hasRun = !!me?.user && !!me.run;
  const hadRun = useRef(false);
  useEffect(() => {
    const gone = hadRun.current && !hasRun && !!me?.user;
    hadRun.current = hasRun;
    if (gone) tell("Your run was deleted or you are no longer in it.");
  }, [hasRun, me?.user]);

  if (!me) {
    return error
      ? <p role="alert" className="panel mx-auto mt-20 max-w-xl p-6 text-center">{error}</p>
      : <Loading kind="page" label="Loading" />;
  }
  return (
    <>
      <div className="fixed inset-x-0 top-2 z-50 flex flex-col items-center gap-2 px-2">
        {messages.map((text) => (
          <p key={text} role="alert" className="panel flex w-fit max-w-xl items-center gap-3 bg-bad-soft! py-2 pl-4 pr-2">
            <span>{text}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setMessages((now) => now.filter((one) => one !== text))}
              className="grid size-7 shrink-0 place-items-center rounded-md border-2 border-ink bg-white">×</button>
          </p>
        ))}
      </div>
      <Screen me={me} refresh={refresh} onSignOut={signOut} onSwitchAccount={switchAccount} joining={joining} onJoinDone={stopJoining} />
    </>
  );
}

// The administrator's pages are for one person: they are fetched when opened, not with everyone's first visit.
const AdminDashboard = lazy(() => import("../admin/AdminDashboard").then((found) => ({ default: found.AdminDashboard })));
const MapEditor = lazy(() => import("../admin/MapEditor").then((found) => ({ default: found.MapEditor })));

/** The administrator's pages: #admin is the dashboard and #editor the map editor. */
function AdminPages({ page }: { page: string }) {
  configureApi({ base: "/api", kind: "live" });
  return (
    <Suspense fallback={<Loading kind="page" label="Opening the page" />}>
      {page === "#editor"
        ? <MapEditor onExit={() => { location.hash = "#admin"; }} />
        : <AdminDashboard onEditor={() => { location.hash = "#editor"; }} onExit={() => { location.hash = ""; }} />}
    </Suspense>
  );
}

function Screen({ me, refresh, onSignOut, onSwitchAccount, joining, onJoinDone }: {
  me: Me;
  refresh: () => Promise<void>;
  onSignOut: () => void;
  onSwitchAccount: () => void;
  /** The code of an invite link that was opened and not yet answered. */
  joining: string | null;
  onJoinDone: () => void;
}) {
  const [page, setPage] = useState(location.hash);
  useEffect(() => {
    const change = () => setPage(location.hash);
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  if (!me.user) return <SignedOut invited={!!joining} />;
  if (me.admin && (page === "#admin" || page === "#editor")) return <AdminPages page={page} />;
  if (joining) return <JoinInvite code={joining} user={me.user} onDone={onJoinDone} onChanged={refresh} onSignOut={onSignOut} />;
  // The example run, opened from the run setup (a card's link there): the same example, with a way back to the setup.
  const example = exampleAt(page);
  if (example) return <SignedInExample mode={example} />;
  if (!me.run || !me.player) return <NewRun user={me.user} onChanged={refresh} onSignOut={onSignOut} />;
  // Switching between the player's runs keeps this screen: the run it shows, and the game folder's upload, follow `run` and `player`.
  return <Live key="live" player={me.player} user={me.user} run={me.run} maxRuns={me.max_runs} refresh={refresh}
    onSignOut={onSignOut} onSwitchAccount={onSwitchAccount} onAdmin={me.admin ? () => { location.hash = "#admin"; } : undefined} />;
}

/** The example run for someone who is signed in (from the run setup). The way back clears the address, and the page they came from is there again. */
function SignedInExample({ mode }: { mode: RunMode }) {
  configureApi({ base: "/api", kind: "example", example: mode });
  const back = () => { history.pushState(null, "", location.pathname); window.dispatchEvent(new HashChangeEvent("hashchange")); };
  return <PreviewApp mode="example" signedIn onHome={back} emulator={() => <ExampleGame signedIn />} />;
}

/** The start page, or the example run if that was asked for. The address says which, so Back works. */
function SignedOut({ invited }: { invited: boolean }) {
  const [example, setExample] = useState(exampleAt(location.hash));
  useEffect(() => {
    const change = () => setExample(exampleAt(location.hash));
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  if (!example) return <Landing invited={invited} onExample={(mode) => { location.hash = mode === "soullink" ? `${EXAMPLE}-soullink` : EXAMPLE; }} />;
  configureApi({ base: "/api", kind: "example", example });
  // The example has Home like every run (its bar and page are the real ones), with a stand-in where the game would be.
  return <PreviewApp mode="example" onHome={() => { history.pushState(null, "", location.pathname); setExample(null); }} emulator={() => <ExampleGame />} />;
}

function Live({ player, user, run, maxRuns, refresh, onSignOut, onSwitchAccount, onAdmin }: {
  onSwitchAccount: () => void;
  onAdmin?: () => void;
  player: string;
  user: User;
  run: Run;
  /** The most runs the player may be in. */
  maxRuns: number;
  refresh: () => Promise<void>;
  onSignOut: () => void;
}) {
  configureApi({ base: "/api", kind: "live" });
  // (Kept in the tab, so looking at the example from the setup and coming back finds the setup again.)
  const [adding, setAddingNow] = useState(() => sessionStorage.getItem(ADDING) === "1");
  const setAdding = (on: boolean) => { try { if (on) sessionStorage.setItem(ADDING, "1"); else sessionStorage.removeItem(ADDING); } catch { /* not kept */ } setAddingNow(on); };
  // The game stays connected while any screen is open.
  const sync = useFolderSync(player);
  const connected = setupSteps({ folder: sync.folderState, sync: sync.sync, game: null })
    .slice(0, 2).every((step) => step.state === "done");
  if (adding) {
    return <NewRun user={user} onSignOut={onSignOut} onCancel={() => setAdding(false)}
      onChanged={async () => { await refresh(); setAdding(false); }} />;
  }
  return (
    <PreviewApp mode="live" onLogOut={onSignOut} onSwitchAccount={onSwitchAccount} onAdmin={onAdmin} onNewRun={() => setAdding(true)} maxRuns={maxRuns}
      onRunShown={(id) => { chooseRun(id); refresh(); }}
      onRenameRun={async (name) => { await post("/api/runs/rename", { name }); await refresh(); }}
      onDeleteRun={async () => { await post("/api/runs/delete"); await refresh(); }}
      setupNeeded={sync.folderState !== "loading" && !connected}
      onReconnect={sync.folderState === "needs-permission" ? sync.reconnect : undefined}
      runPage={<RunPanel run={run} sync={sync} onChanged={refresh} />}
      emulator={(visible, partner, where) => <EmulatorPanel player={player} visible={visible} partner={partner} where={where} />} />
  );
}
