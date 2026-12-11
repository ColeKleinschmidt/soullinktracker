// The emulator, in a worker of its own. Browsers slow the timers and animation frames of a page that is hidden or covered, which would freeze or crawl a game, but not
// a worker's: this is where the game runs, draws (onto an OffscreenCanvas the page handed over), makes its sound, and is read for the tracker.
//
// The core is DeSmuME compiled to WebAssembly (emulator/ in the repository). It is told one frame at a time what the buttons are; everything else, the pace, the speed,
// the drawing, is done here.
import { createSync } from "../lib/sync";
import { PositionQueue } from "../lib/position";
import { createUploader } from "../lib/upload";
import { GameReader, type Peek } from "./gameReader";
import { READER_GAMES } from "./games";
import { describeRom } from "./rom";
import { DS_FPS, Pacer } from "./speed";
import type { FromWorker, InitMessage, ToWorker } from "./protocol";

interface Core {
  HEAPU8: Uint8Array;
  _prepareRomBuffer(length: number): number;
  _loadROM(length: number): number;
  _runFrame(draw: number, keys: number, touched: number, x: number, y: number): number;
  _getSymbol(id: number): number;
  _savGetSize(): number;
  _savGetPointer(size: number): number;
  _savUpdateChangeFlag(): number;
  _fillAudioBuffer(frames: number): number;
  _setSampleRate(rate: number): void;
}

const WIDTH = 256;
const HEIGHT = 384; // both screens, the top one above the bottom one
const RAM_START = 0x02000000;
const RAM_BYTES = 0x400000;
/** What is drawn no more often than this when the game runs faster than the screen can show (about 60 a second). */
const DRAW_EVERY_MS = 14;
/** How long Fast Forward runs before it lets the worker look at messages (buttons, a pause) again. */
const FAST_SLICE_MS = 8;
/** The game's save is sent this long after the game last wrote it (it writes in many small pieces while saving). */
const SAVE_QUIET_MS = 1500;

let core: Core | null = null;
let context: OffscreenCanvasRenderingContext2D | null = null;
let audioPort: MessagePort | null = null;
let sampleRate = 48000;
let player: string | null = null;

let keys = 0;
let touch: { x: number; y: number } | null = null;
let scale = 1;
let fast = false;
let paused = false;
let shown = true;
let running = false;
let scheduled = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let pacer = new Pacer(0);
let lastDraw = 0;
let audioCarry = 0;
let audioBlocks: Int16Array[] = [];

let statFrames = 0;
let statSince = 0;
let saveDirtyAt = 0;
const intervals: ReturnType<typeof setInterval>[] = [];
let stopUplink: (() => void) | null = null;

const loop = new MessageChannel();
loop.port1.onmessage = () => tick();

const post = (message: FromWorker, transfer: Transferable[] = []) => postMessage(message, { transfer });

function peek(address: number, length: number): ReturnType<Peek> {
  const offset = address - RAM_START;
  if (!core || offset < 0 || offset + length > RAM_BYTES) return null;
  const base = core._getSymbol(7);
  return core.HEAPU8.subarray(base + offset, base + offset + length);
}

// Running ---------------------------------------------------------------------------------

function present() {
  if (!core || !context) return;
  const heap = core.HEAPU8;
  context.putImageData(new ImageData(new Uint8ClampedArray(heap.buffer as ArrayBuffer, core._getSymbol(4), WIDTH * HEIGHT * 4), WIDTH, HEIGHT), 0, 0);
}

function step(wantDraw: boolean) {
  if (!core) return;
  const draw = wantDraw && shown;
  core._runFrame(draw ? 1 : 0, keys, touch ? 1 : 0, touch?.x ?? 0, touch?.y ?? 0);
  statFrames += 1;
  // The sound of the frame, always asked for (the emulator's sound queue must be emptied), and kept to be played (also in Fast Forward: it is played as fast as it comes).
  audioCarry += sampleRate / DS_FPS;
  const wanted = Math.floor(audioCarry);
  audioCarry -= wanted;
  const got = core._fillAudioBuffer(wanted);
  if (audioPort && got > 0) audioBlocks.push(new Int16Array(core.HEAPU8.buffer, core._getSymbol(6), got * 2).slice());
  if (draw) {
    present();
    lastDraw = performance.now();
  }
}

