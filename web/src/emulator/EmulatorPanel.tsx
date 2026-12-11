// Play the game here: the Nintendo DS game runs in this page (the emulator core in emulator/, in a worker of its own), the tracker follows it, and nothing has to be
// installed. It sits in the column on the right that DeSmuME mode keeps free. The player brings their own copy of the game; it stays in this browser.
import { useCallback, useEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Icon, type IconName } from "../preview/icons";
import { Button } from "../preview/parts";
import type { SyncStatus } from "../lib/sync";
import { AudioOut } from "./audioOut";
import { ControlsDialog } from "./ControlsDialog";
import { isBlank, looksLikeSave, toDsv, toRaw } from "./dsv";
import { BIT, keyName, type Button as DsButton, type Hotkey } from "./input";
import { library, sha1, supported, type RomEntry } from "./library";
import type { Stats } from "./protocol";
import { describeRom, formatBytes } from "./rom";
import { EmulatorSession } from "./session";
import { useEmulatorSettings } from "./settings";
import { DS_FPS, NORMAL_STEP, SPEED_STEPS, clampStep, speedLabel } from "./speed";

/** What is around the screen in the panel, so the screen can be sized to leave room for it. */
const CHROME_PX = 180;
const CHROME_FULL_SCREEN_PX = 70;

interface Playing {
  id: string;
  file: Blob;
  title: string;
  code: string;
  tracked: boolean;
}

type Confirming = "restart" | "another" | "remove" | "deleteSave" | null;

