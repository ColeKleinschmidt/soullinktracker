// The games and saves this browser keeps (IndexedDB). A game file is kept so the next visit is one click; it is stored in the player's own browser and never sent
// anywhere. Saves are kept apart from the games (a game file removed to free room leaves its save, so adding it back continues where it was). Save states (states.ts) are
// kept with them, one record a slot.
import { hashBytes, type StateRecord } from "./states";

export interface RomEntry {
  /** The SHA-1 of the game file: one id per game, hack and version. */
  id: string;
  title: string;
  code: string;
  size: number;
  added: number;
  played: number;
  /** What the file was called when it was chosen (a hack is named from it: see `gameName` in rom.ts). Absent for a game kept before this was noted. */
  fileName?: string;
  /** The tracker knows the game but this file's program is not one it checked (a hack that keeps the game's header, or another version). Known once the game has been started. */
  custom?: boolean;
}

interface RomRecord extends RomEntry {
  file: Blob;
}

export interface SaveRecord {
  id: string;
  /** In DeSmuME's form, with its footer (see dsv.ts). */
  bytes: Uint8Array;
  modified: number;
  /** `hashBytes` of the bytes (saves kept before this was added have none). */
  hash?: string;
}

const DATABASE = "soul-link-emulator";
type StoreName = "roms" | "saves" | "states";
let opened: Promise<IDBDatabase> | null = null;
/** The browser could not move the database to this page's version because another tab of the site still has the old one open (a tab loaded before an update). */
let blocked = false;
const waiting = new Set<(error: Error) => void>();

/** Thrown, at once, by everything here while another tab of the site holds the database (see `blocked`). The browser waits for that tab, however long that is; the player must not. */
export class StorageBusy extends Error {
  constructor() {
    super("Another tab of this site is holding this browser's games and saves.");
    this.name = "StorageBusy";
  }
}

export const isBusy = (error: unknown): error is StorageBusy => error instanceof StorageBusy;

/** What went wrong with a write, sorted by what the player can do about it: another tab holds the database (`busy`), the browser has no room (`room`), or something else (`other`, with the
 *  browser's own name for it so that it can be told apart). Everything that failed used to be called "out of room", which sent a player with no states at all looking for one to delete. */
