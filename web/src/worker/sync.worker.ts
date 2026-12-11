// Reads the snapshot and uploads it from a background worker, which browsers
// slow down less than timers on a hidden page.
import { POSITION_POLL_MS, PositionQueue } from "../lib/position";
import { createSync, type SyncStatus } from "../lib/sync";
import { createUploader } from "../lib/upload";

export interface StartMessage {
  folder: FileSystemDirectoryHandle;
  player: string;
}

export interface WorkerReport extends SyncStatus {
  /** Set when the folder can no longer be read. */
  fileError: string | null;
}

const POLL_MS = 500;
let folder: FileSystemDirectoryHandle;
let uploader: ReturnType<typeof createUploader>;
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

async function pollPosition(run: number) {
  try {
    // An older script has no position file, and it is briefly missing while the script replaces it.
    const file = await (await folder.getFileHandle("position.json")).getFile();
    if (file.lastModified !== positionModified) {
      positionModified = file.lastModified;
      positions.add(await file.text(), file.lastModified);
      void positions.flush(uploader.sendPosition);
    }
  } catch {
    // Nothing to forward this time.
  }
  if (run === generation) positionTimer = self.setTimeout(pollPosition, POSITION_POLL_MS, run);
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
  folder = data.folder;
  uploader = createUploader(data.player);
  sync = createSync({ send: uploader.send, hash: uploader.hash });
  void poll(generation);
  void pollPosition(generation);
};
