// Works out where the player is in connecting their game through the helper (the program that reads DeSmuME from outside; see docs/HELPER_AND_INSTALL_PLAN.md).
import type { GameStatus, GameVia } from "../types";

export type HelperStepState = "done" | "current" | "problem" | "upcoming";

export interface HelperStep {
  id: "download" | "pair" | "game";
  title: string;
  detail: string;
  state: HelperStepState;
}

export interface HelperInput {
  /** What the site says about the download; null until it has answered. */
  download: { available: boolean } | null;
  /** The helpers paired with this account; null until the list has loaded. */
  devices: readonly unknown[] | null;
  /** The player already has the helper, or has clicked to download it. */
  haveIt: boolean;
  /** How the player's own game is being read, as the site last saw it. */
  game: { status: GameStatus; message: string; via?: GameVia | null } | null;
}

export function helperSteps({ download, devices, haveIt, game }: HelperInput): HelperStep[] {
  const paired = (devices?.length ?? 0) > 0;
  const reading = game?.via === "helper";
  const connected = reading && game?.status === "ok";

  const downloadStep: HelperStep = {
    id: "download",
    title: paired || haveIt ? "You have the helper" : "Download the helper",
    detail: !paired && !haveIt && download && !download.available ? "The helper isn't published yet. Use the script below for now." : "",
    state: paired || haveIt ? "done" : download && !download.available ? "problem" : "current",
  };

  const pairStep: HelperStep = {
    id: "pair",
    title: paired ? "Paired with this account" : "Pair it with a code",
    detail: "",
    state: paired ? "done" : haveIt ? "current" : "upcoming",
  };

  // What the site says about the game matters once the helper has paired; until it has sent something, it is just waiting for it.
  const trouble = paired && reading && (game?.status === "stale" || game?.status === "error");
  const gameStep: HelperStep = {
    id: "game",
    title: connected ? "Game connected" : "Open your game",
    detail: connected || !paired ? ""
      : reading ? game?.message ?? ""
        : game?.via === "page" ? "Your game is being read by the script and folder, not the helper." : "Waiting for the helper…",
    state: connected ? "done" : trouble ? "problem" : paired ? "current" : "upcoming",
  };

  return [downloadStep, pairStep, gameStep];
}

/** A line about one player's connection, for the Run page. */
export function connectionLine(player: { status: GameStatus; via?: GameVia | null }): { text: string; tone: "good" | "warn" | "muted" } {
  const how = player.via === "helper" ? "the helper" : player.via === "page" ? "the script" : player.via === "emulator" ? "your browser" : null;
  if (player.status === "ok") return { text: how ? `Connected through ${how}` : "Connected", tone: "good" };
  if (player.status === "stale") return { text: how ? `Lost contact with ${how}` : "Lost contact", tone: "warn" };
  if (player.status === "error") return { text: "Can't read the game", tone: "warn" };
  return { text: how ? `Waiting for the game (${how})` : "Not connected yet", tone: "muted" };
}

/** How long a pairing code has left, as m:ss ("0:00" once it has run out). */
export function timeLeft(expiresAt: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** A code as shown, in two halves so it is easy to read out and type (the helper takes it with or without the dash). */
export const spacedCode = (code: string) => (code.length === 6 ? `${code.slice(0, 3)}-${code.slice(3)}` : code);
