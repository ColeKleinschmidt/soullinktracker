// The games and saves this browser keeps (IndexedDB). A game file is kept so the next visit is one click; it is stored in the player's own browser and never sent
// anywhere. Saves are kept apart from the games (a game file removed to free room leaves its save, so adding it back continues where it was).

export interface RomEntry {
  /** The SHA-1 of the game file: one id per game, hack and version. */
  id: string;
  title: string;
  code: string;
  size: number;
  added: number;
  played: number;
}

interface RomRecord extends RomEntry {
  file: Blob;
}

export interface SaveRecord {
  id: string;
  /** In DeSmuME's form, with its footer (see dsv.ts). */
  bytes: Uint8Array;
  modified: number;
}

const DATABASE = "soul-link-emulator";
let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("roms", { keyPath: "id" });
      request.result.createObjectStore("saves", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opened = null;
      reject(request.error);
    };
  });
  return opened;
}

async function run<T>(store: "roms" | "saves", mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open();
  return new Promise((resolve, reject) => {
    const request = work(database.transaction(store, mode).objectStore(store));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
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
  async putSave(id: string, bytes: Uint8Array): Promise<void> {
    await run("saves", "readwrite", (s) => s.put({ id, bytes, modified: Date.now() } satisfies SaveRecord));
  },
  async removeSave(id: string): Promise<void> {
    await run("saves", "readwrite", (s) => s.delete(id));
  },
};