export function describeFailure(failure: unknown): { kind: "busy" | "room" | "other"; name: string } {
  if (isBusy(failure)) return { kind: "busy", name: "StorageBusy" };
  const name = failure && typeof failure === "object" && "name" in failure && typeof failure.name === "string" ? failure.name : "Error";
  // Chrome and Firefox both say QuotaExceededError; an older Firefox said NS_ERROR_DOM_QUOTA_REACHED.
  return { kind: name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" ? "room" : "other", name };
}

/** What this browser says it allows this site to keep, and how much is used (null when it does not say). */
export async function storageRoom(): Promise<{ used: number; quota: number } | null> {
  try {
    const estimate = await navigator.storage?.estimate?.();
    return estimate?.quota ? { used: estimate.usage ?? 0, quota: estimate.quota } : null;
  } catch {
    return null;
  }
}

/** A size for a sentence: "282 MB", "11 GB". */
export function sizeWords(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

function open(): Promise<IDBDatabase> {
  if (!opened) {
    opened = new Promise((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(DATABASE, 2);
      } catch (failure) {
        opened = null;
        reject(failure);
        return;
      }
      request.onupgradeneeded = () => {
        // Version 1 had the games and the saves; version 2 adds the states (what was kept stays).
        const names = request.result.objectStoreNames;
        if (!names.contains("roms")) request.result.createObjectStore("roms", { keyPath: "id" });
        if (!names.contains("saves")) request.result.createObjectStore("saves", { keyPath: "id" });
        if (!names.contains("states")) request.result.createObjectStore("states", { keyPath: "key" }).createIndex("game", "game");
      };
      // The request stays open: if the other tab goes (or is reloaded), it completes by itself and the next try finds the database ready.
      request.onblocked = () => {
        blocked = true;
        for (const give of waiting) give(new StorageBusy());
        waiting.clear();
      };
      request.onsuccess = () => {
        blocked = false;
        const database = request.result;
        // A newer page of the site asking for a newer version: let go, so this page never makes another wait.
        database.onversionchange = () => {
          database.close();
          opened = null;
        };
        resolve(database);
      };
      request.onerror = () => {
        opened = null;
        blocked = false;
        reject(request.error);
      };
    });
  }
  if (blocked) return Promise.reject(new StorageBusy());
  const ready = opened;
  return new Promise((resolve, reject) => {
    waiting.add(reject);
    ready.then(resolve, reject).finally(() => waiting.delete(reject));
  });
}

/** Done when the transaction is: a write that the browser could not commit (no room left, a disk that said no) fails at the commit, after its request has said it worked, so waiting for the
 *  request alone reported states as kept that were not. */
async function run<T>(store: StoreName, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open();
  return new Promise((resolve, reject) => {
    try {
      const transaction = database.transaction(store, mode);
      const request = work(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      // A request that fails aborts its transaction, whose error is the same one; a commit that fails has only the transaction's. So the transaction is what is listened to.
      transaction.onabort = () => reject(transaction.error ?? request.error ?? new DOMException("The browser cancelled the write.", "AbortError"));
    } catch (failure) {
      reject(failure);
    }
  });
}

/** The SHA-1 of a game file, as hex. */
export async function sha1(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const supported = () => typeof indexedDB !== "undefined";

export const library = {
  /** The games kept, most recently played first. */
  async roms(): Promise<RomEntry[]> {
    const all = await run<RomRecord[]>("roms", "readonly", (s) => s.getAll());
    return all.map(({ file: _file, ...entry }) => entry).sort((a, b) => b.played - a.played);
  },
  async rom(id: string): Promise<{ entry: RomEntry; file: Blob } | null> {
    const record = await run<RomRecord | undefined>("roms", "readonly", (s) => s.get(id));
    if (!record) return null;
    const { file, ...entry } = record;
    return { entry, file };
  },
  async putRom(entry: RomEntry, file: Blob): Promise<void> {
    await run("roms", "readwrite", (s) => s.put({ ...entry, file }));
    // Ask the browser not to clear it when it needs room (it may say no, and that is fine).
    void navigator.storage?.persist?.().catch(() => undefined);
  },
  /** What starting the game showed about the file (see `RomEntry.custom`). */
  async noteGame(id: string, about: Partial<Pick<RomEntry, "fileName" | "custom">>): Promise<void> {
    const record = await run<RomRecord | undefined>("roms", "readonly", (s) => s.get(id));
    if (record) await run("roms", "readwrite", (s) => s.put({ ...record, ...about }));
  },
  async played(id: string): Promise<void> {
    const record = await run<RomRecord | undefined>("roms", "readonly", (s) => s.get(id));
    if (record) await run("roms", "readwrite", (s) => s.put({ ...record, played: Date.now() }));
  },
  async removeRom(id: string): Promise<void> {
    await run("roms", "readwrite", (s) => s.delete(id));
  },
  async save(id: string): Promise<SaveRecord | null> {
    return (await run<SaveRecord | undefined>("saves", "readonly", (s) => s.get(id))) ?? null;
  },
  /** `modified` is when the game's save was read (the default: now). A save state taken after that holds this save or a newer one, which is how states.ts tells whether a
   *  state may be started from. */
  async putSave(id: string, bytes: Uint8Array, modified = Date.now()): Promise<void> {
    await run("saves", "readwrite", (s) => s.put({ id, bytes, modified, hash: hashBytes(bytes) } satisfies SaveRecord));
  },
  async removeSave(id: string): Promise<void> {
    await run("saves", "readwrite", (s) => s.delete(id));
  },
  /** Every state kept for a game (the player's slots and the automatic ones). */
  async states(game: string): Promise<StateRecord[]> {
    return run<StateRecord[]>("states", "readonly", (s) => s.index("game").getAll(game));
  },
  async putState(record: StateRecord): Promise<void> {
    try {
      await run("states", "readwrite", (s) => s.put(record));
    } catch (failure) {
      // A failure that is not about room or another tab (the database closing under us for a newer page, a disk hiccup) is tried once more; the next try reopens it if need be.
      if (describeFailure(failure).kind !== "other") throw failure;
      await new Promise((done) => setTimeout(done, 400));
      await run("states", "readwrite", (s) => s.put(record));
    }
  },
  async removeState(key: string): Promise<void> {
    await run("states", "readwrite", (s) => s.delete(key));
  },
};
