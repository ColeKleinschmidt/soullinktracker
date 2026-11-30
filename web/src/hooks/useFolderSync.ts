import { useCallback, useEffect, useRef, useState } from "react";
import {
  WRONG_FOLDER, findTrackerFolder, loadFolder, saveFolder, wrongDropMessage,
} from "../lib/folder";
import type { FolderState } from "../lib/setup";
import type { SyncStatus } from "../lib/sync";
import type { StartMessage, WorkerReport } from "../worker/sync.worker";

const supported = () => typeof window.showDirectoryPicker === "function";

/** Connects the player's tracker folder and keeps their game uploading. */
export function useFolderSync(player: string) {
  const [folderState, setFolderState] = useState<FolderState>(
    supported() ? "loading" : "unsupported");
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);
  const saved = useRef<FileSystemDirectoryHandle | null>(null);
  const lastReport = useRef("");

  const stop = useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
    lastReport.current = "";
    setSync(null);
  }, []);

  const start = useCallback((folder: FileSystemDirectoryHandle) => {
    stop();
    saved.current = folder;
    const next = new Worker(new URL("../worker/sync.worker.ts", import.meta.url),
      { type: "module" });
    next.onmessage = ({ data }: MessageEvent<WorkerReport>) => {
      if (data.fileError) {
        stop();
        setFolderState("needs-permission");
        return;
      }
      // The age ticks constantly; only re-render when something visible changes.
      const age = data.fileAgeSeconds;
      const text = JSON.stringify([data.hasFile, data.pending, data.problem,
        age === null ? null : age <= 15]);
      if (text !== lastReport.current) {
        lastReport.current = text;
        setSync(data);
      }
    };
    next.onerror = () => setError("Reading stopped unexpectedly. Reload the page.");
    next.postMessage({ folder, player } satisfies StartMessage);
    worker.current = next;
    setError(null);
    setFolderState("connected");
  }, [player, stop]);

  // Reconnect to the folder used last time.
  useEffect(() => {
    if (!supported()) return;
    let cancelled = false;
    (async () => {
      const folder = await loadFolder(player);
      if (cancelled) return;
      if (!folder) {
        setFolderState("none");
        return;
      }
      saved.current = folder;
      const permission = await folder.queryPermission({ mode: "read" });
      if (cancelled) return;
      if (permission === "granted") start(folder);
      else setFolderState("needs-permission");
    })().catch(() => !cancelled && setFolderState("none"));
    return () => {
      cancelled = true;
      stop();
    };
  }, [player, start, stop]);

  const connect = useCallback(async (picked: FileSystemDirectoryHandle) => {
    const folder = await findTrackerFolder(picked);
    if (!folder) {
      setError(WRONG_FOLDER);
      return;
    }
    start(folder);
    // Connected either way; failing to remember it only costs a click next time.
    await saveFolder(player, folder).catch(() => undefined);
  }, [player, start]);

  const choose = useCallback(async () => {
    try {
      await connect(await window.showDirectoryPicker!({ id: "soul-link", mode: "read" }));
    } catch (problem) {
      if ((problem as Error).name !== "AbortError") {
        setError(`Could not open that folder. ${(problem as Error).message}`);
      }
    }
  }, [connect]);

  const drop = useCallback(async (data: DataTransfer) => {
    const item = [...data.items].find((entry) => entry.kind === "file");
    // This must be called before anything is awaited, or the drop data is gone.
    const pending = item?.getAsFileSystemHandle?.();
    try {
      const handle = await pending;
      if (!handle) setError("Drop your SoulLinkTracker folder here, or use Choose folder.");
      else if (handle.kind === "file") setError(wrongDropMessage(handle.name));
      else await connect(handle as FileSystemDirectoryHandle);
    } catch (problem) {
      setError(`Could not open that folder. ${(problem as Error).message}`);
    }
  }, [connect]);

  const reconnect = useCallback(async () => {
    const folder = saved.current;
    if (!folder) return;
    try {
      if (await folder.requestPermission({ mode: "read" }) !== "granted") {
        setError("Access was not allowed.");
        return;
      }
      // Fails if the folder has since been moved or deleted.
      const found = await findTrackerFolder(folder);
      if (found) {
        start(found);
        return;
      }
    } catch {
      // Handled below.
    }
    setFolderState("none");
    setError("The tracker folder was moved or deleted. Connect it again.");
  }, [start]);

  return { folderState, sync, error, choose, drop, reconnect };
}

export type FolderSync = ReturnType<typeof useFolderSync>;
