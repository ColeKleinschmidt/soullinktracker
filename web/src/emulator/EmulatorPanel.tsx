// Play the game here: the Nintendo DS game runs in this page (the emulator core in emulator/, in a worker of its own), the tracker follows it, and nothing has to be
// installed. It sits in the column on the right, or in the middle of the Home page. The player brings their own copy of the game; it stays in this browser.
import { Loading } from "../preview/Loading";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { apiBase, apiKind } from "../preview/api";
import { DOCK_BOTTOM_PX, DOCK_CHROME_PX, DOCK_FRACTIONAL, DOCK_MIN_PIXELS, type PlayPlace } from "../preview/emu";
import { Icon, type IconName } from "../preview/icons";
import { Button } from "../preview/parts";
import type { SyncStatus } from "../lib/sync";
import { AudioOut } from "./audioOut";
import { ControlsDialog } from "./ControlsDialog";
import { useInGameMenu } from "./useInGameMenu";
import { useScreenPlates } from "./useScreenPlates";
import { TradeController } from "./tradeController";
import { BattleController } from "./battleController";
import { followerBitmap, prefetchFollower } from "./followerArt";
import { SavesDialog, type GameAction } from "./SavesDialog";
import { isBlank, looksLikeSave, toDsv, toRaw } from "./dsv";
import { BIT, keyName, type Button as DsButton, type Hotkey } from "./input";
import { browserId, cloud, cloudAvailable } from "./cloud";
import { describeFailure, isBusy, library, sha1, sizeWords, storageRoom, supported, type RomEntry, type SaveRecord } from "./library";
import { describeRom, formatBytes, gameName } from "./rom";
import { EmulatorSession } from "./session";
import { canFollow } from "./tracked";
import { useEmulatorSettings } from "./settings";
import { NORMAL_STEP, SPEED_STEPS, clampStep, speedLabel } from "./speed";
import { fastReadout } from "./fastReadout";
import { continueFrom, forgetResume, rememberResume, resumeNotes, topScreenOf, type ResumeNote } from "./resume";
import { ago, autoSlotFor, firstFreeSlot, hashBytes, isAuto, nextQuickSlot, readStateFile, resumableState, slotId, slotNumber, stateFile, stateKey, type KeptSave, type SlotId, type StateRecord } from "./states";

/** How often the game's state is kept by itself while it is played: often, so a page that is reloaded or closed (which cannot finish a save as it goes) loses a few seconds of play and the
 *  picker's Continue is there (a state every minute left the first minute of a game with none: the card said "Nothing saved yet", and Play started it over). */
const AUTO_STATE_EVERY_MS = 20_000;
/** A new automatic place is started this long after the newest one was; in between the newest is kept up to date (see autoSlotFor), so the five places stay about this far apart. */
const AUTO_STATE_SPACING_MS = 55_000;
/** A game that has only just started is at its title screen, which is not worth keeping over a state from the game before. */
const AUTO_STATE_AFTER_MS = 30_000;

/** After the game saves, how long to wait for another save before sending the game's save to the account (a few in a row go as one). */
const SEND_SAVE_AFTER_MS = 20_000;

/** A press of the Fast Forward button shorter than this is a tap (it turns Fast Forward on or off); a longer one is a hold. */
const FAST_TAP_MS = 250;

/** The Play page: the game may be as wide as this, and the cards beside it keep at least this much each (the page puts them on either side of the game). */
const STAGE_MAX_PX = 790;
const STAGE_RAIL_MIN_PX = 330;
/** On Home everything fits the window (the owner: "everything is vertically a bit too long and goes off the bottom of the monitor"): with the cards beside it the stage is exactly as
 *  tall as the window leaves room for (CSS), and the game is as big as fits in that, under which the strip of buttons goes (this tall before there is one to measure). */
const STAGE_BOTTOM_PX = 14;
const STAGE_STRIP_PX = 50;

/** (What is around the screen in the docked panel is `DOCK_CHROME_PX`, in emu.ts: the page sizes the column from it.) */
const CHROME_FULL_SCREEN_PX = 70;

interface Playing {
  id: string;
  file: Blob;
  title: string;
  code: string;
  /** What the file was called, and whether its program is not one the tracker checked (see `gameName`). */
  fileName?: string;
  custom?: boolean;
  tracked: boolean;
  /** Whether playing together in the game is on for this file (rom.ts `programPrint`). */
  together: boolean;
  /** Whether our own following Pokémon are drawn in this game: its table says so (a game with following Pokémon of its own, as HeartGold and SoulSilver have, has none of ours). */
  followers: boolean;
  /** The player's own first Pokémon is drawn too (not where the game has its own: then only the partner's is). */
  ownFollower: boolean;
}

/** The speed button's words: the speed the game is set to, or while Fast Forward is on what it is really running at ("Fast 400%": it goes as fast as the computer allows, which is not always the same). */
function SpeedText({ fast, set }: { fast: boolean; set: string }) {
  const percent = useSyncExternalStore(fastReadout.subscribe, fastReadout.get);
  return <>{fast ? (percent > 0 ? `Fast ${percent}%` : "Fast") : set}</>;
}

function IconButton({ icon, label, onClick, pressed = false, disabled = false, quiet = false, compact = false, children }: {
  icon: IconName;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  /** No tooltip: beside the other tabs the game's buttons are pictures and nothing else. */
  quiet?: boolean;
  /** A little smaller (the two buttons at the top of the docked game). */
  compact?: boolean;
  children?: ReactNode;
}) {
  return (
    <button type="button" title={quiet ? undefined : label} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}
      className={`inline-flex items-center justify-center gap-1 rounded-lg border-2 px-1.5 transition active:translate-y-0.5 disabled:opacity-45 ${compact ? "h-7 min-w-7" : "h-8 min-w-8"} ${
        pressed ? "border-ink bg-action text-white" : "border-ink bg-white text-ink shadow-[0_2px_0_#1c2947] hover:bg-raised"}`}>
      <Icon name={icon} className={compact ? "size-4" : "size-5"} />
      {children}
    </button>
  );
}

/** A small window that opens above the bar, and closes when the player clicks anywhere else. */
function Popup({ onClose, children, className = "", below = false }: { onClose: () => void; children: ReactNode; className?: string; below?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) onClose(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", escape); };
  }, [onClose]);
  return <div ref={ref} role="menu" className={`panel absolute z-10 p-2 ${below ? "top-full mt-2" : "bottom-full mb-2"} ${className}`}>{children}</div>;
}

/** The DS's buttons on the screen, for a phone or tablet. */
function VirtualPad({ onMask }: { onMask: (mask: number) => void }) {
  const held = useRef(new Map<number, DsButton>());
  const send = () => onMask([...held.current.values()].reduce((mask, button) => mask | (1 << BIT[button]), 0));
  const press = (button: DsButton) => ({
    onPointerDown: (event: ReactPointerEvent) => { event.preventDefault(); (event.target as Element).setPointerCapture?.(event.pointerId); held.current.set(event.pointerId, button); send(); },
    onPointerUp: (event: ReactPointerEvent) => { held.current.delete(event.pointerId); send(); },
    onPointerCancel: (event: ReactPointerEvent) => { held.current.delete(event.pointerId); send(); },
  });
  const key = (button: DsButton, label: string, extra = "") => (
    <button key={button} type="button" aria-label={label} {...press(button)} onContextMenu={(event) => event.preventDefault()}
      className={`grid touch-none select-none place-items-center rounded-lg border-2 border-ink bg-white text-ink shadow-[0_2px_0_#1c2947] active:translate-y-0.5 active:bg-raised active:shadow-none ${extra}`}>{label}</button>
  );
  // Small enough to fit the narrowest the game gets (a 256 pixel screen): the D-pad and the four face buttons are 28 pixels a button, Select and Start between them.
  const small = "size-7";
  return (
    <div className="grid w-full max-w-[262px] gap-1.5" aria-label="Buttons on the screen">
      <div className="flex justify-between">{key("l", "L", "h-7 w-14")}{key("r", "R", "h-7 w-14")}</div>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-1">
        <div className="grid grid-cols-3 gap-0.5">
          <span />{key("up", "↑", small)}<span />
          {key("left", "←", small)}<span />{key("right", "→", small)}
          <span />{key("down", "↓", small)}<span />
        </div>
        <div className="grid justify-items-center gap-1">{key("select", "Select", "h-7 px-1")}{key("start", "Start", "h-7 px-1")}</div>
        <div className="grid grid-cols-3 gap-0.5">
          <span />{key("x", "X", small)}<span />
          {key("y", "Y", small)}<span />{key("a", "A", small)}
          <span />{key("b", "B", small)}<span />
        </div>
      </div>
    </div>
  );
}

/** The address of the live line to the site (rooms: tracker/rooms.py; room.ts), or null when there is nobody to hear it: the signed-in site names the player's key, the design preview's
 *  stand-in server needs none. */
