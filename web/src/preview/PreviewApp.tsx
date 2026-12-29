// The frame around every screen: the top bar, the current screen and pop-ups.
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { itemUrl } from "../lib/sprites";
import { Camp } from "./Camp";
import { loadRun, send } from "./api";
import { PARTNER, gameKey, setPartnerName, type RunData } from "./data";
import { DeleteRunDialog } from "./DeleteRun";
import { RenameRunDialog } from "./RenameRun";
import { ErrorBoundary } from "./ErrorBoundary";
import { GameLogo, gameTitle } from "./GameLogo";
import { Icon, type IconName } from "./icons";
import { CapProvider } from "./levelCap";
import { DOCK_CHROME_PX, DOCK_EXTRA_PX, DOCK_FRACTIONAL, DOCK_HANDLE_PX, DOCK_MIN_WINDOW, DOCK_TOP_GAP_PX, EMU_SIZES, EMU_WIDTHS, FLIGHT_MS, OPEN_PLAY, dockMaxPixels, dockWidth, scrollToTop, useDockPreference, type EmuSize, type PlayPlace } from "./emu";
import { DockGrip } from "./DockGrip";
import { useRemembered } from "./remember";
import { NavIcon } from "./NavIcon";
import { PlayPage } from "./PlayPage";
import { ShopModal } from "./ShopSheet";
import type { SpeciesFocus } from "./parts";
import { Button, PreviewContext } from "./parts";
import { paintBackdrop, useSettings } from "./settings";
import type { Page } from "./SettingsMenu";
import { Boxes, ItemModal, Items, Journal, Linker, MapScreen, MoveModal, Moves, PairSheet, Pokemon, RuleSetup, SettingsMenu, SpeciesSheet, TeamBuilder, Trainers, prefetchScreens, prefetchTab, tabIsHere } from "./screens";
import { Loading } from "./Loading";
import { fromRun, isSolo, type Action, type State } from "./store";
import { MODES } from "../lib/modes";
import { leadMon } from "./lead";
import menuDs from "./assets/menu-ds.png";
import menuPokedex from "./assets/menu-pokedex.png";
import { LAST_GAME, useMapPack } from "./mapPack";
import { showTrainer } from "./trainerLinks";
import { HeaderSky } from "./themes";

// Each screen has an icon, mostly an item from the bag, and its own color.
/** How wide the top bar must be for: everything on one row (wide), the menu's full words (full), its short words (short); narrower, pictures only. */
const leadOf = (state: State, owner: "mine" | "theirs") => leadMon(state, owner)?.species_id ?? null;

/** The bar is ONE row (the mark and the run, the screens (Home first), then the account, Settings and the partner) from BAR_SINGLE wide; below that it is two rows. The screens are rounded
 *  buttons that carry their words only on two rows, where there is room for them (the owner, 2026-12-28, option B): the full names from BAR_FULL, the short names from BAR_SHORT, and
 *  otherwise (and always on one row) only their pictures and the name of the open screen (`data-tabs`). Measured in headless Chrome: the words need about 1100 px for the buttons
 *  alone, and the bar's inside is never wider than 112 rem, so on one row the mark, the run switcher (at least 150 px) and the account box leave about 380 px for the buttons. */
const BAR_WIDE = 1640;
const BAR_SINGLE = 1400;
const BAR_FULL = 1120;
const BAR_SHORT = 1020;

/** The screens that draw in a few milliseconds (measured: under 40), so they are drawn in the same go as the press; the long lists are not (see setTab). */
const LIGHT_SCREENS = new Set<string>(["play", "party", "boxes", "team", "trainers", "journal", "map"]);

const TABS = [
  ["party", "Poke Ball", "#e2483f", "Party", "Party"],
  ["boxes", "pc", "#3f86d8", "PC", "PC"],
  ["pokemon", "pokedex", "#2f9e8a", "Pokémon", "Pokémon"],
  ["items", "Potion", "#4aa3c9", "Items", "Items"],
  ["moves", "TM01", "#cf4f86", "Moves", "Moves"],
  ["map", "Town Map", "#41a85f", "Map", "Map"],
  ["trainers", "Vs Recorder", "#d4a017", "Trainers", "Trainers"],
  ["team", "versus", "#f08c2e", "Team Builder", "Team"],
  ["journal", "Journal", "#8a62c4", "Journal", "Log"],
] as const;

/** With a game player, Home (the game and the cards around it) is the first tile of the bar: the way back from any screen, with a game up or not (the owner, 2026-12-14: with no game
 *  loaded, Party and the others left no way back but the logo, which no one tried). Without a player there is no Home page, and the old Play tile (DeSmuME mode) is at the right. */
const HOME_TILE = ["play", "ds", "#5a6fa8", "Home", "Home"] as const;

/** Home is not one of TABS: it is its own tile, only where there is a game player. */
type Tab = (typeof TABS)[number][0] | "play";

/** The page the address names; with none, Home (the game and the cards around it) where there is a game player, else the Party screen. */
const tabFromAddress = (home: Tab): Tab =>
  location.hash === "#play" ? "play" : TABS.find(([id]) => `#${id}` === location.hash)?.[0] ?? home;

/** The window's size, kept up to date. */
function useWindowSize() {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const onResize = () => setSize((old) => { const next = read(); return old.width === next.width && old.height === next.height ? old : next; });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return size;
}

/** How often to look for changes, by where the run is read from. The example never changes. */
const REFRESH_MS = { preview: 5000, live: 2000, example: 60000 };

/** Where the run comes from: the website's own, the shared example, or the local design preview. */
export type Mode = keyof typeof REFRESH_MS;
const CHOSEN_RUN = "soul-link-preview-run";