function sendAudio() {
  if (!audioBlocks.length) return;
  const total = audioBlocks.reduce((sum, block) => sum + block.length, 0);
  const all = new Int16Array(total);
  let at = 0;
  for (const block of audioBlocks) {
    all.set(block, at);
    at += block.length;
  }
  audioBlocks = [];
  audioPort?.postMessage(all, [all.buffer]);
}

function tick() {
  scheduled = false;
  if (!running || paused || !core) return;
  const now = performance.now();
  if (fast) {
    // As fast as the computer goes, drawing about as often as a screen can show.
    const wantDraw = now - lastDraw >= DRAW_EVERY_MS;
    while (performance.now() - now < FAST_SLICE_MS) step(false);
    if (wantDraw) step(true);
  } else {
    const { frames } = pacer.due(now, 8);
    for (let i = 0; i < frames; i++) step(i === frames - 1 && (scale <= 1 || now - lastDraw >= DRAW_EVERY_MS));
  }
  sendAudio();
  schedule();
}

function schedule() {
  if (!running || paused || scheduled) return;
  scheduled = true;
  if (fast) {
    loop.port2.postMessage(0);
    return;
  }
  const wait = pacer.waitMs(performance.now());
  // A timer for the long part, then the message channel (no minimum delay) for the last couple of milliseconds, so frames land on time.
  if (wait > 3) timer = setTimeout(tick, wait - 2);
  else loop.port2.postMessage(0);
}

function restartPacing() {
  clearTimeout(timer);
  scheduled = false;
  pacer = new Pacer(performance.now(), scale);
  schedule();
}

// The game's save -------------------------------------------------------------------------

function currentSave(): Uint8Array | null {
  if (!core) return null;
  const size = core._savGetSize();
  if (size <= 0) return null;
  const at = core._savGetPointer(0);
  return core.HEAPU8.slice(at, at + size);
}

function watchSave() {
  if (!core) return;
  if (core._savUpdateChangeFlag()) saveDirtyAt = performance.now();
  if (saveDirtyAt && performance.now() - saveDirtyAt >= SAVE_QUIET_MS) {
    saveDirtyAt = 0;
    const bytes = currentSave();
    if (bytes) post({ type: "save", bytes }, [bytes.buffer]);
  }
}

// Reading the game for the tracker ---------------------------------------------------------

function startUplink(who: string) {
  const uploader = createUploader(who, "emulator");
  const sync = createSync({ send: uploader.send, hash: uploader.hash });
  const positions = new PositionQueue();
  const reader = new GameReader(peek, READER_GAMES);
  let state: string | null = null;
  let lastPosition: string | null = null;
  let lastPositionAt = 0;
  let lastStatus = "";
  let stopped = false;

  // The game, about every three seconds (the script's pace). Nothing is sent for a game the tracker has no table for, or while the game is paused.
  const snapshots = setInterval(async () => {
    if (paused || !core) return;
    const reading = reader.snapshot();
    if (!reading || reading.state === "wrong_game") return;
    state = reading.state;
    await sync.observe(reading.text, Date.now());
  }, 3000);
  // The player's position, twice a second, sent when it changes (and every few seconds if it does not, so the partner sees the player is still there).
  const steps = setInterval(() => {
    if (paused || !core) return;
    const text = reader.position();
    const now = Date.now();
    if (text && (text !== lastPosition || now - lastPositionAt >= 4000)) {
      lastPosition = text;
      lastPositionAt = now;
      positions.add(text, now);
      void positions.flush(uploader.sendPosition);
    }
  }, 500);
  // What the site has heard: uploads and heartbeats go from here, one at a time.
  (async function poll() {
    while (!stopped) {
      await sync.tick(Date.now()).catch(() => undefined);
      const status = sync.status(Date.now());
      const key = JSON.stringify([status.hasFile, status.pending, status.problem, state]);
      if (key !== lastStatus) {
        lastStatus = key;
        post({ type: "uplink", status, state });
      }
      await new Promise((done) => setTimeout(done, 500));
    }
  })();
  // The first reading as soon as the game has had a moment to start.
  setTimeout(() => void (async () => {
    const reading = core && reader.snapshot();
    if (reading && reading.state !== "wrong_game") {
      state = reading.state;
      await sync.observe(reading.text, Date.now());
    }
  })(), 1500);

  stopUplink = () => {
    stopped = true;
    clearInterval(snapshots);
    clearInterval(steps);
  };
}