function roomAddress(player: string | null): string | null {
  const socket = `${location.origin.replace(/^http/, "ws")}${apiBase()}/ws`;
  if (player) return `${socket}?key=${encodeURIComponent(player)}`;
  return apiKind() === "preview" ? socket : null;
}

/** What to say, while playing, when the browser's storage is held by another tab of the site (see library.ts). */
const HELD_NOTE = "Another tab of this site is holding this browser's saves, so nothing is being kept. Close or reload that tab. Meanwhile, download your save from the menu.";

export function EmulatorPanel({ player, visible, partner = null, where }: {
  /** Whether the game is in the column beside the other tabs or in the middle of the Play page, and how to hide the column or open the page (absent: the column). */
  where?: PlayPlace;
  /** The other player of the run, to draw over the game when they are in the same place (null: none to draw). */
  partner?: { name: string; female: boolean; lead?: number | null; myLead?: number | null } | null;
  /** Who is signed in, for uploading the game's progress to the run (null: nobody, so the tracker does not follow this game). */
  player: string | null;
  /** The panel is on show. Hidden, the game is paused, so it does not run unseen. */
  visible: boolean;
}) {
  const [settings, change] = useEmulatorSettings();
  const root = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const importer = useRef<HTMLInputElement>(null);
  const audio = useRef<AudioOut | null>(null);
  const session = useRef<EmulatorSession | null>(null);
  /** The page's half of a trade with the partner (tradeController.ts), made with each session. */
  const trade = useRef<TradeController | null>(null);
  const [tradeNow, setTradeNow] = useState<TradeController | null>(null);
  /** The page's half of a challenge to a battle with the partner (battleController.ts), made with each session. */
  const battle = useRef<BattleController | null>(null);
  const [battleNow, setBattleNow] = useState<BattleController | null>(null);
  const current = useRef<Playing | null>(null);
  const settingsNow = useRef(settings);
  settingsNow.current = settings;
  const pausedNow = useRef(false);
  const fastNow = useRef(false);
  /** Until when the sound is left alone: for a moment after the speed, a pause or fast-forward changes, the buffer is empty and that is not a problem. */
  const soundGraceUntil = useRef(0);
  // Save states: the ones kept for the game on show (a copy in a ref for the keys, which are set up once), and what is going on with them.
  const statesNow = useRef<StateRecord[]>([]);
  const startedAt = useRef(0);
  const resumedFrom = useRef(false);
  /** The game was just moved by a load: the next automatic state starts a new place, so what was in the newest one is kept. */
  const startNewAuto = useRef(false);
  /** Which automatic place is being kept up to date, and since when (see autoSlotFor). */
  const autoPlace = useRef<{ slot: SlotId; since: number } | null>(null);
  const busyNow = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stateFiler = useRef<HTMLInputElement>(null);
  /** The latest of the functions the keys call (the keys are wired once, when a game starts, and would otherwise call the first render's). */
  const actions = useRef({ quickSave: () => undefined as void, quickLoad: () => undefined as void, nextSlot: () => undefined as void, auto: () => Promise.resolve(), flush: (_leaving: boolean) => Promise.resolve() });
  // The game's own save on the player's account (cloud.ts): whether it is kept, what is waiting to be sent, what the account is known to hold, what to say once the game is on, and the
  // question when two computers have saved differently.
  const cloudOn = settings.cloudSave && cloudAvailable(player);
  const cloudOnNow = useRef(false);
  cloudOnNow.current = cloudOn;
  const waitingToSend = useRef<{ id: string; title: string; code: string; modified: number; bytes: Uint8Array; hash: string } | null>(null);
  const sendTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const accountHolds = useRef(new Map<string, string>());
  const startNote = useRef<string | null>(null);
  const choose = useRef<((choice: "account" | "browser" | null) => void) | null>(null);
  const [which, setWhich] = useState<{ title: string; accountAt: number; browserAt: number } | null>(null);

  const [phase, setPhase] = useState<"idle" | "loading" | "playing">("idle");
  const [game, setGame] = useState<Playing | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** Why save states are not being kept (see `keptFailed`): in the Saves window until one is kept or it is dismissed, and over the game for a few seconds when it first happens. */
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  const [problemOver, setProblemOver] = useState(false);
  const problemNow = useRef<string | null>(null);
  const problemTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [roms, setRoms] = useState<RomEntry[]>([]);
  /** For the kept games' cards: each game's own save as kept, and the note of where its newest automatic state is (resume.ts). */
  const [kept, setKept] = useState<Record<string, KeptSave | null>>({});
  const [notes, setNotes] = useState<Record<string, ResumeNote>>({});
  /** The browser's storage is held by another tab of the site (one from before an update): the kept games cannot be listed, and nothing is kept, until it is closed or reloaded. */
  const [held, setHeld] = useState(false);
  const [uplink, setUplink] = useState<{ status: SyncStatus; state: string | null } | null>(null);
  const [partnerOnline, setPartnerOnline] = useState(false);
  const [, setSavedAt] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [fastHeld, setFastHeld] = useState(false);
  /** Fast Forward left on (the toggle key or a tap on its button) as against held. */
  const [fastLatched, setFastLatched] = useState(false);
  const fastPressedAt = useRef(0);
  const [pads, setPads] = useState(0);
  const [focused, setFocused] = useState(false);
  const [size, setSize] = useState(256);
  const [fullscreen, setFullscreen] = useState(false);
  const [soundBreaking, setSoundBreaking] = useState(false);
  const [popup, setPopup] = useState<"speed" | "sound" | null>(null);
  const [states, setStates] = useState<StateRecord[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savesOpen, setSavesOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  const [importing, setImporting] = useState<Uint8Array | null>(null);
  /** What adding a state from a file did, shown in the Saves window itself (the toast is behind it): the words, and the slot it went into. */
  const [stateAdded, setStateAdded] = useState<{ text: string; slot: SlotId | null } | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [coarse, setCoarse] = useState(() => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);

  pausedNow.current = paused;
  const fastOn = fastHeld || fastLatched;
  fastNow.current = fastOn;
  const playing = phase === "playing";
  const scale = SPEED_STEPS[settings.step];
  const idle = phase === "idle";
  /** In the middle of the Play page (big), not in the column beside the other tabs. */
  const stage = where?.place === "stage";
  const strip_ = useRef<HTMLDivElement>(null);
  const whereNow = useRef(where);
  whereNow.current = where;
  // The page docks the game only while one is up (loading or playing).
  useEffect(() => { whereNow.current?.onActive?.(phase !== "idle"); }, [phase]);

  const refresh = useCallback(() => {
    if (!supported()) return;
    library.roms().then(async (all) => {
      const saves: Record<string, KeptSave | null> = {};
      await Promise.all(all.map(async (rom) => {
        const save = await library.save(rom.id).catch(() => null);
        saves[rom.id] = save ? { modified: save.modified, hash: save.hash } : null;
      }));
      setRoms(all);
      setKept(saves);
      setNotes(resumeNotes());
      setHeld(false);
    }, (failure) => { setRoms([]); setHeld(isBusy(failure)); });
  }, []);
  // The kept games are listed at the start, and again each time the game is closed (what it left behind changes the cards).
  useEffect(() => { if (phase === "idle") refresh(); }, [phase, refresh]);
  useEffect(() => {
    audio.current ??= new AudioOut();
    // The sound breaking up (most of a second of it short) means the computer is not keeping up. While paused or fast-forwarding there is no sound to be short of.
    audio.current.onHealth = (health) => {
      (window as unknown as { __soundHealth?: unknown }).__soundHealth = health;
      setSoundBreaking(health.short > 60 && !pausedNow.current && !fastNow.current && performance.now() > soundGraceUntil.current);
    };
    return () => { session.current?.destroy(); session.current = null; void audio.current?.close(); audio.current = null; };
  }, []);

  // The screen's size: the largest whole-number multiple of the DS's 256 by 384 that fits (so the pixels stay crisp), or the largest that fits if not even one does.
  const paint = (pixels: number, panelWidth: boolean) => {
    // Straight onto the page as well as into the state: the page asks for this as soon as it has moved the game (see `settle`), and its flight must end at the size it settles at.
    if (host.current) host.current.style.width = `${pixels + 6}px`;
    if (strip_.current) strip_.current.style.maxWidth = `${pixels + 6}px`;
    if (panelWidth && root.current) root.current.style.width = `${pixels + 6}px`;
  };
  /** The widest picture that fits and is a whole number of the DS's own pixels on the screen itself, not just in the page's units (on a screen scaled to 125 or 150 percent a width that
   *  is two of the game's pixels in the page's units comes out uneven in the screen's: some pixels wider than others, which is not crisp). If not even one fits, what fits. */
  const crisp = (fit: number) => {
    const ratio = window.devicePixelRatio || 1;
    const times = Math.floor((fit * ratio) / 256 + 1e-6);
    return times >= 1 ? (256 * times) / ratio : Math.floor(fit);
  };
  const measure = () => {
    const element = root.current;
    if (!element || element.clientWidth < 1) return;
    const full = !!document.fullscreenElement;
    let pixels: number;
    if (stage && !full) {
      // The middle of Home: as wide as the cards beside it leave room for (all the width on a narrow window, where they go underneath), and as tall as it is itself, which with the
      // cards beside it is the height the window leaves (CSS: the same with a game and without one), less the strip of buttons under the screen. Whole multiples of the DS's screen when
      // one is hardly smaller than what fits, else what fits.
      const wide = innerWidth >= 1100;
      const room = Math.min(STAGE_MAX_PX, wide ? innerWidth - 2 * STAGE_RAIL_MIN_PX - 80 : innerWidth - 24) - 6;
      const strip = strip_.current?.offsetHeight ?? STAGE_STRIP_PX;
      const height = wide ? element.offsetHeight : innerHeight - (element.getBoundingClientRect().top + scrollY) - STAGE_BOTTOM_PX;
      // The screen's own 3 px border each side, and the gap between the screen and the strip.
      const high = (height - 8 - strip - 6) * (256 / 384);
      const fit = Math.max(256, Math.min(room, high));
      const whole = crisp(fit);
      pixels = whole >= fit * 0.93 ? whole : Math.floor(fit);
    } else {
      // Docked: the panel's own padding (4 px each side) and the screen's border (3 px each side) are not the picture; the column is below the bar, so the height is what is left under it.
      const top = full ? 0 : element.getBoundingClientRect().top;
      const high = full ? innerHeight - CHROME_FULL_SCREEN_PX : innerHeight - top - DOCK_CHROME_PX - DOCK_BOTTOM_PX;
      const fit = Math.min(element.clientWidth - 8 - 6, high * (256 / 384));
      const whole = Math.floor(fit / 256);
      // What fits, to the pixel: the column is as wide as the page chose or the player dragged it to (emu.ts), drawn smoothly when that is not a whole multiple. (Off: whole multiples only, as before.)
      pixels = DOCK_FRACTIONAL ? Math.max(DOCK_MIN_PIXELS, Math.floor(fit)) : whole >= 1 ? 256 * whole : Math.max(128, Math.floor(fit));
    }
    paint(pixels, stage && !full);
    setSize(pixels);
  };
  const measureRef = useRef(measure);
  measureRef.current = measure;
  // A size that is not a whole multiple of the game's own is drawn at the next whole multiple up and shown smoothly (CSS: data-smooth); a whole one stays as it was, sharp from the game's size.
  const smooth = DOCK_FRACTIONAL && size % 256 !== 0;
  const drawnAt = smooth ? Math.min(4, Math.ceil(size / 256)) : 1;
  useEffect(() => { if (playing) session.current?.setResolution(drawnAt); }, [drawnAt, playing]);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const run = () => measureRef.current();
    run();
    const watcher = new ResizeObserver(run);
    watcher.observe(element);
    // The strip's own height (its lines of text wrap, or change) is part of what the game's height is worked out from.
    if (strip_.current) watcher.observe(strip_.current);
    addEventListener("resize", run);
    document.addEventListener("fullscreenchange", run);
    return () => { watcher.disconnect(); removeEventListener("resize", run); document.removeEventListener("fullscreenchange", run); };
  }, [stage, playing]);
  // The page moves the game between the middle of Home and the column, and asks for it to be sized for where it has got to as soon as it has moved.
  useEffect(() => {
    const settle = where?.settle;
    if (!settle) return;
    settle.current = () => measureRef.current();
    return () => { settle.current = null; };
  }, [where?.settle]);
  useEffect(() => {
    const onFullscreen = () => setFullscreen(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", onFullscreen);
    const query = matchMedia?.("(pointer: coarse)");
    const onPointer = () => setCoarse(!!query?.matches);
    query?.addEventListener("change", onPointer);
    return () => { document.removeEventListener("fullscreenchange", onFullscreen); query?.removeEventListener("change", onPointer); };
  }, []);

  // What the player has chosen, passed on to the running game.
  useEffect(() => { audio.current?.setVolume(settings.volume, settings.muted || (settings.muteFast && fastOn)); }, [settings.volume, settings.muted, settings.muteFast, fastOn]);
  useEffect(() => { soundGraceUntil.current = performance.now() + 3000; session.current?.setSpeed(scale, fastOn); if (!fastOn) fastReadout.report(null); }, [scale, fastOn, phase]);
  // A window over the game (controls, saves, the partner): the game gets no buttons and the hotkeys are quiet, so a button pressed to choose a key is only that.
  const windowOpen = controlsOpen || savesOpen;
  useEffect(() => { session.current?.setSuspended(windowOpen); }, [windowOpen, phase]);
  useEffect(() => { session.current?.setControls(settings.controls); }, [settings.controls]);
  // A page that cannot be seen (another tab, a minimised window) is not drawn: the game goes on, and so does its sound.
  useEffect(() => {
    const tell = () => {
      session.current?.setShown(document.visibilityState === "visible");
      // Leaving the page is the likeliest moment for it to be closed: keep where the game is.
      if (document.visibilityState === "hidden") { void actions.current.auto(); void actions.current.flush(true); }
    };
    // Closing the tab does not always say it was hidden first.
    const leave = () => void actions.current.flush(true);
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", tell);
    tell();
    return () => { document.removeEventListener("visibilitychange", tell); window.removeEventListener("pagehide", leave); };
  }, [phase]);
  // Hidden or paused, the game stands still (and the tracker stops hearing from it: the site says so).
  // The other player is drawn over the game when they are where this player is: who they are goes to the game's worker, and their steps come down the live line.
  const partnerName = partner?.name ?? "";
  const partnerFemale = partner?.female ?? false;
  // Meeting the partner is a menu inside the game (inGameMenu.ts): the worker draws it, these decide what it says.
  const menu = useInGameMenu({ session, trade: tradeNow, battle: battleNow, partner: partnerName, online: partnerOnline, playing, hotkey: settings.controls.hotkeys.partnerMenu.keys.map(keyName)[0] ?? null });
  // The level cap on the game's own party screen and the link on its summary are drawn by the worker over the game's bottom screen (screenPlates.ts).
  useScreenPlates({ session, partner: partnerName, playing });
  const menuApi = useRef(menu);
  menuApi.current = menu;
  useEffect(() => {
    session.current?.setPartner(playing && settings.showPartner && partnerName ? { name: partnerName, female: partnerFemale } : null);
  }, [playing, settings.showPartner, partnerName, partnerFemale]);
  // The first Pokémon of each of us follows behind, drawn over the game from the game's own party icons (the worker finds them in the game file).
  const partnerLead = partner?.lead ?? null;
  // The Pokémon that follows is the one the game says is in front now (read from its memory a few times a second), not what the site last heard, which is seconds late.
  const [liveParty, setLiveParty] = useState<{ species: number[]; lead: number | null } | null>(null);
  const myLead = liveParty ? liveParty.lead : partner?.myLead ?? null;
  // Ours are drawn only for a game whose table takes them (a game with following Pokémon of its own has its own).
  const followersOn = playing && settings.showFollowers && !!game?.followers;
  // (And the player's own only where the game has none of its own.)
  const ownLead = game?.ownFollower ? myLead : null;
  useEffect(() => {
    const live = session.current;
    live?.setFollowers(followersOn, ownLead, partnerLead);
    if (!live || !followersOn) return;
    // The pictures come from another site: one that does not arrive (a moment without a connection) is asked for again a few times.
    let stopped = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const fetchArt = (species: number, tries: number) => {
      void followerBitmap(species).then((bitmap) => {
        if (stopped || session.current !== live) { bitmap?.close(); return; }
        if (bitmap) live.sendFollowerArt(species, bitmap);
        else if (tries < 5) timers.push(setTimeout(() => fetchArt(species, tries + 1), 2000 * (tries + 1)));
      });
    };
    for (const species of new Set([ownLead, partnerLead])) if (species) fetchArt(species, 0);
    // The rest of the party's pictures are fetched now, so that the one put in front next is there the moment it is.
    for (const species of liveParty?.species ?? []) if (species) prefetchFollower(species);
    return () => { stopped = true; timers.forEach(clearTimeout); };
  }, [followersOn, ownLead, partnerLead, liveParty?.species.join(",")]);
  // The saves window holds the game too: the moment it opened on is the moment a state saved from it is of.
  useEffect(() => {
    soundGraceUntil.current = performance.now() + 3000;
    session.current?.setPaused(paused || !visible || savesOpen);
    if (phase === "playing" && (paused || !visible)) void actions.current.auto();
  }, [paused, visible, phase, savesOpen]);
  // The game has the keyboard as soon as it is on show (it cannot take it before: the screen is hidden until the game has started).
  useEffect(() => { if (phase === "playing") host.current?.querySelector("canvas")?.focus({ preventScroll: true }); }, [phase]);
  // An automatic save state every minute while the game is being played (it costs the game about one frame: see squeeze.ts).
  useEffect(() => {
    if (!playing || !settings.resume) return;
    const every = setInterval(() => { if (!pausedNow.current && document.visibilityState === "visible") void actions.current.auto(); }, AUTO_STATE_EVERY_MS);
    return () => clearInterval(every);
  }, [playing, settings.resume]);

  const stop = useCallback(() => {
    void actions.current.flush(false);
    session.current?.destroy();
    session.current = null;
    trade.current = null;
    battle.current = null;
    host.current?.replaceChildren();
    current.current = null;
    statesNow.current = [];
    resumedFrom.current = false;
    startNewAuto.current = false;
    autoPlace.current = null;
    clearTimeout(toastTimer.current);
    setGame(null); setLiveParty(null); setUplink(null); setPartnerOnline(false); setTradeNow(null); setBattleNow(null); setSavedAt(null); setPaused(false); setFastHeld(false); setFastLatched(false); setPopup(null);
    setStates([]); setCanUndo(false); setToast(null); setSavesOpen(false);
    problemNow.current = null; clearTimeout(problemTimer.current); setSaveProblem(null); setProblemOver(false);
  }, []);

  const hotkey = useCallback((which: Hotkey) => {
    const now = settingsNow.current;
    if (which === "faster") change({ step: clampStep(now.step + 1) });
    else if (which === "slower") change({ step: clampStep(now.step - 1) });
    else if (which === "normalSpeed") change({ step: NORMAL_STEP });
    else if (which === "pause") setPaused((was) => !was);
    else if (which === "fastForwardToggle") setFastLatched((was) => !was);
    else if (which === "mute") change({ muted: !now.muted });
    else if (which === "fullscreen") void toggleFullscreen();
    else if (which === "quickSave") actions.current.quickSave();
    else if (which === "quickLoad") actions.current.quickLoad();
    else if (which === "nextSlot") actions.current.nextSlot();
    else if (which === "partnerMenu") session.current?.meetMenu();
  }, [change]);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      setNote("This browser wouldn't go full screen.");
    }
  }

  // Save states -------------------------------------------------------------------------------

  /** A short message over the game, with a button if there is something to do about it. */
  function flash(text: string, action?: { label: string; run: () => void }, milliseconds = 3200) {
    clearTimeout(toastTimer.current);
    setToast({ text, action });
    toastTimer.current = setTimeout(() => setToast(null), action ? Math.max(milliseconds, 6000) : milliseconds);
  }

  const refreshStates = useCallback((id: string) => {
    if (!supported()) return;
    library.states(id).then((all) => {
      if (current.current?.id !== id) return;
      statesNow.current = all;
      setStates(all);
    }, (failure) => {
      // Not swallowed: a window that shows eight empty slots because the list could not be read looks like "no states", which is not what is wrong.
      console.warn("The saved states could not be read:", failure);
      if (current.current?.id !== id) return;
      const why = describeFailure(failure);
      raiseProblem(why.kind === "busy" ? HELD_NOTE : `The browser wouldn't list the saved states (${why.name}), so the Saves window may show them as empty.`, false);
    });
  }, []);

  /** Takes a snapshot and keeps it in a slot. `say` is what to tell the player when it is kept (null: nothing, as for the automatic ones). */
  async function keepState(slot: SlotId, say: string | null): Promise<boolean> {
    const now = current.current;
    const live = session.current;
    if (!now || !live) return false;
    if (!supported()) { if (say) flash("This browser can't keep save states."); return false; }
    const shot = await live.saveState(true);
    if (!shot) { if (say) flash("The state of the game couldn't be saved."); return false; }
    try {
      await library.putState({ key: stateKey(now.id, slot), game: now.id, slot, at: shot.at, bytes: shot.bytes, saveHash: shot.saveHash ?? undefined, thumb: shot.picture, title: now.title });
    } catch (failure) {
      // The player pressing a key or a button is told at once; a state kept by itself fails quietly (said once, not every 20 seconds).
      const words = await failureWords(failure, say !== null);
      raiseProblem(words, say !== null);
      return false;
    }
    clearProblem();
    if (isAuto(slot)) void noteResume(now.id, shot.at, shot.saveHash ?? undefined, shot.picture);
    refreshStates(now.id);
    if (say) flash(say);
    return true;
  }

  /** Why a state could not be kept, in words that say what really happened. (Every failure used to say "out of room, delete one you don't need", also to a player with no states.) */
  async function failureWords(failure: unknown, manual: boolean): Promise<string> {
    console.warn("A save state could not be kept:", failure);
    const why = describeFailure(failure);
    if (why.kind === "busy") return HELD_NOTE;
    if (why.kind === "room") {
      const room = await storageRoom();
      const limits = room ? ` (it allows ${sizeWords(room.quota)} and ${sizeWords(room.used)} is used)` : "";
      return `This browser says it has no room left for this site${limits}. ${statesNow.current.length ? "Delete a state you don't need, or free some space on this computer." : "Free some space on this computer's drive."}`;
    }
    return `The browser wouldn't keep the state (${why.name}). ${manual ? "Try again." : "It will try again in a moment."}`;
  }

  /** Shows why states are not being kept: in the Saves window, and over the game for a few seconds when it first happens (or each time, if the player asked for the state). */
  function raiseProblem(words: string, loud: boolean) {
    const was = problemNow.current;
    problemNow.current = words;
    setSaveProblem(words);
    if (!loud && was) return;
    setProblemOver(true);
    clearTimeout(problemTimer.current);
    problemTimer.current = setTimeout(() => setProblemOver(false), 10_000);
  }
  function clearProblem() {
    if (problemNow.current === null) return;
    problemNow.current = null;
    clearTimeout(problemTimer.current);
    setSaveProblem(null);
    setProblemOver(false);
  }

  /** What the picker's card for this game says it will continue from: the newest automatic state (see resume.ts). */
  async function noteResume(game: string, at: number, saveHash: string | undefined, picture: Blob | null) {
    rememberResume(game, { at, saveHash, picture: picture ? await topScreenOf(picture) : null });
  }

  /** One save state job at a time: saving or loading while another is under way would race it. */
  async function oneAtATime(work: () => Promise<void>) {
    if (busyNow.current) return;
    busyNow.current = true;
    setBusy(true);
    try { await work(); } finally { busyNow.current = false; setBusy(false); }
  }

  const saveSlot = (slot: SlotId) => oneAtATime(async () => { await keepState(slot, `Saved to slot ${slotNumber(slot)}.`); });

  const loadRecord = (record: StateRecord) => oneAtATime(async () => {
    const live = session.current;
    if (!live) return;
    const result = await live.loadState(record.bytes);
    if (!result.ok) { flash("That state couldn't be loaded. The game carries on as it was."); return; }
    setCanUndo(result.canUndo);
    setSavesOpen(false);
    // The game is somewhere the player chose, not at its title: it is worth keeping from now on (so a reload a moment later still has Continue), in a place of its own.
    resumedFrom.current = true;
    startNewAuto.current = true;
    window.setTimeout(() => void actions.current.auto(), 1500);
    flash(isAuto(record.slot) ? "Went back to an automatic state." : `Loaded slot ${slotNumber(record.slot)}.`, { label: "Undo", run: () => void undoLoad() });
  });

  const undoLoad = () => oneAtATime(async () => {
    const result = await session.current?.undoLoad();
    setCanUndo(!!result?.canUndo);
    setSavesOpen(false);
    flash(result?.ok ? "Undone: back to where you were." : "There is nothing to undo.");
  });

  /** The game's state, kept by itself: into the next automatic place. Skipped while another job runs, or in the first moments of a game that began at its title screen. */
  async function autoState() {
    const now = current.current;
    if (!now || !session.current || !settingsNow.current.resume || busyNow.current) return;
    if (!resumedFrom.current && performance.now() - startedAt.current < AUTO_STATE_AFTER_MS) return;
    busyNow.current = true;
    try {
      const place = autoSlotFor(statesNow.current.filter((one) => isAuto(one.slot)), Date.now(), AUTO_STATE_SPACING_MS, autoPlace.current, startNewAuto.current);
      if (await keepState(place.slot, null)) { autoPlace.current = place; startNewAuto.current = false; }
    } finally { busyNow.current = false; }
  }

  function quickSave() { void saveSlot(slotId(settingsNow.current.quickSlot)); }
  function quickLoad() {
    const number = settingsNow.current.quickSlot;
    const record = statesNow.current.find((one) => one.slot === slotId(number));
    if (record) void loadRecord(record);
    else flash(`Slot ${number} is empty. Save to it first.`);
  }
  function nextSlot() {
    const next = nextQuickSlot(settingsNow.current.quickSlot);
    change({ quickSlot: next });
    const record = statesNow.current.find((one) => one.slot === slotId(next));
    flash(`Slot ${next}${record ? `, saved ${ago(record.at, Date.now())}` : " is empty"}.`);
  }
  actions.current = { quickSave, quickLoad, nextSlot, auto: autoState, flush: sendSave };

  async function deleteState(record: StateRecord) {
    await library.removeState(record.key).catch(() => undefined);
    refreshStates(record.game);
    if (isAuto(record.slot)) {
      // The picker's card follows the newest automatic state that is left.
      const newest = statesNow.current.filter((one) => isAuto(one.slot) && one.key !== record.key).sort((a, b) => b.at - a.at)[0];
      if (newest) void noteResume(record.game, newest.at, newest.saveHash, newest.thumb);
      else forgetResume(record.game);
    }
  }

  // The game's own save on the account ------------------------------------------------------

  /** The game saved: it goes to the account a little after the last save (a few in a row go as one), unless the account is known to hold exactly this already. */
  function queueSend(id: string, title: string, code: string, bytes: Uint8Array, modified: number) {
    if (!cloudOnNow.current) return;
    const hash = hashBytes(bytes);
    if (accountHolds.current.get(id) === hash) return;
    waitingToSend.current = { id, title, code, bytes, modified, hash };
    clearTimeout(sendTimer.current);
    sendTimer.current = setTimeout(() => void sendSave(false), SEND_SAVE_AFTER_MS);
  }

  /** Sends what is waiting now. `leaving`: the page is going away, so the request is made to outlive it. What the account refuses (too many games) is said once; a hiccup is tried again at the next save. */
  async function sendSave(leaving: boolean) {
    const job = waitingToSend.current;
    if (!job) return;
    waitingToSend.current = null;
    clearTimeout(sendTimer.current);
    if (!cloudOnNow.current) return;
    const result = await cloud.put(job.id, { title: job.title, code: job.code, modified: job.modified }, job.bytes, leaving);
    if (result === "kept") accountHolds.current.set(job.id, job.hash);
    else if (result === "failed") waitingToSend.current ??= job;
    else setNote("Your account couldn't keep this game's save. It is kept in this browser.");
  }

  /** Before a game starts: what the account holds of its save against what this browser holds. The same: nothing to do. Only the account's (a new browser): the game starts from it. Only this
   *  browser's, or the account's is this browser's own older copy: this browser's goes up. Different, from another computer: the player says which (clocks differ between computers, so
   *  their times are shown and not used to choose). Returns this browser's save as it should be started from; undefined when the player backed out. */
  async function settleWithAccount(id: string, title: string, code: string, local: SaveRecord | null, name: string): Promise<SaveRecord | null | undefined> {
    const remote = await cloud.get(id);
    if (!remote) {
      // None on the account (null), or it could not be asked (undefined): this browser's goes up when there is a way to.
      if (remote === null && local) queueSend(id, title, code, local.bytes, local.modified);
      return local;
    }
    const accountHash = hashBytes(remote.bytes);
    if (local && (local.hash ?? hashBytes(local.bytes)) === accountHash) {
      accountHolds.current.set(id, accountHash);
      return local;
    }
    // Put at "now", so that no state taken before it is started from over it (see resumableState).
    const takeTheirs = async () => {
      await library.putSave(id, remote.bytes, Date.now()).catch(() => undefined);
      accountHolds.current.set(id, accountHash);
      startNote.current = `Started from the save on your account (${ago(remote.modified, Date.now())}).`;
      return (await library.save(id).catch(() => null)) ?? null;
    };
    if (!local) return takeTheirs();
    if (remote.browser === browserId()) {
      queueSend(id, title, code, local.bytes, local.modified);
      return local;
    }
    const choice = await new Promise<"account" | "browser" | null>((resolve) => {
      choose.current = resolve;
      setWhich({ title: name, accountAt: remote.modified, browserAt: local.modified });
    });
    choose.current = null;
    setWhich(null);
    if (choice === null) return undefined;
    if (choice === "account") return takeTheirs();
    queueSend(id, title, code, local.bytes, local.modified);
    return local;
  }

  function downloadFile(bytes: Uint8Array | Blob, name: string) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart]));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  const fileName = () => (game?.title || "game").replace(/[^\w.-]+/g, " ").trim();

  async function downloadState(record: StateRecord) {
    downloadFile(await stateFile(record, current.current?.code ?? ""), `${fileName()} ${isAuto(record.slot) ? "automatic" : `slot ${slotNumber(record.slot)}`}.slstate`);
  }

  /** A state from a file goes into the first empty slot, if it is for this game. */
  async function addStateFile(files: FileList | null) {
    const file = files?.[0];
    const now = current.current;
    if (!file || !now) return;
    const tell = (text: string, slot: SlotId | null = null) => { setStateAdded({ text, slot }); flash(text); };
    const parsed = readStateFile(new Uint8Array(await file.arrayBuffer()));
    if (!parsed) { tell("That isn't a save state file from here."); return; }
    if (parsed.info.game !== now.id) { tell(`That state was made with a different copy of the game (${parsed.info.title || "another game"}), so it cannot be used with the one you are playing.`); return; }
    const slot = firstFreeSlot(statesNow.current);
    if (!slot) { tell("All eight slots are full. Delete one first."); return; }
    await library.putState({ key: stateKey(now.id, slot), game: now.id, slot, at: parsed.info.at, bytes: parsed.bytes, thumb: parsed.thumb, title: now.title })
      .then(() => { refreshStates(now.id); tell(`Added as slot ${slotNumber(slot)}. Press Load on it to go there.`, slot); }, async (failure) => tell(await failureWords(failure, true)));
  }

  /** Starts a game from its file. Called straight from the player's click, drop or key press, so the sound is allowed to start. `fresh`: from the game's own save, not from
   *  where the player left off. */
  async function launch(file: Blob, known?: RomEntry, options: { fresh?: boolean } = {}) {
    audio.current?.prepare();
    stop();
    setProblem(null);
    setNote(null);
    setPhase("loading");
    try {
      if (file instanceof File && /\.zip$/i.test(file.name)) throw new Error("That is a zip file. Unzip it and choose the .nds file inside.");
      const buffer = await file.arrayBuffer();
      const info = describeRom(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 0x200)), buffer.byteLength);
      if (!info) throw new Error("That file isn't a Nintendo DS game.");
      const id = known?.id ?? await sha1(buffer);
      if (supported()) {
        if (known) void library.played(id).then(refresh, () => undefined);
        else {
          void library.putRom({ id, title: info.title, code: info.code, size: buffer.byteLength, added: Date.now(), played: Date.now(), fileName: file instanceof File ? file.name : undefined }, file)
            .then(refresh, (failure) => { setHeld(isBusy(failure)); setNote(isBusy(failure) ? HELD_NOTE : "This browser couldn't keep the game (it is out of room), so choose it again next time."); });
        }
      }
      let saved = supported() ? await library.save(id).catch(() => null) : null;
      if (cloudOnNow.current && supported()) {
        const settled = await settleWithAccount(id, info.title, info.code, saved, gameName({ code: info.code, title: info.title, fileName: file instanceof File ? file.name : known?.fileName, custom: known?.custom }));
        if (settled === undefined) { stop(); setPhase("idle"); return; }
        saved = settled;
      }
      const playing: Playing = { id, file, title: info.title, code: info.code, fileName: file instanceof File ? file.name : known?.fileName, custom: known?.custom, tracked: false, together: false, followers: false, ownFollower: false };
      current.current = playing;
      // Where the player left off: the newest automatic state, if it is newer than the game's own save (see resumableState).
      const kept = supported() ? await library.states(id).catch(() => [] as StateRecord[]) : [];
      statesNow.current = kept;
      setStates(kept);
      const resume = !options.fresh && settingsNow.current.resume ? resumableState(kept, saved) : null;
      const again = known ?? ({ id } as RomEntry);

      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 384;
      canvas.tabIndex = 0;
      canvas.className = "emu-canvas";
      canvas.setAttribute("aria-label", "The game's two screens. Click them to use the keyboard.");
      canvas.addEventListener("focus", () => setFocused(true));
      canvas.addEventListener("blur", () => setFocused(false));
      host.current?.replaceChildren(canvas);
      const next = new EmulatorSession(canvas, root.current!, audio.current!, {
        loaded: (details) => {
          playing.title = details.title || playing.title;
          // A game the tracker knows whose program is not one it checked is a hack (or another version): its card is named from its file. (Not when the page cannot fingerprint: then nothing is known.)
          const custom = details.tracked && !details.together && !!globalThis.crypto?.subtle;
          playing.custom = custom;
          if (supported() && (playing.custom !== known?.custom || (playing.fileName && playing.fileName !== known?.fileName))) {
            void library.noteGame(id, { custom, ...(playing.fileName ? { fileName: playing.fileName } : {}) }).then(refresh, () => undefined);
          }
          startedAt.current = performance.now();
          setGame({ ...playing, ...details, title: playing.title });
          setPhase("playing");
          // Said as soon as the game is on show, not only under it (docked, it has no words): the game can be played, but the run will not follow it.
          if (startNote.current) { flash(startNote.current, undefined, 7000); startNote.current = null; }
          else if (!details.tracked) flash("The tracker can't follow this game yet. You can still play it.", undefined, 6000);
          else if (!details.together) flash("Playing together isn't ready for this version of the game yet. You can still play and track it.", undefined, 6000);
        },
        resumed: (ok) => {
          if (ok && resume) {
            resumedFrom.current = true;
            // A reload a few seconds after a state goes on updating that place (reloading again and again must not fill the five places with the same moment).
            autoPlace.current = { slot: resume.slot, since: resume.at };
            flash(`Resumed · ${ago(resume.at, Date.now())}`, { label: "Start over", run: () => void launch(file, again, { fresh: true }) }, 9000);
          } else {
            // The state could not be used: start the game from its own save instead, and say so.
            void launch(file, again, { fresh: true }).then(() => flash("Couldn't pick up where you left off, so the game started from its own save."));
          }
        },
        failed: (message) => { stop(); setProblem(message); setPhase("idle"); },
        stats: (next) => { (window as unknown as { __emuStats?: unknown }).__emuStats = next; if (fastNow.current) fastReadout.report(next.fps); },
        saved: (bytes, at) => {
          if (isBlank(bytes)) return; // the game formatting its memory on its first start: nothing worth keeping
          if (supported()) library.putSave(id, bytes, at).then(() => { setSavedAt(Date.now()); queueSend(id, playing.title, playing.code, bytes, at); }, (failure) => setNote(isBusy(failure) ? HELD_NOTE : "This browser couldn't keep your save. Download it from the menu."));
          else setNote("This browser can't keep saves. Download yours from the menu.");
        },
        uplink: (status, state) => setUplink({ status, state }),
        room: (_line, online) => setPartnerOnline(online),
        meet: () => menuApi.current.open(),
        uiPress: (button) => menuApi.current.pressed(button),
        followerTalk: (who) => menuApi.current.talk(who),
        lookFailed: (why) => menuApi.current.notice(why),
        lookEnded: () => menuApi.current.lookOver(),
        quiet: () => { soundGraceUntil.current = performance.now() + 4000; setSoundBreaking(false); },
        tradePick: (place, offer) => menuApi.current.picked(place, offer),
        tradeChosen: (offer, why) => menuApi.current.chosen(offer, why),
        party: (species, lead) => setLiveParty({ species, lead }),
        tradeLine: (message) => trade.current?.handle(message),
        battleLine: (message) => {
          battle.current?.handle(message);
          // A challenge came: the menu opens on it if the game is free for one.
          if (message.what === "challenged") menuApi.current.challenged();
        },
        battleBegan: (id) => { battle.current?.began(id); menuApi.current.battleBegan(); },
        // A battle called off tells the player why (one played out needs no word: the game has said it all).
        battleEnded: (id, ok, why) => { battle.current?.ended(id, ok, why); menuApi.current.battleEnded(ok, why); },
        hotkey,
        fastForward: setFastHeld,
        pads: setPads,
      }, settingsNow.current.controls);
      session.current = next;
      trade.current = new TradeController(next);
      setTradeNow(trade.current);
      battle.current = new BattleController(next);
      setBattleNow(battle.current);
      await next.start(buffer, saved?.bytes ?? null, player, resume?.bytes ?? null, roomAddress(player));
    } catch (failure) {
      stop();
      setProblem((failure as Error).message || "The game couldn't be started.");
      setPhase("idle");
    }
  }

  const chooseFile = (files: FileList | null) => { const file = files?.[0]; if (file) void launch(file); };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!idle) return;
    const file = event.dataTransfer.files[0];
    if (file) void launch(file);
  };

  async function playKept(entry: RomEntry) {
    audio.current?.prepare();
    const kept = await library.rom(entry.id).catch(() => null);
    if (!kept) { setProblem("That game is no longer kept in this browser."); refresh(); return; }
    void launch(kept.file, entry);
  }

  async function download(form: "sav" | "dsv") {
    const bytes = await session.current?.takeSave();
    if (!bytes) { setNote("There is no save yet. Save in the game first."); return; }
    const out = form === "sav" ? toRaw(bytes) : bytes;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([out as BlobPart]));
    link.download = `${fileName()}.${form}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function chooseSave(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const dsv = looksLikeSave(bytes) ? toDsv(bytes) : null;
    if (!dsv) { setNote("That doesn't look like a save from a DS game."); return; }
    setImporting(dsv);
    setSavesOpen(true);
  }

  async function useImportedSave() {
    const id = current.current?.id;
    const file = current.current?.file;
    if (!id || !file || !importing) return;
    await library.putSave(id, importing).catch(() => setNote("This browser couldn't keep that save."));
    queueSend(id, current.current?.title ?? "", current.current?.code ?? "", importing, Date.now());
    setImporting(null);
    void launch(file, roms.find((rom) => rom.id === id), { fresh: true });
  }

  /** What the saves window asked for about the game as a whole (it has already asked the player about the ones that lose something). */
  async function gameAction(action: GameAction) {
    const id = current.current?.id;
    const file = current.current?.file;
    if (action === "importSave") { importer.current?.click(); return; }
    setSavesOpen(false);
    if (action === "downloadSav") { void download("sav"); return; }
    if (action === "downloadDsv") { void download("dsv"); return; }
    // Leaving the game by the menu keeps where it is first (the game's own save is already kept; the state is what picks up the play since the last automatic one).
    if (action === "another") { await autoState(); stop(); setPhase("idle"); return; }
    if (action === "restart" && file) { void launch(file, roms.find((rom) => rom.id === id), { fresh: true }); return; }
    if (!id) return;
    if (action === "deleteCloud") {
      const done = await cloud.remove(id);
      if (done) accountHolds.current.delete(id);
      setNote(done ? "The copy on your account was deleted." : "The copy on your account couldn't be deleted. Try again.");
      return;
    }
    if (action === "remove") { await library.removeRom(id).catch(() => undefined); forgetResume(id); refresh(); setNote("The game is no longer kept in this browser. Its saves are."); }
    if (action === "deleteSave") { await library.removeSave(id).catch(() => undefined); setNote("The game's own save was deleted from this browser. It comes back after you save in the game again."); }
  }

  // Words ------------------------------------------------------------------------------------

  const fastKey = settings.controls.hotkeys.fastForward.keys.map(keyName)[0];
  const fastToggleKey = settings.controls.hotkeys.fastForwardToggle.keys.map(keyName)[0];
  const shown = fastOn ? "Fast" : speedLabel(scale);
  // `stays`: a line that is about the whole game and stays true (shown for as long as it is); the others are about the moment and are shown for a few seconds (see stageLine).
  let tracking: { text: string; tone: "good" | "warn" | "muted"; stays?: boolean } | null = null;
  if (game) {
    if (!game.tracked) tracking = { text: "The tracker can't follow this game yet.", tone: "muted", stays: true };
    else if (!player) tracking = { text: "Not connected to a run, so nothing is tracked.", tone: "muted", stays: true };
    else if (uplink?.status.problem) tracking = { text: uplink.status.problem, tone: "warn" };
    else if (uplink?.state === "no_save") tracking = { text: "The tracker follows once you load your save.", tone: "muted" };
    else if (uplink?.status.pending) tracking = { text: "Sending your game to your run…", tone: "muted" };
    else if (uplink?.status.hasFile) tracking = { text: "Your run is following this game.", tone: "good" };
    else tracking = { text: "Waiting for the game to start…", tone: "muted" };
  }

  // Under the screen there are only words when something needs saying (the owner, 2026-12-13: no "Your run is following this game. Click the game to use the keyboard."):
  // a game the tracker is not following, a problem, the partner being in the game. When all is well the strip is the buttons alone.
  const trackingLine = tracking && tracking.tone !== "good" ? tracking : null;
  const unseen = game?.tracked && !game.together ? ", but this version of the game can't show them yet" : "";
  const partnerLine = partnerOnline && partnerName ? `${partnerName} is in the game too${unseen}.` : null;
  const lineText = [trackingLine?.text, partnerLine].filter(Boolean).join(" ");
  // The words about the game lie over the bottom of the screen and never take room in the strip (the owner: the middle window must not change size when a game loads. A line in the strip
  // made the screen shrink to make room for it, and grow back when it went). A warning, and "the tracker is not following this game", stay; anything else is shown for a few seconds each
  // time it changes (the top bar says whether the partner is here).
  const [lineShown, setLineShown] = useState(true);
  useEffect(() => {
    if (!lineText) return;
    setLineShown(true);
    const timer = setTimeout(() => setLineShown(false), 8000);
    return () => clearTimeout(timer);
  }, [lineText]);
  const stageLine = lineText && (trackingLine?.tone === "warn" || trackingLine?.stays || lineShown) ? (
    <p role="status" className={`pointer-events-none absolute bottom-full left-1/2 z-10 mb-3 w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 rounded-lg border-2 border-ink bg-white px-3 py-1 text-center text-[13px] font-bold leading-tight shadow-[0_3px_0_#1c2947] ${
      trackingLine?.tone === "warn" ? "text-warn" : trackingLine ? "text-muted" : "text-good"}`}>
      {lineText}
    </p>
  ) : null;
  const infoLines = trackingLine || partnerLine ? (
    <>
      {trackingLine && <p role="status" className={trackingLine.tone === "warn" ? "text-warn" : "text-muted"}>{trackingLine.text}</p>}
      {partnerLine && <p role="status" className="text-good">{partnerLine}</p>}
    </>
  ) : null;

  return (
    <section ref={root} aria-label="Play the game" data-playing={playing}
      onDragOver={(event) => { event.preventDefault(); if (idle) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}
      onKeyDown={(event) => { if (event.key === "Escape" && !popup && !controlsOpen) (document.activeElement as HTMLElement | null)?.blur?.(); }}
      style={stage && !fullscreen ? { width: size + 6 } : undefined}
      className={`emu-panel relative flex flex-col overflow-visible ${stage && playing && !fullscreen ? "" : "panel"} ${fullscreen ? "emu-panel-full" : ""}`}>
      {/* Home with no game up: a plain title. */}
      {!fullscreen && stage && !playing && (
        <div className="nav-title flex items-center gap-2 rounded-t-[0.6rem] px-3 py-1.5"><span className="min-w-0 flex-1 truncate">Play</span></div>
      )}
      {/* Docked beside the other tabs: a bar of pictures and nothing else. The two buttons say what they do by what they show: arrows out (make it big again, which is Home) and an
          arrow to the right (put it away, to the right). The dots on the left say how the game is doing: the tracker is following it (green), is not (grey) or has a problem (amber),
          and the partner is in the game too. */}
      {!fullscreen && !stage && (
        <div className="flex items-center justify-between gap-2 px-1.5 pt-1">
          <span className="flex min-w-0 items-center gap-1.5">
            {tracking && <span role="img" aria-label={tracking.text} className="size-3 shrink-0 rounded-full border-2 border-ink"
              style={{ background: tracking.tone === "good" ? "#2fa65a" : tracking.tone === "warn" ? "#e0a800" : "#aab4c6" }} />}
            {partnerOnline && partnerName && <span role="img" aria-label={`${partnerName} is in the game too`} className="size-3 shrink-0 rounded-full border-2 border-ink bg-[#3f86d8]" />}
            {paused && <Icon name="pause" className="size-4 shrink-0 text-muted" />}
            {fastOn && <Icon name="fast" className="size-4 shrink-0 text-accent" />}
          </span>
          {where && (
            <span className="flex shrink-0 gap-1">
              <IconButton quiet compact icon="expand" label="Make the game big again" onClick={where.onExpand} />
              <IconButton quiet compact icon="right" label="Put the game away" onClick={where.onHide} />
            </span>
          )}
        </div>
      )}

      <div className={stage ? `flex h-full flex-col items-center gap-2 ${playing ? "" : "p-1"}` : "grid justify-items-center gap-2 p-1"}>
        {/* Nothing playing: bring a game. */}
        {idle && (
          <div className={`grid w-full gap-3 rounded-xl border-2 border-dashed p-3 ${dragging ? "border-accent bg-warn-soft" : "border-line bg-white/60"}`}>
            <p>Play your Nintendo DS game here. Nothing to install.</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={() => { audio.current?.prepare(); picker.current?.click(); }}><Icon name="folder" />Choose a game file</Button>
              <span className="text-muted">or drop it here</span>
            </div>
            <p className="text-muted">You need your own copy of the game (a .nds file). It stays in this browser: it is never sent to anyone.</p>
            {cloudOn && <p className="text-muted">Your game's save is also kept on your account, so another computer can continue it (the saves window turns that off).</p>}
            {problem && <p role="alert" className="rounded-lg bg-bad-soft p-2">{problem}</p>}
            {held && (
              <div role="alert" className="grid gap-1.5 rounded-lg bg-warn-soft p-2">
                <p>Your kept games can't be opened right now: another tab of this site, loaded before an update, is holding them. Close that tab (or reload it), then try again. You can still choose a game file above; it just won't be kept until then.</p>
                <div><Button onClick={refresh}><Icon name="swap" className="size-4" />Try again</Button></div>
              </div>
            )}
            {roms.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-muted">Kept in this browser</p>
                <ul className="space-y-1.5">
                  {roms.map((rom) => {
                    // What Continue will start from (the same rule the start uses), and whether the tracker can follow the file (from its header, the same answer the running game gives).
                    const from = continueFrom(notes[rom.id], kept[rom.id] ?? null, settings.resume);
                    const followed = canFollow(rom.code);
                    return (
                      <li key={rom.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-lg border-2 border-line bg-white p-1.5">
                        {from.kind === "state" && from.picture && (
                          <img src={from.picture} alt="Where you left off" className="h-[72px] w-24 shrink-0 rounded border-2 border-ink object-cover [image-rendering:pixelated]" />
                        )}
                        <div className="min-w-[8rem] flex-1">
                          <p className="truncate" title={`${rom.title} · ${rom.code} · ${formatBytes(rom.size)}`}>{gameName(rom)}{gameName(rom) === rom.title && <span className="text-muted"> · {rom.code}</span>}</p>
                          <p className="truncate text-sm text-muted">
                            {from.kind === "state" ? `Left off ${ago(from.at, Date.now())}` : from.kind === "save" ? `From your save, ${ago(from.at, Date.now())}` : "Nothing saved yet"}
                          </p>
                          <p className={`flex items-center gap-1 text-sm ${followed ? "text-good" : "text-muted"}`}
                            title={followed ? "The tracker can follow this game." : "The tracker can't follow this game yet. You can still play it."}>
                            <span aria-hidden className="size-2.5 shrink-0 rounded-full border-2 border-ink" style={{ background: followed ? "#2fa65a" : "#aab4c6" }} />
                            {followed ? "Followed" : "Not followed yet"}
                          </p>
                        </div>
                        <Button variant={from.kind === "new" ? undefined : "primary"} onClick={() => void playKept(rom)}>
                          <Icon name="play" className="size-4" />{from.kind === "new" ? "Play" : "Continue"}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        )}

        {which && (
          <div role="alertdialog" aria-label="Which save?" className="grid w-full gap-2 rounded-xl border-2 border-ink bg-warn-soft p-3 shadow-[0_3px_0_#1c2947]">
            <p><b>{which.title}</b> has two different saves: one on your account, sent from another computer, and one in this browser.</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>On your account, saved {ago(which.accountAt, Date.now())}</span>
              <Button variant="primary" onClick={() => choose.current?.("account")}>Use the account's</Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>In this browser, saved {ago(which.browserAt, Date.now())}</span>
              <Button onClick={() => choose.current?.("browser")}>Use this browser's</Button>
            </div>
            <div><Button onClick={() => choose.current?.(null)}>Don't start</Button></div>
          </div>
        )}
        {phase === "loading" && !which && <Loading kind="bare" label="Starting the game" />}

        {/* The two screens: the canvas is put here by launch(). */}
        <div ref={host} hidden={!playing} data-smooth={smooth || undefined} style={{ width: size + 6 }}
          className={`emu-screen relative ${paused || !visible ? "emu-paused" : ""} ${focused ? "emu-focused" : ""}`} />
        {/* A passing word (a toast) is one short line in a small white card; a problem that stays is the wider yellow one, which may take as many lines as it needs. */}
        {playing && (toast || (problemOver && saveProblem) || soundBreaking || note) && (
          <div role="status" className={`absolute top-12 z-10 flex items-center gap-2 rounded-lg border-2 border-ink shadow-[0_3px_0_#1c2947] ${toast
            ? "left-1/2 w-max max-w-[calc(100%-1rem)] -translate-x-1/2 whitespace-nowrap bg-white py-1 pl-3 pr-1 text-[13px] font-bold"
            : "inset-x-2 flex-wrap bg-warn-soft p-1.5"}`}>
            <span className={toast ? "min-w-0 truncate" : "min-w-0 flex-1"}>
              {toast ? toast.text : problemOver && saveProblem ? saveProblem : soundBreaking ? "The sound is breaking up: this computer can't keep up. Try a lower speed, or close other tabs." : note}
            </span>
            {toast?.action && <Button onClick={() => { toast.action?.run(); setToast(null); }}>{toast.action.label}</Button>}
          </div>
        )}
        {playing && paused && (
          <button type="button" aria-label="Resume" onClick={() => setPaused(false)}
            className="absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[3px] border-ink bg-white text-ink shadow-[0_4px_0_#1c2947] transition hover:bg-raised active:translate-y-[calc(-50%+2px)]">
            <Icon name="play" className="size-8 translate-x-0.5" />
          </button>
        )}

        {playing && coarse && <VirtualPad onMask={(mask) => session.current?.setVirtual(mask)} />}

        {playing && (
          // On the Play page the buttons are above the screen, so they are in view however much of the page is scrolled.
          <div ref={strip_} className={`relative w-full ${stage ? "panel grid gap-1 p-1.5" : ""}`} style={{ maxWidth: size + 6 }}>
            <div className="flex items-center justify-between gap-1">
              <IconButton quiet={!stage} icon={paused ? "play" : "pause"} label={paused ? "Resume" : `Pause (${settings.controls.hotkeys.pause.keys.map(keyName)[0] ?? "no key"})`} onClick={() => setPaused(!paused)} />
              {/* The speed is a number, so it is on Home only; beside the other tabs the buttons are pictures. */}
              {stage && <button type="button" title="Speed of the game" aria-label={`Speed of the game: ${shown}`} aria-pressed={fastOn || scale !== 1 || popup === "speed"}
                onClick={() => setPopup(popup === "speed" ? null : "speed")}
                className={`inline-flex h-8 min-w-14 items-center justify-center rounded-lg border-2 border-ink px-1.5 tabular-nums transition active:translate-y-0.5 ${
                  fastOn || scale !== 1 || popup === "speed" ? "bg-action text-white" : "bg-white text-ink shadow-[0_2px_0_#1c2947] hover:bg-raised"}`}><SpeedText fast={fastOn} set={shown} /></button>}
              {/* A tap turns Fast Forward on and off; holding it is fast only while it is held. */}
              <button type="button" aria-pressed={fastOn} aria-label={fastLatched ? "Fast forward: on. Tap to turn off" : "Fast forward: tap to turn on, or hold"}
                title={stage ? `Fast forward: tap to turn on or off, or hold${fastKey ? ` (${fastKey} holds, ${fastToggleKey ?? "no key"} turns it on and off)` : ""}` : undefined}
                onPointerDown={(event) => { event.preventDefault(); fastPressedAt.current = performance.now(); if (!fastLatched) setFastHeld(true); }}
                onPointerUp={() => {
                  const tap = performance.now() - fastPressedAt.current < FAST_TAP_MS;
                  setFastHeld(false);
                  if (tap) setFastLatched((was) => !was);
                }}
                onPointerLeave={() => setFastHeld(false)} onPointerCancel={() => setFastHeld(false)}
                className={`inline-flex h-8 min-w-8 touch-none select-none items-center justify-center rounded-lg border-2 border-ink px-1.5 ${fastOn ? "bg-action text-white" : "bg-white text-ink shadow-[0_2px_0_#1c2947] hover:bg-raised"}`}>
                <Icon name="fast" className="size-5" />
              </button>
              <IconButton quiet={!stage} icon={settings.muted || settings.volume === 0 ? "muted" : "sound"} label="Sound" pressed={popup === "sound"} onClick={() => setPopup(popup === "sound" ? null : "sound")} />
              {stage && <IconButton icon="expand" label={fullscreen ? "Leave full screen" : "Full screen"} pressed={fullscreen} onClick={() => void toggleFullscreen()} />}
              <IconButton quiet={!stage} icon="pad" label={pads ? "Controls (a controller is connected)" : "Controls"} pressed={pads > 0} onClick={() => setControlsOpen(true)} />
              {/* The menu about the partner (their party, trading) from wherever you stand; it opens when the game is free for it. */}
              {partnerName && game?.together && <IconButton quiet={!stage} icon="link" label={`${partnerName}: their party and trading (${settings.controls.hotkeys.partnerMenu.keys.map(keyName)[0] ?? "no key"})`} onClick={() => session.current?.meetMenu()} />}
              <IconButton quiet={!stage} icon="save" label={`Saves (${settings.controls.hotkeys.quickSave.keys.map(keyName)[0] ?? "no key"} saves quickly)`} pressed={savesOpen} onClick={() => { setPopup(null); setSavesOpen(true); }} />
            </div>

            {popup === "speed" && (
              <Popup onClose={() => setPopup(null)} className="left-0 right-0">
                <p className="mb-1 text-muted">Speed of the game</p>
                <div className="grid grid-cols-4 gap-1">
                  {SPEED_STEPS.map((one, index) => (
                    <button key={index} type="button" role="menuitemradio" aria-checked={index === settings.step} onClick={() => change({ step: index })}
                      className={`rounded-lg border-2 px-1 py-0.5 tabular-nums transition ${index === settings.step ? "border-ink bg-action text-white" : "border-line bg-white hover:bg-raised"}`}>{speedLabel(one)}</button>
                  ))}
                </div>
                <p className="mt-1 text-muted">Hold {fastKey ?? "the fast-forward button"} to go as fast as this computer can, or press {fastToggleKey ?? "the fast-forward button"} to leave it on.</p>
              </Popup>
            )}
            {popup === "sound" && (
              <Popup onClose={() => setPopup(null)} className="left-0 right-0">
                <label className="flex items-center gap-2">
                  <span className="text-muted">Volume</span>
                  <input type="range" min={0} max={100} value={Math.round(settings.volume * 100)} onChange={(event) => change({ volume: Number(event.target.value) / 100, muted: false })} className="min-w-0 flex-1 accent-accent" />
                </label>
                <div className="mt-1 flex flex-wrap gap-1">
                  <Button onClick={() => change({ muted: !settings.muted })}><Icon name={settings.muted ? "sound" : "muted"} className="size-4" />{settings.muted ? "Turn the sound on" : "Mute"}</Button>
                  <Button aria-pressed={settings.muteFast} onClick={() => change({ muteFast: !settings.muteFast })}><Icon name="fast" className="size-4" />{settings.muteFast ? "Silent when fast" : "Sound when fast"}</Button>
                </div>
              </Popup>
            )}
            {/* On the Play page the lines about the game lie over the bottom of the screen, just above the strip (see stageLine): the strip is the buttons alone, so the game is one size. */}
            {stage && !fullscreen && stageLine}
          </div>
        )}

        {playing && !fullscreen && !stage && infoLines && (
          <div className="grid w-full gap-1 px-1" style={{ maxWidth: size + 6 }}>{infoLines}</div>
        )}
      </div>

      <input ref={picker} type="file" accept=".nds,.srl,.dsi,.ids" hidden onChange={(event) => { chooseFile(event.target.files); event.target.value = ""; }} />
      <input ref={importer} type="file" accept=".sav,.dsv,.sav.bak" hidden onChange={(event) => { void chooseSave(event.target.files); event.target.value = ""; }} />
      <input ref={stateFiler} type="file" accept=".slstate" hidden onChange={(event) => { void addStateFile(event.target.files); event.target.value = ""; }} />
      {savesOpen && playing && (
        <SavesDialog title={game ? gameName(game) : ""} states={states} quickSlot={settings.quickSlot} canUndo={canUndo} resume={settings.resume} cloud={cloudAvailable(player) ? { on: settings.cloudSave, onChange: (on) => change({ cloudSave: on }) } : null} busy={busy} importing={!!importing} problem={saveProblem} notice={toast && !toast.action ? toast.text : null} onDismissProblem={clearProblem}
          keys={{ save: settings.controls.hotkeys.quickSave.keys.map(keyName)[0] ?? "no key", load: settings.controls.hotkeys.quickLoad.keys.map(keyName)[0] ?? "no key", next: settings.controls.hotkeys.nextSlot.keys.map(keyName)[0] ?? "no key" }}
          onSave={(slot) => void saveSlot(slot)} onLoad={(record) => void loadRecord(record)} onDelete={(record) => void deleteState(record)} onDownload={(record) => void downloadState(record)}
          onAddFile={() => stateFiler.current?.click()} onUndo={() => void undoLoad()} onQuickSlot={(number) => change({ quickSlot: number })} onResume={(resume) => change({ resume })}
          onGame={(action) => void gameAction(action)} onUseImported={() => void useImportedSave()} onKeepMine={() => setImporting(null)}
          added={stateAdded}
          onClose={() => { setSavesOpen(false); setImporting(null); setStateAdded(null); }} />
      )}
      {controlsOpen && (
        <ControlsDialog controls={settings.controls} pads={pads} onChange={(controls) => change({ controls })} onClose={() => setControlsOpen(false)}
          showPartner={settings.showPartner} onShowPartner={game && !game.together ? undefined : (showPartner) => change({ showPartner })}
          showFollowers={settings.showFollowers} onShowFollowers={game && (!game.together || !game.followers) ? undefined : (showFollowers) => change({ showFollowers })} />
      )}
    </section>
  );
}