export function PreviewApp({ mode = "preview", onLogOut, onSwitchAccount, onAdmin, onHome, onReconnect, onNewRun, onDeleteRun, onRenameRun, runPage, setupNeeded = false, maxRuns, onRunShown, emulator }: {
  /** The most runs a player may be in: the run list says how many they have, and offers no new one at the limit. */
  maxRuns?: number;
  /** Told which run is on show, when it first is and each time it changes (the website keeps the rest of the page in step). */
  onRunShown?: (id: string) => void;
  /** Opens the admin dashboard. Only given to the administrator. */
  onAdmin?: () => void;
  /** Back to the start page, for someone looking at the example. */
  onHome?: () => void;
  /** The game folder needs the browser's OK again: one click here does it. */
  onReconnect?: () => void;
  mode?: Mode;
  /** Deletes the whole run. Without it there is no trash can. */
  onDeleteRun?: () => Promise<void>;
  onRenameRun?: (name: string) => Promise<void>;
  /** Starts or joins another run. Without it the run list has no button for that. */
  onNewRun?: () => void;
  /** Signs the player out, on the website. */
  onLogOut?: () => void;
  /** Signs out and goes to Discord's own screen, where another account can be chosen. */
  onSwitchAccount?: () => void;
  /** What the settings menu's Run page holds: the invite, connecting the game and leaving. */
  runPage?: ReactNode;
  /** The player's game isn't connected yet, so the screens point them to the steps. */
  setupNeeded?: boolean;
  /** The game player for the column on the right (told whether that column is on show, so a hidden game can pause). Without it the column is left free for DeSmuME's own window. */
  emulator?: (visible: boolean, partner: { name: string; female: boolean; lead?: number | null; myLead?: number | null } | null, where: PlayPlace) => ReactNode;
}) {
  const [chosen, setChosen] = useState(() => localStorage.getItem(`${CHOSEN_RUN}:${mode}`) ?? "");
  const [run, setRun] = useState<RunData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Every run seen so far, so going back to one is instant. */
  const seen = useRef(new Map<string, RunData>());
  // The latest choice, so a slow reply for another run is ignored.
  const wanted = useRef(chosen);

  const refresh = useCallback(async () => {
    const asked = wanted.current;
    try {
      const next = await loadRun(asked);
      seen.current.set(next.run.id, next);
      // Asked for a run this page can't show (the example, or one that's gone): show the one it
      // gave, not a screen that waits for the other forever.
      if (asked && next.run.id !== asked && asked === wanted.current) {
        wanted.current = next.run.id;
        setChosen(next.run.id);
        localStorage.setItem(`${CHOSEN_RUN}:${mode}`, next.run.id);
      }
      if (asked !== wanted.current) return;
      setPartnerName(next.partner.name);
      setRun(next);
      setProblem(null);
    } catch (error) {
      setProblem((error as Error).message);
    }
  }, [mode]);
  useEffect(() => {
    wanted.current = chosen;
    refresh();
    const timer = setInterval(() => document.visibilityState === "visible" && refresh(), REFRESH_MS[mode]);
    return () => clearInterval(timer);
  }, [chosen, refresh, mode]);

  // The other runs are fetched ahead of time.
  useEffect(() => {
    for (const other of run?.runs ?? []) {
      if (!seen.current.has(other.id)) {
        loadRun(other.id).then((next) => seen.current.set(next.run.id, next)).catch(() => {});
      }
    }
  }, [run]);

  const shown = run?.run.id;
  useEffect(() => { if (shown) onRunShown?.(shown); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchRun = (id: string) => {
    localStorage.setItem(`${CHOSEN_RUN}:${mode}`, id);
    wanted.current = id;
    const kept = seen.current.get(id);
    if (kept) {
      setPartnerName(kept.partner.name);
      setRun(kept);
    }
    setChosen(id);
  };

  const data = useMemo(() => run && fromRun(run), [run]);
  // The page is not drawn until what its cards are made from has arrived: the run, and the game's map (the level cap and the next key trainer come out of it). Drawn without it they
  // came in a moment after the rest of the page (the owner: "page should not load until that is already loaded"). Only for the first showing: later the frame stays put.
  const pack = useMapPack(data?.game ?? "");
  const shownOnce = useRef(false);
  const packSettled = !!pack.map || !!pack.problem;
  useEffect(() => { if (data?.game) { try { localStorage.setItem(LAST_GAME, data.game); } catch { /* not kept */ } } }, [data?.game]);
  if (!data || (!packSettled && !shownOnce.current)) {
    return <Loading kind="page" label="Loading your run" problem={problem} />;
  }
  shownOnce.current = true;
  // The frame stays put when the run changes; only the screen inside starts afresh.
  return <Screens data={data} mode={mode} problem={problem} refresh={refresh} runPage={runPage} setupNeeded={setupNeeded} emulator={emulator} onNewRun={onNewRun} onDeleteRun={onDeleteRun} onRenameRun={onRenameRun} maxRuns={maxRuns}
    onSwitchRun={switchRun} switching={!!chosen && chosen !== data.runId} onLogOut={onLogOut} onSwitchAccount={onSwitchAccount}
    onAdmin={onAdmin} onHome={onHome} onReconnect={onReconnect} />;
}

/** The current run's name, opening a list of every run you're in. */
function RunSwitcher({ state, onSwitch, onNewRun, onRename, onDelete, maxRuns }: {
  state: State; onSwitch: (id: string) => void; onNewRun?: () => void; onRename?: (name: string) => Promise<void>; onDelete?: () => Promise<void>;
  /** The most runs a player may be in. Past it there is no button for another, only the reason. */
  maxRuns?: number;
}) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current!.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div ref={box} className="relative mx-auto flex min-w-0 max-w-full">
      <button type="button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}
        className="group/run flex h-full min-w-0 max-w-64 max-sm:max-w-36 items-center gap-2 rounded-lg border-2 border-white/60 bg-[#0b1226]/75 px-3 py-1 transition hover:-translate-y-px hover:border-white hover:bg-[#2a3e74] hover:shadow-[0_3px_0_#0b1226] active:translate-y-0 active:shadow-none aria-expanded:border-white aria-expanded:bg-[#2a3e74]">
        <Icon name="map" />
        <span className="on-color truncate">{state.runName}</span>
        <Icon name="right" className="size-4 shrink-0 rotate-90 transition-transform group-hover/run:translate-y-0.5 group-aria-expanded/run:-rotate-90" />
      </button>
      {open && (
        <div className="panel absolute left-0 top-full z-40 mt-2 w-[22rem] p-2 text-ink max-sm:fixed max-sm:inset-x-2 max-sm:top-24 max-sm:w-auto">
          <p className="eyebrow px-2 pb-1">Your runs</p>
          {/* Three runs show at once; the rest scroll. */}
          <ul className="no-scrollbar max-h-[11rem] space-y-1 overflow-y-auto">
            {state.runs.map((run) => (
              <li key={run.id}>
                {/* The row is a div so the pencil beside the name can be a real button. */}
                <div role="button" tabIndex={0} aria-current={run.id === state.runId}
                  onClick={() => { setOpen(false); onSwitch(run.id); }}
                  onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen(false); onSwitch(run.id); } }}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-lg border-2 px-2 py-1.5 text-left ${run.id === state.runId ? "border-ink bg-warn-soft" : "border-line bg-white hover:border-ink"}`}>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate">{run.name}</span>
                      {run.id === state.runId && onRename && (
                        <button type="button" aria-label="Rename this run" title="Rename this run"
                          onClick={(event) => { event.stopPropagation(); setOpen(false); setRenaming(true); }}
                          className="grid size-5 shrink-0 place-items-center rounded border-2 border-ink/70 bg-white hover:bg-raised">
                          <Icon name="edit" className="size-3" />
                        </button>
                      )}
                      {run.id === state.runId && onDelete && (
                        <button type="button" aria-label="Delete this run" title="Delete this run"
                          onClick={(event) => { event.stopPropagation(); setOpen(false); setDeleting(true); }}
                          className="grid size-5 shrink-0 place-items-center rounded border-2 border-ink/70 bg-white text-bad hover:bg-bad-soft">
                          <Icon name="trash" className="size-3" />
                        </button>
                      )}
                    </span>
                    <span className="block truncate text-muted">{gameTitle(run.game)} · {run.mode === "nuzlocke" ? MODES.nuzlocke.title : `${MODES.soullink.title} with ${run.partner}`}</span>
                  </span>
                  {run.id === state.runId && <Icon name="check" className="size-4 text-good" />}
                </div>
              </li>
            ))}
          </ul>
          {onNewRun && (
            <>
              <hr className="my-2 border-t-2 border-line" />
              {maxRuns !== undefined && state.runs.length >= maxRuns ? (
                <p className="rounded-lg border-2 border-dashed border-line bg-raised px-2 py-1.5 text-muted">
                  You're in {state.runs.length} of {maxRuns} runs, the most you can be. Leave or delete one to start or join another.
                </p>
              ) : (
                <button type="button" onClick={() => { setOpen(false); onNewRun(); }}
                  className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg border-2 border-dashed border-line bg-white px-2 py-1.5 text-left hover:border-ink">
                  <Icon name="plus" className="size-5 shrink-0" /><span className="min-w-0 flex-1">Start or join a run</span>
                  {maxRuns !== undefined && <span className="shrink-0 text-muted">{state.runs.length} of {maxRuns}</span>}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {renaming && onRename && <RenameRunDialog runName={state.runName} onRename={onRename} onClose={() => setRenaming(false)} />}
      {deleting && onDelete && (
        <DeleteRunDialog runName={state.runName} onDelete={onDelete} onClose={() => setDeleting(false)}
          alone={isAlone(state)} solo={isSolo(state)} />
      )}
    </div>
  );
}

/** Nobody else is in this run: a Nuzlocke, or a Soul Link no partner has joined. */
const isAlone = (state: State) => {
  const run = state.runs.find((one) => one.id === state.runId);
  return isSolo(state) || run?.partner === "No partner yet";
};

/** The three tiles at the right of the bar (you, Settings, your partner) are at least this wide in every tier that shows words under the pictures: a short name ("Ash") made the account tile a narrow sliver
 *  beside Settings, and a name is short as often as not. */
const RIGHT_TILE = "group-data-[bar=wide]/bar:min-w-[5.5rem] group-data-[bar=full]/bar:min-w-[5.5rem] group-data-[bar=short]/bar:min-w-[5.5rem]";

/** A player's Discord picture, or one of Discord's own default ones. */
function DiscordIcon({ url, fallback }: { url: string | null; fallback: number }) {
  return <img src={url ?? `https://cdn.discordapp.com/embed/avatars/${fallback}.png`} alt=""
    className="size-9 rounded-full border-2 border-[#10182c] bg-[#5865f2]" />;
}

/** Your partner, drawn as one more menu item: their name under a signal that
    shows whether they're playing. */
function PartnerTag({ state }: { state: State }) {
  const status = state.partnerOnline ? "is playing" : "is away";
  return (
    <div className={`menu-tile partner-tile flex flex-col items-center gap-0.5 px-2 pb-1.5 pt-0.5 ${RIGHT_TILE}`} title={`${PARTNER} ${status}`}>
      <span className="grid size-8 place-items-center">
        <NavIcon name={state.partnerOnline ? "signal" : "nosignal"} className="size-6" />
      </span>
      <span className="max-w-24 truncate text-sm">{PARTNER}<span className="sr-only"> {status}</span></span>
    </div>
  );
}

/** You: your Discord picture, with a menu under it for logging out. */
function AccountMenu({ state, mode, onLogOut, onSwitchAccount, onHome, onAdmin }: {
  state: State;
  mode: Mode;
  onAdmin?: () => void;
  onLogOut?: () => void;
  onSwitchAccount?: () => void;
  onHome?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current!.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);
  const { name, avatar_url } = state.players.mine;
  // The local design preview has no accounts: it just shows who the made-up player is.
  if (!onLogOut && mode === "preview") {
    return (
      <div className={`menu-tile flex flex-col items-center gap-0.5 px-2 pb-1.5 pt-0.5 ${RIGHT_TILE}`} aria-label={`Preview as ${name}`}>
        <span className="grid size-8 place-items-center"><DiscordIcon url={avatar_url} fallback={0} /></span>
        <span className="max-w-28 truncate text-sm">{name}</span>
      </div>
    );
  }
  // Someone looking at the example isn't signed in; this is how they would.
  if (!onLogOut) {
    return (
      <>
        {onHome && (
          <button type="button" onClick={onHome} className="menu-tile flex flex-col items-center gap-0.5 px-2 pb-1.5 pt-0.5">
            <span className="grid size-8 place-items-center"><Icon name="left" className="size-6" /></span>
            <span className="whitespace-nowrap text-sm">Back</span>
          </button>
        )}
        <a href="/auth/discord/login" className="menu-tile flex flex-col items-center gap-0.5 px-2 pb-1.5 pt-0.5">
          <span className="grid size-8 place-items-center"><DiscordIcon url={null} fallback={0} /></span>
          <span className="whitespace-nowrap text-sm">Sign in</span>
        </a>
      </>
    );
  }
  return (
    <div ref={box} className="menu-tile-wrap relative flex">
      <button type="button" aria-haspopup="true" aria-expanded={open} aria-label={`Your account, ${name}`}
        onClick={() => setOpen(!open)}
        className={`menu-tile flex flex-col items-center gap-0.5 px-2 pb-1.5 pt-0.5 ${RIGHT_TILE} ${open ? "bg-white/20!" : ""}`}>
        <span className="grid size-8 place-items-center"><DiscordIcon url={avatar_url} fallback={0} /></span>
        <span className="max-w-28 truncate text-sm">{name}</span>
      </button>
      {open && (
        <div className="panel absolute left-0 top-full z-40 mt-3 w-64 overflow-hidden text-ink max-sm:left-auto max-sm:right-0">
          <div className="nav-title flex items-center gap-2 px-3 py-2">
            <DiscordIcon url={avatar_url} fallback={0} />
            <span className="min-w-0">
              <span className="block truncate">{name}</span>
              <span className="block text-[#9fc6f0]">Discord</span>
            </span>
          </div>
          <div className="space-y-1.5 p-2">
            {onAdmin && (
              <Button className="w-full justify-start!" onClick={() => { setOpen(false); onAdmin(); }}>Admin dashboard</Button>
            )}
            <Button className="w-full justify-start!" onClick={() => { setOpen(false); onLogOut(); }}>
              <NavIcon name="exit" className="size-6" />Log out
            </Button>
            {onSwitchAccount && (
              <Button className="w-full justify-start!" onClick={() => { setOpen(false); onSwitchAccount(); }}>
                <Icon name="swap" className="size-6" />Switch account
              </Button>
            )}
            {/* What each does, so nobody logs out of everything by accident. */}
            <p className="px-1 text-sm leading-snug text-muted">
              Logging out only signs this browser out. Your runs and everything in them stay, and so does the sign-in on your other devices.
              {onSwitchAccount ? " Switch account logs out and lets you pick another Discord account." : ""}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function Screens({ data, mode, problem, refresh, onSwitchRun, onNewRun, onDeleteRun, onRenameRun, maxRuns, switching, onLogOut, onSwitchAccount, onAdmin, onHome, onReconnect, runPage, setupNeeded, emulator }: {
  maxRuns?: number;
  setupNeeded?: boolean;
  emulator?: (visible: boolean, partner: { name: string; female: boolean; lead?: number | null; myLead?: number | null } | null, where: PlayPlace) => ReactNode;
  onAdmin?: () => void;
  onHome?: () => void;
  onReconnect?: () => void;
  onDeleteRun?: () => Promise<void>;
  onRenameRun?: (name: string) => Promise<void>;
  onNewRun?: () => void;
  onLogOut?: () => void;
  onSwitchAccount?: () => void;
  switching: boolean;
  data: Omit<State, "toast">;
  mode: Mode;
  runPage?: ReactNode;
  problem: string | null;
  refresh: () => Promise<void>;
  onSwitchRun: (id: string) => void;
}) {
  const [toast, setToast] = useState<State["toast"]>(null);
  // Rule changes show at once, while the database catches up.
  const [saving, setSaving] = useState<Partial<State["rules"]>>({});
  const state: State = useMemo(
    () => ({ ...data, rules: { ...data.rules, ...saving }, toast }), [data, saving, toast]);

  const say = useCallback((icon: IconName, text: string) =>
    setToast({ id: Date.now(), icon, text }), []);

  // Says so when a pair falls while the page is open.
  const alreadyFallen = useRef<{ run: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    const fallen = data.bonds.filter((bond) => bond.fallen);
    const before = alreadyFallen.current?.run === data.runId ? alreadyFallen.current.ids : null;
    const fresh = before && fallen.find((bond) => !before.has(bond.id));
    alreadyFallen.current = { run: data.runId, ids: new Set(fallen.map((bond) => bond.id)) };
    if (fresh) say("grave", `${data.mons[fresh.mine].nickname} and ${data.mons[fresh.theirs].nickname} fell.`);
  }, [data, say]);

  /** Saves what a player did, then reads the run back from the database. */
  const dispatch = useCallback(async (action: Action) => {
    const run = data.runId;
    try {
      switch (action.type) {
        case "link":
          await send("link", run, { mine: gameKey(action.mine), theirs: gameKey(action.theirs) });
          say("link", "Linked.");
          break;
        case "unlink":
          await send("unlink", run, { id: action.id });
          say("close", "Link removed.");
          break;
        case "missed":
          await send("missed", run, { area: action.area, missed: action.missed });
          break;
        case "fall":
          await send("fall", run, { id: action.id });
          break;
        case "revive":
          await send("revive", run, { id: action.id });
          say("check", "Restored. That faint doesn't count.");
          break;
        case "blame":
          await send("blame", run, { id: action.id, first: action.first });
          break;
        case "startRun":
          await send("rules", run, { rules: {}, confirm: true });
          say("check", "The run has begun!");
          break;
        case "rules":
          setSaving((now) => ({ ...now, ...action.rules }));
          try {
            await send("rules", run, { rules: action.rules });
            await refresh();
          } finally {
            // Forget only what this save covered, unless it has changed again since.
            setSaving((now) => Object.fromEntries(Object.entries(now)
              .filter(([key, value]) => action.rules[key as keyof typeof action.rules] !== value)));
          }
          return;
      }
      await refresh();
    } catch (error) {
      say("alert", (error as Error).message);
    }
  }, [data.runId, refresh, say]);

  const home: Tab = emulator ? "play" : "party";
  const [emuNode] = useState(() => { const node = document.createElement("div"); node.style.display = "contents"; return node; });
  const [tab, setTabNow] = useState<Tab>(() => tabFromAddress(home));
  /** The tab the player asked for, at once (the bar lights it as soon as it is pressed); `tab` follows when its screen is ready, and until then the one before stays on show. */
  const [wantedTab, setWantedTab] = useState<Tab>(tab);
  const [opening, startOpening] = useTransition();
  const tabNow = useRef(tab);
  useLayoutEffect(() => { tabNow.current = tab; });
  /** Where the game is when the page goes to or from Home, so it can fly from there to where it ends up (the effect below the settings). */
  const flightFrom = useRef<DOMRect | null>(null);
  const setTab = useCallback((next: Tab) => {
    if (emulator && (tabNow.current === "play") !== (next === "play")) {
      const box = (emuNode.firstElementChild as HTMLElement | null)?.getBoundingClientRect();
      flightFrom.current = box && box.width > 0 && box.height > 0 ? box : null;
    }
    setWantedTab(next);
    // The pressed tab lights at once (above). A light screen that is here is drawn in the same go. A heavy one (the long lists: Moves took a quarter of a second drawn in one go, with the tab
    // not yet lit) or one still on its way is drawn alongside, in pieces the page can be used between, and replaces the one you were on when it is all there.
    if (LIGHT_SCREENS.has(next) && tabIsHere(next)) setTabNow(next);
    else startOpening(() => setTabNow(next));
  }, [emulator, emuNode]);
  // Once the page has settled, every other screen is fetched in the background (screens.tsx), so a tab is open the moment it is pressed.
  useEffect(() => {
    const timer = setTimeout(prefetchScreens, 1500);
    return () => clearTimeout(timer);
  }, []);
  // The game player: with one given, Home has the game big in the middle, and on every other tab it is docked in a column on the right, below the bar (it is one player that is
  // moved between the two, so it never stops), or put away behind a handle on the right edge. With none given this is the old DeSmuME mode, which squeezes the whole app left.
  const [emuMode, setEmuMode] = useRemembered<"on" | "off">(emulator ? "emu-dock" : "emu", emulator ? "on" : "off", ["on", "off"]);
  const [emuSize, setEmuSize] = useRemembered<EmuSize>("emu-size", "medium", EMU_SIZES);
  const onPlayPage = !!emulator && tab === "play";
  /** A game is up (loading or playing): without one there is nothing to dock. */
  const [gameUp, setGameUp] = useState(false);
  const windowSize = useWindowSize();
  /** How tall the top bar is (it is two rows on a narrower window): the column starts under it. */
  const [barHeight, setBarHeight] = useState(107);
  const dockRoom = { width: windowSize.width, height: windowSize.height, header: barHeight };
  const [dockPreference, setDockPreference] = useDockPreference();
  const dockPx = dockWidth(dockRoom, dockPreference);
  const roomForDock = windowSize.width >= DOCK_MIN_WINDOW;
  const docked = !!emulator && gameUp && !onPlayPage && roomForDock && emuMode === "on";
  const putAway = !!emulator && gameUp && !onPlayPage && !docked;
  const emu = emulator ? docked : emuMode === "on";
  /** What is kept free on the right of the window, in pixels: the column, or the handle of a game put away (DeSmuME mode: the emulator's room). */
  const reserve = emulator ? (docked ? dockPx : putAway ? DOCK_HANDLE_PX : 0) : emu ? EMU_WIDTHS[emuSize] : 0;
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const settle = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const slot = onPlayPage && stage ? stage : dock;
    if (slot && emuNode.parentElement !== slot) {
      slot.appendChild(emuNode);
      // The game is sized for where it is now at once, so its flight ends at its real size.
      settle.current?.();
    }
  }, [onPlayPage, stage, dock, emuNode]);
  // "Play here" on the Run page (and in the banner) asks for the game player.
  useEffect(() => {
    const open = () => {
      setEmuMode("on");
      setMenu(null);
      if (emulator) { history.replaceState(null, "", "#play"); setTab("play"); scrollToTop(); }
    };
    window.addEventListener(OPEN_PLAY, open);
    return () => window.removeEventListener(OPEN_PLAY, open);
  }, [setEmuMode, emulator]);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.emu = reserve > 0 ? "on" : "off";
    root.style.setProperty("--emu-right", `${reserve}px`);
    // Screens that fit themselves to the window measure again.
    window.dispatchEvent(new Event("resize"));
    return () => { delete root.dataset.emu; root.style.removeProperty("--emu-right"); };
  }, [reserve]);
  const [settings, changeSettings] = useSettings();
  const [menu, setMenu] = useState<Page | null>(null);
  /** The floating "your game isn't connected" notice was put away. */
  const [setupAway, setSetupAway] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [linker, setLinker] = useState<{ start?: string } | null>(null);
  const [rulesLater, setRulesLater] = useState(false);
  // Nothing open for one run carries over to another.
  useEffect(() => {
    setOpen(null);
    setLinker(null);
    setSpecies(null);
    setRulesLater(false);
    setSaving({});
    setMapFocus(null);
    setMovesFocus(null);
    setItemsFocus(null);
    setMoveSheet(null);
    setItemSheet(null);
    setShopSheet(null);
  }, [data.runId]);
  const reducedMotion = useReducedMotion();
  const motion = settings.motion && !reducedMotion;
  // The game flies between the middle of Home and the column (FLIP: it is already where it ends up, so it is drawn back where it was and let go). `flightFrom` was taken when the
  // tab was chosen; the screen is not painted between that and this frame, so there is no flash of the game in its new place.
  useLayoutEffect(() => {
    const from = flightFrom.current;
    flightFrom.current = null;
    if (!from || !motion) return;
    let flight: Animation | undefined;
    const frame = requestAnimationFrame(() => {
      const panel = emuNode.firstElementChild as HTMLElement | null;
      const to = panel?.getBoundingClientRect();
      if (!panel || !to || to.width < 1 || to.height < 1) return;
      panel.style.zIndex = "45";
      flight = panel.animate([
        { transformOrigin: "0 0", transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
        { transformOrigin: "0 0", transform: "none" },
      ], { duration: FLIGHT_MS, easing: "cubic-bezier(0.22, 0.8, 0.2, 1)" });
      const done = () => { panel.style.zIndex = ""; };
      flight.onfinish = done;
      flight.oncancel = done;
    });
    return () => { cancelAnimationFrame(frame); flight?.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a flight is for going to or from Home, and nothing else
  }, [onPlayPage]);

  useEffect(() => {
    const follow = () => setTab(tabFromAddress(home));
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [home, setTab]);
  useEffect(() => {
    paintBackdrop(settings.backdrop);
  }, [settings.backdrop]);
  useEffect(() => {
    document.documentElement.dataset.motion = motion ? "on" : "off";
    document.documentElement.dataset.shadow = settings.textShadow ? "on" : "off";
  }, [motion, settings.textShadow]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const goTo = (next: Tab) => {
    setMapFocus(null);
    setMovesFocus(null);
    setItemsFocus(null);
    history.replaceState(null, "", `#${next}`);
    setTab(next);
    scrollToTop();
  };
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    // The bar is laid out by its own width, not the window's: in DeSmuME mode the app has only the left of the window, so a window
    // width says nothing about how much room it has. The tier goes on the bar (data-bar) for the classes below to read.
    const watcher = new ResizeObserver(() => {
      const bar = header.current!;
      document.documentElement.style.setProperty("--header-height", `${bar.offsetHeight}px`);
      setBarHeight(bar.offsetHeight);
      const phone = window.innerWidth < 640;
      const width = bar.clientWidth;
      const single = !phone && width >= BAR_SINGLE;
      bar.dataset.row = single ? "single" : "double";
      bar.dataset.bar = phone ? "phone" : single ? (width >= BAR_WIDE ? "wide" : "short") : width >= BAR_FULL ? "full" : width >= BAR_SHORT ? "short" : "icons";
      bar.dataset.tabs = !phone && !single && width >= BAR_SHORT ? "labels" : "icons";
    });
    watcher.observe(header.current!);
    return () => watcher.disconnect();
  }, []);
  /** Every window over the screen: a pair's sheet, the linker, and a Pokémon's, a move's, an item's or a shop's page (they stack: an item's page opens over a Pokémon's, which stays
      under it). Going to another screen closes all of them, whichever one it was asked from (the owner: "clicking show on map for a pokemon or item should close any open modal windows"):
      a page left open over the map would hide it. */
  const closeSheets = useCallback(() => {
    setOpen(null);
    setLinker(null);
    setSpecies(null);
    setMoveSheet(null);
    setItemSheet(null);
    setShopSheet(null);
  }, []);
  const openBond = useCallback((id: string) => setOpen(id), []);
  // A place asked for from another screen, which the map opens on.
  const [mapFocus, setMapFocus] = useState<{ place?: string; bond?: string; item?: string; at: number } | null>(null);
  const openArea = useCallback((place: string, bond?: string) => {
    closeSheets();
    setMapFocus({ place, bond, at: Date.now() });
    history.replaceState(null, "", "#map");
    setTab("map");
    scrollToTop();
  }, [closeSheets]);
  const openItem = useCallback((item: string) => {
    closeSheets();
    setMapFocus({ item, at: Date.now() });
    history.replaceState(null, "", "#map");
    setTab("map");
    scrollToTop();
  }, [closeSheets]);
  // The moves an ability named, which the Moves tab shows alone.
  const [movesFocus, setMovesFocus] = useState<{ title: string; moves: number[]; at: number } | null>(null);
  const openMoves = useCallback((title: string, moves: number[]) => {
    setMovesFocus({ title, moves, at: Date.now() });
    setMapFocus(null);
    // Whatever was open over the old screen is closed, since a move can be asked for from any of them.
    closeSheets();
    history.replaceState(null, "", "#moves");
    setTab("moves");
    scrollToTop();
  }, [closeSheets]);
  // The items a page named (the one a Pokémon holds), which the Items tab shows alone.
  const [itemsFocus, setItemsFocus] = useState<{ title: string; items: number[]; at: number } | null>(null);
  const openItems = useCallback((title: string, items: number[]) => {
    closeSheets();
    setItemsFocus({ title, items, at: Date.now() });
    setMapFocus(null);
    history.replaceState(null, "", "#items");
    setTab("items");
    scrollToTop();
  }, [closeSheets]);
  // One move's page, a window over the current screen.
  const [moveSheet, setMoveSheet] = useState<number | null>(null);
  const openMove = useCallback((move: number) => setMoveSheet(move), []);
  // One item's page, a window over the current screen.
  const [itemSheet, setItemSheet] = useState<number | null>(null);
  const openItemPage = useCallback((item: number) => setItemSheet(item), []);
  // One shop's stock, a window over the current screen.
  const [shopSheet, setShopSheet] = useState<number | null>(null);
  const openShop = useCallback((shop: number) => setShopSheet(shop), []);
  const openTrainer = useCallback((number: number) => {
    closeSheets();
    showTrainer(number);
    setMapFocus(null);
    history.replaceState(null, "", "#trainers");
    setTab("trainers");
    scrollToTop();
  }, [closeSheets]);
  const openLinker = useCallback((start?: string) => setLinker({ start }), []);
  // A Pokémon's page, open over whatever screen asked for it.
  const [species, setSpecies] = useState<SpeciesFocus | null>(null);
  const openSpecies = useCallback((focus: SpeciesFocus) => setSpecies(focus), []);
  const preview = useMemo(
    () => ({ state, dispatch, motion, settings, openBond, openLinker, openArea, openItem, openTrainer, openSpecies, openMoves, openMove, openItemPage, openShop, openItems }),
    [state, dispatch, motion, settings, openBond, openLinker, openArea, openItem, openTrainer, openSpecies, openMoves, openMove, openItemPage, openShop, openItems]);

  return (
    <PreviewContext.Provider value={preview}>
      <CapProvider>
      {/* Always this one box, so switching DeSmuME mode on or off changes how it looks and never remounts the screens: plain, it
          adds nothing to the layout; in the mode it is the frame down the left of the window. */}
      <div className={!emulator && emu ? "emu-frame" : "contents"}>
      {/* On a phone it scrolls away, and the menu moves to the bottom of the screen. */}
      <header ref={header} data-bar="wide" className="top-bar group/bar sticky top-0 z-20 text-white max-sm:static">
        <HeaderSky game={state.game} settings={{ ...settings, movingBar: settings.movingBar && !reducedMotion }} />
        <div className="relative mx-auto flex max-w-[112rem] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 max-sm:justify-center max-sm:px-2 group-data-[row=single]/bar:grid group-data-[row=single]/bar:grid-cols-[auto_1fr_auto]">
          {/* The two sides are equally wide, so the menu stays in the middle. The
              run's name sits halfway between the logo and the menu. */}
          {/* The mark and the run switcher never get narrower than this (the mark is about 19 rem wide, the switcher keeps about 8): when the bar is too narrow for the account menu beside them, it drops to the next line instead. */}
          <div className="flex min-w-[27.5rem] flex-1 items-center gap-3 group-data-[row=single]/bar:min-w-0 max-sm:min-w-0 max-sm:flex-none">
            <GameLogo game={state.game} home={emulator ? { current: onPlayPage, onClick: () => goTo("play") } : undefined} />
            <div className="flex min-w-0 flex-1 items-stretch gap-2">
              <RunSwitcher state={state} onSwitch={onSwitchRun} onNewRun={onNewRun} onRename={onRenameRun} onDelete={onDeleteRun} maxRuns={maxRuns} />
            </div>
          </div>

          <nav aria-label="Screens" className={`menu-bar order-last grid w-full ${emulator ? "grid-cols-10" : "grid-cols-9"} gap-1 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-30 max-sm:rounded-none! max-sm:bg-[#0b1226]! group-data-[row=single]/bar:order-none group-data-[row=single]/bar:flex group-data-[row=single]/bar:w-auto group-data-[row=single]/bar:justify-self-center`}>
            {(emulator ? [HOME_TILE, ...TABS] : TABS).map(([id, item, color, label, short]) => (
              <button key={id} type="button" onClick={() => goTo(id)} aria-current={wantedTab === id ? "page" : undefined}
                onPointerEnter={() => prefetchTab(id)} onFocus={() => prefetchTab(id)} onTouchStart={() => prefetchTab(id)}
                aria-label={label} title={label} style={{ "--tile": color } as CSSProperties}
                className="menu-tile flex min-w-0 flex-col items-center gap-0.5 px-1 pb-1.5 pt-0.5 group-data-[bar=wide]/bar:px-2">
                {/* A bag sprite has an empty margin, so the drawn icons are smaller to match. */}
                <span className="grid size-8 place-items-center">
                  {item === "pc" || item === "versus"
                    ? <NavIcon name={item} className="size-[22px]" />
                    : item === "ds"
                      // Home: the DS itself, the same picture the Play tile had.
                      ? <img src={menuDs} alt="" className="sprite size-6" />
                    : item === "pokedex"
                      // The Pokédex of the game's own Start menu (from the game's graphics), which the bag has no item for.
                      ? <img src={menuPokedex} alt="" className="sprite size-6" />
                      : <img src={itemUrl(item)} alt="" className="sprite size-8" />}
                </span>
                {/* Full words when there is room, short words when there is less, and none when there is hardly any. */}
                <span className="hidden whitespace-nowrap text-sm group-data-[bar=phone]/bar:inline group-data-[bar=short]/bar:inline">{short}</span>
                <span className="hidden whitespace-nowrap text-sm group-data-[bar=full]/bar:inline group-data-[bar=wide]/bar:inline">{label}</span>
              </button>
            ))}
          </nav>

          <div className="flex items-stretch gap-3 max-sm:gap-1.5 group-data-[row=single]/bar:justify-self-end">
          <div className="menu-bar flex items-stretch gap-1">
            <AccountMenu state={state} mode={mode} onLogOut={onLogOut} onSwitchAccount={onSwitchAccount} onHome={onHome} onAdmin={onAdmin} />
            {([
              // Home is the first tile of the screens (and the logo), so with a game player there is no Play tile here; without one, the old DeSmuME-mode tile stays.
              ...(emulator ? [] : [["ds", "DeSmuME", "DeSmuME mode: squeeze the app to the left so the emulator can sit on the right", emu, () => setEmuMode(emu ? "off" : "on")] as const]),
              ["gear", "Settings", "Settings", false, () => setMenu("bar")] as const,
            ]).map(([icon, label, title, pressed, onClick]) => (
              <button key={label} type="button" aria-label={title} title={title} aria-pressed={pressed} onClick={onClick}
                className={`menu-tile flex flex-col items-center justify-center gap-0.5 px-2 pb-1.5 pt-0.5 ${RIGHT_TILE} ${pressed ? "bg-white/20!" : ""}`}>
                <span className="grid size-8 place-items-center">
                  {icon === "ds" ? <img src={menuDs} alt="" className="sprite size-6" /> : <Icon name={icon} className="size-6" />}
                </span>
                <span className="text-sm max-sm:sr-only group-data-[bar=icons]/bar:sr-only">{label}</span>
              </button>
            ))}
            {!isSolo(state) && <PartnerTag state={state} />}
          </div>
          </div>
        </div>
      </header>

      {/* Everything under the bar: with the game docked it keeps the room on the right free (and gives it back when the game goes Home or is put away). */}
      <div className="app-body" style={emulator ? { paddingRight: reserve } : undefined}>
      {/* Not shown while the helper or the browser player is reading the game: the folder it would ask about is not in use. It floats over the corner of the page and takes no room
          in it (the owner, 2026-12-14: it pushed the whole page down, and on Home, where the game is chosen, it sent the player to the page they were on): never on Home where there is
          a game player, and it can be put away (until the page is loaded again). */}
      {setupNeeded && runPage && !setupAway && !(emulator && onPlayPage) && state.players.mine.via !== "helper" && state.players.mine.via !== "emulator" && (
        <aside role="status" className="panel fixed bottom-4 left-4 z-40 flex max-w-sm flex-wrap items-center gap-x-3 gap-y-2 p-3 pr-11 max-sm:inset-x-2 max-sm:bottom-28 max-sm:max-w-none">
          <span>{onReconnect ? "Your game folder needs one click to reconnect." : "Your game isn't connected yet."}</span>
          {onReconnect
            ? <Button variant="primary" onClick={onReconnect}>Reconnect</Button>
            : emulator
              ? <><Button variant="primary" onClick={() => window.dispatchEvent(new Event(OPEN_PLAY))}>Play here</Button><Button onClick={() => setMenu("run")}>Other ways</Button></>
              : <Button variant="primary" onClick={() => setMenu("run")}>Set it up</Button>}
          {onReconnect && <Button onClick={() => setMenu("run")}>Setup help</Button>}
          {/* The browser asks once; on its answer the page is remembered, so this is the last time. */}
          {onReconnect && <span className="basis-full text-sm text-muted">When Chrome asks, choose <b className="text-ink">Allow on every visit</b> and you won't be asked again.</span>}
          <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => setSetupAway(true)} className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-lg hover:bg-black/10">
            <Icon name="close" className="size-4" />
          </button>
        </aside>
      )}

      {problem && <p role="alert" className="panel mx-auto mt-4 max-w-xl bg-bad-soft! p-3 text-center">{problem}</p>}

      <main aria-busy={opening || undefined} className={tab === "play" ? "play-main px-3 pb-3 pt-4 max-sm:px-2 max-sm:pb-24" : tab === "boxes" ? "px-3 pt-[18px] max-sm:px-2 max-sm:pb-24"
        : tab === "map" ? "px-3 pt-[18px] max-sm:px-2 max-sm:pb-24"
        : tab === "party" ? "party-main mx-auto max-w-6xl px-4 pb-4 pt-5 max-sm:px-2" : "mx-auto max-w-6xl px-4 pb-4 pt-8 max-sm:px-2"}>
        <div key={state.runId} className={`run-view ${switching ? "run-leaving" : ""}`}>
        <Suspense fallback={<Loading label="Opening the screen" />}>
        <ErrorBoundary key={tab}>
        {tab === "play" && emulator && <PlayPage stage={setStage} goTo={goTo} />}
        {tab === "party" && <Camp goTo={goTo} />}
        {tab === "trainers" && <Trainers />}
        {tab === "team" && <TeamBuilder />}
        {tab === "boxes" && <Boxes />}
        {tab === "pokemon" && <Pokemon />}
        {tab === "items" && <Items key={itemsFocus?.at ?? 0} focus={itemsFocus} />}
        {tab === "moves" && <Moves key={movesFocus?.at ?? 0} focus={movesFocus} />}
        {tab === "map" && <MapScreen key={mapFocus?.at ?? 0} focus={mapFocus} />}
        {tab === "journal" && <Journal />}
        </ErrorBoundary>
        </Suspense>
        </div>
      </main>
      {/* The PC screen fills the window exactly, so nothing goes below it. */}
      {tab !== "boxes" && tab !== "map" && tab !== "play" && (
        <p className={`on-color px-4 pb-24 text-center max-sm:pb-28 ${tab === "party" ? "party-note" : ""}`}>
          {mode === "example"
            ? <>This is an example run, the same for everyone. <a href="/auth/discord/login" className="underline">Sign in with Discord</a> to start your own.</>
            : mode === "preview" ? "Design preview of a mock run. The live site is unchanged." : null}
        </p>
      )}

      <div role="status" className="pointer-events-none fixed left-0 right-[var(--emu-right,0px)] bottom-20 z-40 flex justify-center px-4 max-sm:bottom-28">
        {state.toast && (
          <p key={state.toast.id} className="panel rise flex items-center gap-2.5 px-4 py-2">
            <Icon name={state.toast.icon} className="size-5 text-accent" />{state.toast.text}
          </p>
        )}
      </div>
      </div>

      {/* Each window has a boundary of its own (their files are fetched in the background, so they are nearly always here already): one still on its way must not take away another that is open. */}
      {open && <Suspense fallback={null}><PairSheet key={open} id={open} onClose={() => setOpen(null)} /></Suspense>}
      {species && <Suspense fallback={null}><SpeciesSheet focus={species} onClose={() => setSpecies(null)} /></Suspense>}
      {menu && <Suspense fallback={null}><SettingsMenu start={menu} settings={settings} onChange={changeSettings} onClose={() => setMenu(null)} runPage={runPage} emuSize={emulator ? undefined : emuSize} onEmuSize={emulator ? undefined : setEmuSize} /></Suspense>}
      {!state.rulesSet && !rulesLater && !menu && <Suspense fallback={null}><RuleSetup onLater={() => setRulesLater(true)} /></Suspense>}
      {linker && <Suspense fallback={null}><Linker start={linker.start} onClose={() => setLinker(null)} /></Suspense>}
      {shopSheet !== null && <ShopModal shop={shopSheet} onClose={() => setShopSheet(null)} />}
      {itemSheet !== null && <Suspense fallback={null}><ItemModal item={itemSheet} onClose={() => setItemSheet(null)} /></Suspense>}
      {moveSheet !== null && <Suspense fallback={null}><MoveModal move={moveSheet} onClose={() => setMoveSheet(null)} /></Suspense>}
      </div>
      {/* The game player: in the column below the bar while it is docked, slid away behind its handle while it is put away, and out of sight when there is no game or it is Home
          (where it is in the middle of the page). It stays mounted in all three (paused when not shown), so nothing is ever lost by moving it. */}
      {emulator && <div className="emu-dock" data-state={docked ? "open" : putAway ? "closed" : "off"} style={{ "--dock-width": `${dockPx}px` } as CSSProperties} ref={setDock} />}
      {docked && DOCK_FRACTIONAL && (
        <DockGrip pixels={dockPx - DOCK_EXTRA_PX} most={dockMaxPixels(dockRoom)} top={barHeight + DOCK_TOP_GAP_PX}
          height={Math.min((dockPx - DOCK_EXTRA_PX) * 1.5 + DOCK_CHROME_PX, windowSize.height - barHeight - DOCK_TOP_GAP_PX - 12)}
          onChange={setDockPreference} onReset={() => setDockPreference(null)} />
      )}
      {putAway && (
        <button type="button" aria-label="Bring the game back" className="emu-handle" onClick={roomForDock ? () => setEmuMode("on") : () => goTo("play")}>
          <Icon name="left" className="size-5" /><Icon name="pad" className="size-6" />
        </button>
      )}
      {emulator && createPortal(emulator(docked || onPlayPage, !isSolo(state) && state.players.theirs.name ? { name: state.players.theirs.name, female: state.players.theirs.gender === 1, lead: leadOf(state, "theirs"), myLead: leadOf(state, "mine") } : null,
        { place: onPlayPage ? "stage" : "dock", onHide: () => setEmuMode("off"), onExpand: () => goTo("play"), onActive: setGameUp, settle }), emuNode)}
      </CapProvider>
    </PreviewContext.Provider>
  );
}
