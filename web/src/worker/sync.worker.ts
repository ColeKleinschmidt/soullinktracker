// Reads the snapshot and uploads it from a background worker, which browsers
// slow down less than timers on a hidden page.
import { POSITION_POLL_MS, PositionQueue } from "../lib/position";
import { createSync, type Report, type SyncStatus } from "../lib/sync";

export interface StartMessage {
  folder: FileSystemDirectoryHandle;
  player: string;
}

export interface WorkerReport extends SyncStatus {
  /** Set when the folder can no longer be read. */
  fileError: string | null;
}

const POLL_MS = 500;
const REQUEST_TIMEOUT_MS = 15000;
let folder: FileSystemDirectoryHandle;
let player = "";
let sync: ReturnType<typeof createSync>;
let timer: number | undefined;
let generation = 0;
// The file as it was last read whole. Looking at it is cheap; reading 150 KB twice a second is not, so it is read only when it changes.
let readModified = -1;
// The player's position has its own tiny file (position.json, a few dozen bytes), forwarded the moment it changes, on a loop of its own that looks more often than the
// snapshot's (see lib/position.ts): the reader writes it twice a second, and each position goes with when the file was written so the partner's marker can walk steadily.
let positionModified = -1;
let positionTimer: number | undefined;
const positions = new PositionQueue();

async function sendPosition(text: string, age: string) {
  try {
    await fetch("/api/position", {
      method: "POST",
      headers: { "X-Soul-Link": "1", "X-Player": player, "X-Position-Age": age, "Content-Type": "application/json" },
      body: text,
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // The next position replaces this one.
  }
}

async function pollPosition(run: number) {
  try {
    // An older script has no position file, and it is briefly missing while the script replaces it.
    const file = await (await folder.getFileHandle("position.json")).getFile();
    if (file.lastModified !== positionModified) {
      positionModified = file.lastModified;
      positions.add(await file.text(), file.lastModified);
      void positions.flush(sendPosition);
    }
  } catch {
    // Nothing to forward this time.
  }
  if (run === generation) positionTimer = self.setTimeout(pollPosition, POSITION_POLL_MS, run);
}

async function hash(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function gzip(text: string) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

async function send(path: string, { contentId, age, body }: Report) {
  const headers: Record<string, string> = {
    "X-Soul-Link": "1",
    // The server refuses the data if this browser has since changed account or run.
    "X-Player": player,
    "X-Content-Id": contentId,
    "X-Snapshot-Age": age.toFixed(1),
  };
  const options: RequestInit = {
    method: "POST", headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers["Content-Encoding"] = "gzip";
    options.body = await gzip(body);
  }
  const response = await fetch(path, options);
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

async function poll(run: number) {
  const current = sync;
  let fileError: string | null = null;
  try {
    // Look the file up every time, because each write creates a new file.
    const handle = await folder.getFileHandle("snapshot.json");
    const file = await handle.getFile();
    if (file.lastModified !== readModified && await current.observe(await file.text(), file.lastModified)) {
      readModified = file.lastModified;
    }
  } catch (error) {
    // The file is briefly missing while the Lua script replaces it.
    const name = (error as Error).name;
    if (name !== "NotFoundError" && name !== "NotReadableError") fileError = name;
  }
  await current.tick(Date.now());
  if (run !== generation) return;
  postMessage({ ...current.status(Date.now()), fileError } satisfies WorkerReport);
  timer = self.setTimeout(poll, POLL_MS, run);
}

onmessage = ({ data }: MessageEvent<StartMessage>) => {
  self.clearTimeout(timer);
  self.clearTimeout(positionTimer);
  generation += 1;
  readModified = -1;
  positionModified = -1;
  positions.clear();
  ({ folder, player } = data);
  sync = createSync({ send, hash });
  void poll(generation);
  void pollPosition(generation);
};
