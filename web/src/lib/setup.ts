// Works out where the player is in getting their game connected.
import type { GameStatus } from "../types";
import { TIMING, type SyncStatus } from "./sync";

export type FolderState = "loading" | "unsupported" | "none" | "needs-permission" | "connected";
export type StepState = "done" | "current" | "problem" | "upcoming";

export interface Step {
  id: "folder" | "script" | "save";
  title: string;
  detail: string;
  state: StepState;
}

interface Input {
  folder: FolderState;
  sync: SyncStatus | null;
  game: { status: GameStatus; message: string } | null;
}

export function setupSteps({ folder, sync, game }: Input): Step[] {
  const connected = folder === "connected";
  const age = sync?.fileAgeSeconds;
  const scriptRunning = connected && age != null && age <= TIMING.freshSeconds;
  const loaded = scriptRunning && game?.status === "ok";

  const folderStep: Step = {
    id: "folder",
    title: connected ? "Tracker folder connected" : "Get the tracker folder",
    detail: folder === "needs-permission"
      ? "Your browser needs your OK to read the folder again."
      : folder === "unsupported" ? "Sharing your game needs desktop Chrome or Edge." : "",
    state: connected ? "done"
      : folder === "unsupported" || folder === "needs-permission" ? "problem" : "current",
  };

  const scriptStep: Step = {
    id: "script",
    title: scriptRunning ? "Script running in DeSmuME" : "Start the script in DeSmuME",
    detail: scriptRunning || !connected ? ""
      : sync?.hasFile
        ? "No new data. Check that DeSmuME is running, not paused, with the script started."
        : "Waiting for you to run platinum_reader.lua in DeSmuME.",
    state: scriptRunning ? "done" : connected ? "current" : "upcoming",
  };

  // A refused upload matters more than what the server last knew about the game.
  const problem = scriptRunning && !loaded
    ? sync?.problem ?? (game?.status === "error" ? game.message : null)
    : null;
  const saveStep: Step = {
    id: "save",
    title: loaded ? "Game connected" : "See your game here",
    detail: problem ?? (loaded || !scriptRunning ? ""
      : game?.status === "waiting" ? game.message : "Reading your game…"),
    state: loaded ? "done" : problem ? "problem" : scriptRunning ? "current" : "upcoming",
  };

  return [folderStep, scriptStep, saveStep];
}
