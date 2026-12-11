// How a page's background worker talks to the server: the snapshot and heartbeat requests (compressed, with the headers that say whose game this is) and the small
// position requests. The worker that reads the Lua script's folder (worker/sync.worker.ts) and the one that runs the game itself (emulator/core.worker.ts) share it.
import type { Report } from "./sync";

const REQUEST_TIMEOUT_MS = 15000;

/** A short identifier for the text (what `createSync` compares to see whether the game changed). */
export async function hash(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function gzip(text: string) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

/** `player` is who this browser is signed in as: the server refuses the data if the browser has since changed account or run. `reader` says the game is being
 *  read from the emulator in this page (the server words its messages for that); left out, it is the folder the Lua script writes. */
export function createUploader(player: string, reader?: "emulator") {
  const identity: Record<string, string> = { "X-Soul-Link": "1", "X-Player": player, ...(reader ? { "X-Reader": reader } : {}) };

  async function send(path: string, { contentId, age, body }: Report) {
    const headers: Record<string, string> = { ...identity, "X-Content-Id": contentId, "X-Snapshot-Age": age.toFixed(1) };
    const options: RequestInit = { method: "POST", headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Content-Encoding"] = "gzip";
      options.body = await gzip(body);
    }
    const response = await fetch(path, options);
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  }

  async function sendPosition(text: string, age: string) {
    try {
      await fetch("/api/position", {
        method: "POST",
        headers: { ...identity, "X-Position-Age": age, "Content-Type": "application/json" },
        body: text,
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // The next position replaces this one.
    }
  }

  return { send, sendPosition, hash };
}