// Messages ---------------------------------------------------------------------------------

async function init(message: InitMessage) {
  audioPort = message.audioPort;
  sampleRate = message.sampleRate;
  player = message.player;
  message.canvas.width = WIDTH;
  message.canvas.height = HEIGHT;
  context = message.canvas.getContext("2d", { alpha: false });
  if (!context) {
    post({ type: "failed", code: -3 });
    return;
  }
  // The core's start-up calls a function the page is meant to provide; there is nothing for it to do here.
  (globalThis as { wasmReady?: () => void }).wasmReady = () => undefined;
  const { default: create } = await import(/* @vite-ignore */ message.coreUrl);
  core = (await create({ print: () => undefined, printErr: () => undefined })) as Core;
  core._setSampleRate(sampleRate);
  post({ type: "ready" });
}

function load(rom: ArrayBuffer, save: Uint8Array | null) {
  if (!core) return;
  const info = describeRom(new Uint8Array(rom, 0, Math.min(rom.byteLength, 0x200)), rom.byteLength);
  // The pointer first, then the memory: asking for room can make the core's memory grow, which replaces the view of it (an old one stops working).
  const romAt = core._prepareRomBuffer(rom.byteLength);
  core.HEAPU8.set(new Uint8Array(rom), romAt);
  // The save goes in before the game starts: the core reads it as the game's backup memory when the ROM is loaded.
  if (save) {
    const saveAt = core._savGetPointer(save.length);
    core.HEAPU8.set(save, saveAt);
  }
  const result = core._loadROM(rom.byteLength);
  if (result !== 0) {
    post({ type: "failed", code: result });
    return;
  }
  const game = READER_GAMES.find((one) => one.code === info?.code);
  post({ type: "loaded", title: info?.title ?? "", code: info?.code ?? "", tracked: !!game });
  running = true;
  statSince = performance.now();
  restartPacing();
  intervals.push(setInterval(watchSave, 500), setInterval(reportStats, 500));
  if (player && game) startUplink(player);
}

function reportStats() {
  const now = performance.now();
  const seconds = (now - statSince) / 1000;
  if (seconds < 0.4 || paused) {
    statFrames = 0;
    statSince = now;
    return;
  }
  const fps = statFrames / seconds;
  statFrames = 0;
  statSince = now;
  const wanted = DS_FPS * scale;
  const ratio = fps / wanted;
  post({ type: "stats", stats: { fps, ratio, lagging: !fast && ratio < 0.94 } });
}

function stop() {
  running = false;
  clearTimeout(timer);
  intervals.forEach(clearInterval);
  stopUplink?.();
  core = null;
  loop.port1.close();
  close();
}

onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    switch (data.type) {
      case "init": await init(data); break;
      case "load": load(data.rom, data.save); break;
      case "input": keys = data.keys; touch = data.touch; break;
      case "speed":
        scale = data.scale;
        fast = data.fast;
        if (running) restartPacing();
        break;
      case "shown": shown = data.shown; break;
      case "pause":
        paused = data.paused;
        if (paused) {
          clearTimeout(timer);
          scheduled = false;
          const bytes = currentSave();
          if (bytes) post({ type: "save", bytes }, [bytes.buffer]);
        } else {
          restartPacing();
        }
        break;
      case "takeSave": {
        const bytes = currentSave();
        if (bytes) post({ type: "savedCopy", ticket: data.ticket, bytes }, [bytes.buffer]);
        break;
      }
      case "stop": stop(); break;
    }
  } catch (problem) {
    console.error("The emulator stopped:", problem);
    post({ type: "failed", code: -1 });
  }
};