function IconButton({ icon, label, onClick, pressed = false, disabled = false, children }: {
  icon: IconName;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}
      className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border-2 px-1.5 transition active:translate-y-0.5 disabled:opacity-45 ${
        pressed ? "border-ink bg-accent text-white" : "border-ink bg-white text-ink shadow-[0_2px_0_#1c2947] hover:bg-raised"}`}>
      <Icon name={icon} className="size-5" />
      {children}
    </button>
  );
}

/** A small window that opens above the bar, and closes when the player clicks anywhere else. */
function Popup({ onClose, children, className = "" }: { onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) onClose(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", escape); };
  }, [onClose]);
  return <div ref={ref} role="menu" className={`panel absolute bottom-full z-10 mb-2 p-2 ${className}`}>{children}</div>;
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

export function EmulatorPanel({ player, visible }: {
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
  const current = useRef<Playing | null>(null);
  const settingsNow = useRef(settings);
  settingsNow.current = settings;
  const pausedNow = useRef(false);
  const fastNow = useRef(false);
  /** Until when the sound is left alone: for a moment after the speed, a pause or fast-forward changes, the buffer is empty and that is not a problem. */
  const soundGraceUntil = useRef(0);

  const [phase, setPhase] = useState<"idle" | "loading" | "playing">("idle");
  const [game, setGame] = useState<Playing | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [roms, setRoms] = useState<RomEntry[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [uplink, setUplink] = useState<{ status: SyncStatus; state: string | null } | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [fastHeld, setFastHeld] = useState(false);
  const [pads, setPads] = useState(0);
  const [focused, setFocused] = useState(false);
  const [size, setSize] = useState(256);
  const [fullscreen, setFullscreen] = useState(false);
  const [soundBreaking, setSoundBreaking] = useState(false);
  const [popup, setPopup] = useState<"speed" | "sound" | "menu" | null>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [importing, setImporting] = useState<Uint8Array | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [coarse, setCoarse] = useState(() => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);

  pausedNow.current = paused;
  fastNow.current = fastHeld;
  const playing = phase === "playing";
  const scale = SPEED_STEPS[settings.step];
  const idle = phase === "idle";

  const refresh = useCallback(() => {
    if (supported()) library.roms().then(setRoms, () => setRoms([]));
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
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
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => {
      const chrome = document.fullscreenElement ? CHROME_FULL_SCREEN_PX : CHROME_PX;
      // The panel's own padding (4 px each side) and the screen's border (3 px each side) are not the picture.
      const fit = Math.min(element.clientWidth - 8 - 6, ((document.fullscreenElement ? innerHeight : innerHeight - 8) - chrome) * (256 / 384));
      const whole = Math.floor(fit / 256);
      setSize(whole >= 1 ? 256 * whole : Math.max(128, Math.floor(fit)));
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    addEventListener("resize", measure);
    document.addEventListener("fullscreenchange", measure);
    return () => { watcher.disconnect(); removeEventListener("resize", measure); document.removeEventListener("fullscreenchange", measure); };
  }, []);
  useEffect(() => {
    const onFullscreen = () => setFullscreen(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", onFullscreen);
    const query = matchMedia?.("(pointer: coarse)");
    const onPointer = () => setCoarse(!!query?.matches);
    query?.addEventListener("change", onPointer);
    return () => { document.removeEventListener("fullscreenchange", onFullscreen); query?.removeEventListener("change", onPointer); };
  }, []);

  // What the player has chosen, passed on to the running game.
  useEffect(() => { audio.current?.setVolume(settings.volume, settings.muted || (settings.muteFast && fastHeld)); }, [settings.volume, settings.muted, settings.muteFast, fastHeld]);
  useEffect(() => { soundGraceUntil.current = performance.now() + 3000; session.current?.setSpeed(scale, fastHeld); }, [scale, fastHeld, phase]);
  useEffect(() => { session.current?.setControls(settings.controls); }, [settings.controls]);
  // A page that cannot be seen (another tab, a minimised window) is not drawn: the game goes on, and so does its sound.
  useEffect(() => {
    const tell = () => session.current?.setShown(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", tell);
    tell();
    return () => document.removeEventListener("visibilitychange", tell);
  }, [phase]);
  // Hidden or paused, the game stands still (and the tracker stops hearing from it: the site says so).
  useEffect(() => { soundGraceUntil.current = performance.now() + 3000; session.current?.setPaused(paused || !visible); }, [paused, visible, phase]);

  const stop = useCallback(() => {
    session.current?.destroy();
    session.current = null;
    host.current?.replaceChildren();
    current.current = null;
    setGame(null); setStats(null); setUplink(null); setSavedAt(null); setPaused(false); setFastHeld(false); setPopup(null); setConfirming(null);
  }, []);

  const hotkey = useCallback((which: Hotkey) => {
    const now = settingsNow.current;
    if (which === "faster") change({ step: clampStep(now.step + 1) });
    else if (which === "slower") change({ step: clampStep(now.step - 1) });
    else if (which === "normalSpeed") change({ step: NORMAL_STEP });
    else if (which === "pause") setPaused((was) => !was);
    else if (which === "mute") change({ muted: !now.muted });
    else if (which === "fullscreen") void toggleFullscreen();
  }, [change]);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      setNote("This browser wouldn't go full screen.");
    }
  }

  /** Starts a game from its file. Called straight from the player's click, drop or key press, so the sound is allowed to start. */
  async function launch(file: Blob, known?: RomEntry) {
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
          void library.putRom({ id, title: info.title, code: info.code, size: buffer.byteLength, added: Date.now(), played: Date.now() }, file)
            .then(refresh, () => setNote("This browser couldn't keep the game (it is out of room), so choose it again next time."));
        }
      }
      const saved = supported() ? await library.save(id).catch(() => null) : null;
      const playing: Playing = { id, file, title: info.title, code: info.code, tracked: false };
      current.current = playing;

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
        loaded: (details) => { setGame({ ...playing, ...details, title: details.title || playing.title }); setPhase("playing"); canvas.focus({ preventScroll: true }); },
        failed: (message) => { stop(); setProblem(message); setPhase("idle"); },
        stats: setStats,
        saved: (bytes) => {
          if (isBlank(bytes)) return; // the game formatting its memory on its first start: nothing worth keeping
          if (supported()) library.putSave(id, bytes).then(() => setSavedAt(Date.now()), () => setNote("This browser couldn't keep your save. Download it from the menu."));
          else setNote("This browser can't keep saves. Download yours from the menu.");
        },
        uplink: (status, state) => setUplink({ status, state }),
        hotkey,
        fastForward: setFastHeld,
        pads: setPads,
      }, settingsNow.current.controls);
      session.current = next;
      await next.start(buffer, saved?.bytes ?? null, player);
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
    link.download = `${(game?.title || "game").replace(/[^\w.-]+/g, " ").trim()}.${form}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setPopup(null);
  }

  async function chooseSave(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const dsv = looksLikeSave(bytes) ? toDsv(bytes) : null;
    if (!dsv) { setNote("That doesn't look like a save from a DS game."); return; }
    setImporting(dsv);
    setPopup("menu");
  }

  async function useImportedSave() {
    const id = current.current?.id;
    const file = current.current?.file;
    if (!id || !file || !importing) return;
    await library.putSave(id, importing).catch(() => setNote("This browser couldn't keep that save."));
    setImporting(null);
    void launch(file, roms.find((rom) => rom.id === id));
  }

  async function confirmed(what: Exclude<Confirming, null>) {
    const id = current.current?.id;
    const file = current.current?.file;
    setConfirming(null);
    setPopup(null);
    if (what === "another") { stop(); setPhase("idle"); return; }
    if (what === "restart" && file) { void launch(file, roms.find((rom) => rom.id === id)); return; }
    if (!id) return;
    if (what === "remove") { await library.removeRom(id).catch(() => undefined); refresh(); setNote("The game is no longer kept in this browser. Its save is."); }
    if (what === "deleteSave") { await library.removeSave(id).catch(() => undefined); setNote("The save was deleted from this browser. It comes back after you save in the game again."); }
  }

  // Words ------------------------------------------------------------------------------------

  const faster = settings.controls.hotkeys.fastForward.keys.map(keyName)[0];
  const shown = fastHeld ? "Fast" : speedLabel(scale);
  const speedNow = stats ? Math.round((stats.fps / DS_FPS) * 100) : null;
  let tracking: { text: string; tone: "good" | "warn" | "muted" } | null = null;
  if (game) {
    if (!game.tracked) tracking = { text: "The tracker can't follow this game yet. You can still play it.", tone: "muted" };
    else if (!player) tracking = { text: "Not connected to a run, so the tracker isn't following this game.", tone: "muted" };
    else if (uplink?.status.problem) tracking = { text: uplink.status.problem, tone: "warn" };
    else if (uplink?.state === "no_save") tracking = { text: "At the title screen. The tracker follows once you load your save.", tone: "muted" };
    else if (uplink?.status.pending) tracking = { text: "Sending your game to your run…", tone: "muted" };
    else if (uplink?.status.hasFile) tracking = { text: "Your run is following this game.", tone: "good" };
    else tracking = { text: "Waiting for the game to start before the tracker follows it.", tone: "muted" };
  }

  return (
    <section ref={root} aria-label="Play the game" data-playing={playing}
      onDragOver={(event) => { event.preventDefault(); if (idle) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}
      onKeyDown={(event) => { if (event.key === "Escape" && !popup && !controlsOpen) (document.activeElement as HTMLElement | null)?.blur?.(); }}
      className={`emu-panel panel relative flex flex-col overflow-visible ${fullscreen ? "emu-panel-full" : ""}`}>
      {!fullscreen && (
        <div className="nav-title flex items-center gap-2 rounded-t-[0.6rem] px-3 py-1.5">
          <span className="min-w-0 flex-1 truncate">{game?.title ? game.title : "Play"}</span>
          {playing && stats && (
            <span title={stats.lagging ? "This computer can't run the game as fast as asked." : "Frames of the game each second"}
              className={`shrink-0 tabular-nums ${stats.lagging ? "text-warn-soft" : "text-white/80"}`}>
              {speedNow}%
            </span>
          )}
        </div>
      )}

      <div className="grid justify-items-center gap-2 p-1">
        {/* Nothing playing: bring a game. */}
        {idle && (
          <div className={`grid w-full gap-3 rounded-xl border-2 border-dashed p-3 ${dragging ? "border-accent bg-warn-soft" : "border-line bg-white/60"}`}>
            <p>Play your Nintendo DS game here. Nothing to install.</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={() => { audio.current?.prepare(); picker.current?.click(); }}><Icon name="folder" />Choose a game file</Button>
              <span className="text-muted">or drop it here</span>
            </div>
            <p className="text-muted">You need your own copy of the game (a .nds file). It stays in this browser: it is never sent to anyone.</p>
            {problem && <p role="alert" className="rounded-lg bg-bad-soft p-2">{problem}</p>}
            {roms.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-muted">Kept in this browser</p>
                <ul className="space-y-1.5">
                  {roms.map((rom) => (
                    <li key={rom.id} className="flex items-center gap-2 rounded-lg border-2 border-line bg-white px-2 py-1">
                      <span className="min-w-0 flex-1 truncate" title={`${rom.title} · ${rom.code} · ${formatBytes(rom.size)}`}>
                        {rom.title}<span className="text-muted"> · {rom.code}</span>
                      </span>
                      <Button onClick={() => void playKept(rom)}><Icon name="play" className="size-4" />Play</Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {phase === "loading" && <p role="status" className="py-8 text-center text-muted">Starting the game…</p>}

        {/* The two screens: the canvas is put here by launch(). */}
        <div ref={host} hidden={!playing} style={{ width: size + 6 }}
          className={`emu-screen relative ${paused || !visible ? "emu-paused" : ""} ${focused ? "emu-focused" : ""}`} />
        {playing && (soundBreaking || note) && (
          <p role="status" className="absolute inset-x-2 top-12 z-10 rounded-lg border-2 border-ink bg-warn-soft p-1.5 shadow-[0_3px_0_#1c2947]">
            {soundBreaking ? "The sound is breaking up: this computer can't keep up. Try a lower speed, or close other tabs." : note}
          </p>
        )}
        {playing && paused && (
          <button type="button" onClick={() => setPaused(false)} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-ink bg-white px-4 py-2 shadow-[0_3px_0_#1c2947]">
            <Icon name="play" className="mr-2 inline size-5" />Paused. Resume
          </button>
        )}

        {playing && coarse && <VirtualPad onMask={(mask) => session.current?.setVirtual(mask)} />}

        {playing && (
          <div className="relative w-full" style={{ maxWidth: size + 6 }}>
            <div className="flex items-center justify-between gap-1">
              <IconButton icon={paused ? "play" : "pause"} label={paused ? "Resume" : `Pause (${settings.controls.hotkeys.pause.keys.map(keyName)[0] ?? "no key"})`} onClick={() => setPaused(!paused)} />
              <button type="button" title="Speed of the game" aria-label={`Speed of the game: ${shown}`} aria-pressed={fastHeld || scale !== 1 || popup === "speed"}
                onClick={() => setPopup(popup === "speed" ? null : "speed")}
                className={`inline-flex h-8 min-w-14 items-center justify-center rounded-lg border-2 border-ink px-1.5 tabular-nums transition active:translate-y-0.5 ${
                  fastHeld || scale !== 1 || popup === "speed" ? "bg-accent text-white" : "bg-white text-ink shadow-[0_2px_0_#1c2947] hover:bg-raised"}`}>{shown}</button>
              <button type="button" aria-label="Fast forward: hold" title={`Fast forward: hold ${faster ?? "the button"}`}
                onPointerDown={() => setFastHeld(true)} onPointerUp={() => setFastHeld(false)} onPointerLeave={() => setFastHeld(false)} onPointerCancel={() => setFastHeld(false)}
                className={`inline-flex h-8 min-w-8 touch-none select-none items-center justify-center rounded-lg border-2 border-ink px-1.5 ${fastHeld ? "bg-accent text-white" : "bg-white text-ink shadow-[0_2px_0_#1c2947] hover:bg-raised"}`}>
                <Icon name="fast" className="size-5" />
              </button>
              <IconButton icon={settings.muted || settings.volume === 0 ? "muted" : "sound"} label="Sound" pressed={popup === "sound"} onClick={() => setPopup(popup === "sound" ? null : "sound")} />
              <IconButton icon="expand" label={fullscreen ? "Leave full screen" : "Full screen"} pressed={fullscreen} onClick={() => void toggleFullscreen()} />
              <IconButton icon="pad" label={pads ? "Controls (a controller is connected)" : "Controls"} pressed={pads > 0} onClick={() => setControlsOpen(true)} />
              <IconButton icon="folder" label="Saves and games" pressed={popup === "menu"} onClick={() => { setConfirming(null); setPopup(popup === "menu" ? null : "menu"); }} />
            </div>

            {popup === "speed" && (
              <Popup onClose={() => setPopup(null)} className="left-0 right-0">
                <p className="mb-1 text-muted">Speed of the game</p>
                <div className="grid grid-cols-4 gap-1">
                  {SPEED_STEPS.map((one, index) => (
                    <button key={index} type="button" role="menuitemradio" aria-checked={index === settings.step} onClick={() => change({ step: index })}
                      className={`rounded-lg border-2 px-1 py-0.5 tabular-nums transition ${index === settings.step ? "border-ink bg-accent text-white" : "border-line bg-white hover:bg-raised"}`}>{speedLabel(one)}</button>
                  ))}
                </div>
                <p className="mt-1 text-muted">Hold {faster ?? "the fast-forward button"} to go as fast as this computer can.</p>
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
            {popup === "menu" && (
              <Popup onClose={() => { setPopup(null); setConfirming(null); setImporting(null); }} className="left-0 right-0">
                {importing ? (
                  <div className="space-y-1">
                    <p>Use this save for {game?.title}? The game starts again from it, and the save kept in this browser is replaced.</p>
                    <div className="flex gap-2"><Button onClick={() => setImporting(null)}>Keep mine</Button><Button variant="primary" onClick={() => void useImportedSave()}>Use it</Button></div>
                  </div>
                ) : confirming ? (
                  <div className="space-y-1">
                    <p>{{ restart: "Start the game again? What you haven't saved in the game is lost.", another: "Close this game? What you haven't saved in the game is lost.",
                      remove: "Stop keeping this game in this browser? You would choose the file again. Its save stays.", deleteSave: "Delete this game's save from this browser?" }[confirming]}</p>
                    <div className="flex gap-2"><Button onClick={() => setConfirming(null)}>Keep</Button><Button variant="primary" onClick={() => void confirmed(confirming)}>Yes</Button></div>
                  </div>
                ) : (
                  <ul className="grid gap-1">
                    {([
                      ["download", "Download the save (.sav)", () => void download("sav")],
                      ["download", "Download the save for DeSmuME (.dsv)", () => void download("dsv")],
                      ["upload", "Use a save from a file…", () => importer.current?.click()],
                      ["restart", "Start the game again", () => setConfirming("restart")],
                      ["folder", "Choose another game", () => setConfirming("another")],
                      ["close", "Stop keeping this game here", () => setConfirming("remove")],
                      ["trash", "Delete the save kept here", () => setConfirming("deleteSave")],
                    ] as [IconName, string, () => void][]).map(([icon, label, onClick]) => (
                      <li key={label}><button type="button" role="menuitem" onClick={onClick} className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left hover:bg-raised"><Icon name={icon} className="size-4" />{label}</button></li>
                    ))}
                  </ul>
                )}
              </Popup>
            )}
          </div>
        )}

        {playing && !fullscreen && (
          <div className="grid w-full gap-1 px-1" style={{ maxWidth: size + 6 }}>
            {tracking && <p role="status" className={tracking.tone === "good" ? "text-good" : tracking.tone === "warn" ? "text-warn" : "text-muted"}>{tracking.text}</p>}
            <p className="text-muted">
              {focused ? "Keyboard on. Esc gives it back." : "Click the game to use the keyboard."}
              {pads > 0 && " Controller connected."}
              {savedAt && " Save kept here."}
            </p>
          </div>
        )}
      </div>

      <input ref={picker} type="file" accept=".nds,.srl,.dsi,.ids" hidden onChange={(event) => { chooseFile(event.target.files); event.target.value = ""; }} />
      <input ref={importer} type="file" accept=".sav,.dsv,.sav.bak" hidden onChange={(event) => { void chooseSave(event.target.files); event.target.value = ""; }} />
      {controlsOpen && <ControlsDialog controls={settings.controls} pads={pads} onChange={(controls) => change({ controls })} onClose={() => setControlsOpen(false)} />}
    </section>
  );
}

