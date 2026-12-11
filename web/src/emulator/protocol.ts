// What the page and the emulator's worker say to each other.
import type { SyncStatus } from "../lib/sync";

/** The first thing the page tells a new worker: where to draw, where to send sound, and who is playing (null: nobody is signed in to a run, so nothing is uploaded). */
export interface InitMessage {
  type: "init";
  canvas: OffscreenCanvas;
  /** The sound goes here, a block of 16-bit stereo samples a frame (null: no sound). */
  audioPort: MessagePort | null;
  sampleRate: number;
  player: string | null;
  /** Where the emulator core is served from (/emulator/nds.js). */
  coreUrl: string;
}

export type ToWorker =
  | InitMessage
  /** The game and its save (in DeSmuME's own form, with the footer; null for a game that has none yet). The game file is handed over, not copied. */
  | { type: "load"; rom: ArrayBuffer; save: Uint8Array | null }
  /** The buttons held (a bit each, see input.ts) and where the touch screen is touched, if it is. */
  | { type: "input"; keys: number; touch: { x: number; y: number } | null }
  /** How fast to run: a multiple of normal, or as fast as it can go (Fast Forward). */
  | { type: "speed"; scale: number; fast: boolean }
  | { type: "pause"; paused: boolean }
  /** The page can be seen. When it cannot (another tab, a minimised window) the game goes on but is not drawn: drawing is a third of what a frame costs. */
  | { type: "shown"; shown: boolean }
  /** Send the save as it is now, tagged with `ticket` so the page knows which request it answers. */
  | { type: "takeSave"; ticket: number }
  | { type: "stop" };

export interface Stats {
  /** Frames of the game a second, as emulated. */
  fps: number;
  /** How that compares with what was asked for (1 = exactly; below, the computer cannot keep up). */
  ratio: number;
  /** The computer cannot run the game as fast as asked. */
  lagging: boolean;
}

export type FromWorker =
  | { type: "ready" }
  /** The game started. `tracked` says whether the tracker has a table for it (a Pokémon game it knows). */
  | { type: "loaded"; title: string; code: string; tracked: boolean }
  | { type: "failed"; code: number }
  | { type: "stats"; stats: Stats }
  /** The game wrote its save (sent a moment after the last write). */
  | { type: "save"; bytes: Uint8Array }
  | { type: "savedCopy"; ticket: number; bytes: Uint8Array }
  /** What the upload to the site is doing, and what the tracker found in the game ("ok", "no_save" at a title screen). */
  | { type: "uplink"; status: SyncStatus; state: string | null };
