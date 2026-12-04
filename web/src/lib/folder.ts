// Finding the player's tracker folder and remembering it between visits.

const MARKERS = ["snapshot.json", "soullink_reader.lua", "platinum_reader.lua"]; // the old name still marks a folder
// Places to look if the player picks a folder one level up. `lua` comes first
// for people who run the script straight from the source code.
const NESTED = ["SoulLinkTracker", "lua"];

async function isTrackerFolder(folder: FileSystemDirectoryHandle): Promise<boolean> {
  for (const name of MARKERS) {
    try {
      await folder.getFileHandle(name);
      return true;
    } catch {
      // Not this one.
    }
  }
  return false;
}

/** The folder holding the script, or null if this clearly isn't it. */
export async function findTrackerFolder(
  folder: FileSystemDirectoryHandle,
): Promise<FileSystemDirectoryHandle | null> {
  if (await isTrackerFolder(folder)) return folder;
  for (const name of NESTED) {
    try {
      const child = await folder.getDirectoryHandle(name);
      if (await isTrackerFolder(child)) return child;
    } catch {
      // No such subfolder.
    }
  }
  return null;
}

export const WRONG_FOLDER =
  "That folder doesn't contain soullink_reader.lua. Choose the extracted SoulLinkTracker folder.";

export function wrongDropMessage(name: string): string {
  return name.toLowerCase().endsWith(".zip")
    ? "That's the zip file. Extract it first (right-click, Extract All), then drop the folder."
    : "That's a single file. Drop the whole SoulLinkTracker folder instead.";
}

// The folder handle is kept in IndexedDB. Each account remembers its own.
function withStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("soul-link", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("handles");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const transaction = open.result.transaction("handles", mode);
      const request = action(transaction.objectStore("handles"));
      transaction.oncomplete = () => {
        open.result.close();
        resolve(request.result);
      };
      transaction.onerror = () => reject(transaction.error);
    };
  });
}

const storageKey = (player: string) => `tracker-folder:${player.split("/")[1]}`;

export function loadFolder(player: string) {
  return withStore<FileSystemDirectoryHandle | undefined>("readonly", (store) =>
    store.get(storageKey(player)));
}

export function saveFolder(player: string, folder: FileSystemDirectoryHandle) {
  return withStore("readwrite", (store) => store.put(folder, storageKey(player)));
}
