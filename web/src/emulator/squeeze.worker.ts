// Squeezes a game's snapshot (see squeeze.ts): the browser's compressor holds the thread it runs on for a tenth of a second, so it runs here and not in the worker the game runs in.
import { packState } from "./states";

self.onmessage = async ({ data }: MessageEvent<{ id: number; raw: Uint8Array }>) => {
  let bytes: Uint8Array | null = null;
  try { bytes = await packState(data.raw); } catch { bytes = null; }
  postMessage({ id: data.id, bytes }, bytes ? { transfer: [bytes.buffer as ArrayBuffer] } : undefined);
};
