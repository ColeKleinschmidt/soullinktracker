// Packs a snapshot of the game to keep it, on a thread of its own. The game's worker makes the snapshot (about ten milliseconds, under one frame) and lets it go; squeezing it
// takes a tenth of a second on the thread that does it, which in the game's worker is six or seven frames of the game standing still (measured 2026-12-14: 97 to 121 ms of
// every automatic save). The snapshot travels from one thread to the next without being copied.
import { packState } from "./states";

/** How long a snapshot may take to be squeezed before it is given up on (a thread that never answers must not hold up the saves after it). */
const GIVE_UP_MS = 20_000;

let worker: Worker | null | undefined; // undefined: not made yet; null: this browser would not make one
let counter = 0;
const waiting = new Map<number, (bytes: Uint8Array | null) => void>();

function make(): Worker | null {
  try {
    const made = new Worker(new URL("./squeeze.worker.ts", import.meta.url), { type: "module" });
    made.onmessage = ({ data }: MessageEvent<{ id: number; bytes: Uint8Array | null }>) => {
      waiting.get(data.id)?.(data.bytes);
      waiting.delete(data.id);
    };
    made.onerror = () => {
      // Whatever it was holding is gone with it: those snapshots fail, and the next one is squeezed in the page.
      for (const [, answer] of waiting) answer(null);
      waiting.clear();
      made.terminate();
      worker = null;
    };
    return made;
  } catch {
    return null;
  }
}

/** The snapshot as it is kept (null: it could not be packed). It is handed over: `raw` cannot be used after this. */
export function squeeze(raw: Uint8Array): Promise<Uint8Array | null> {
  if (worker === undefined) worker = make();
  if (!worker) return packState(raw).catch(() => null);
  const thread = worker;
  return new Promise((resolve) => {
    const id = ++counter;
    const timer = setTimeout(() => { if (waiting.delete(id)) resolve(null); }, GIVE_UP_MS);
    waiting.set(id, (bytes) => { clearTimeout(timer); resolve(bytes); });
    thread.postMessage({ id, raw }, [raw.buffer as ArrayBuffer]);
  });
}
