// How the tracker looks in this browser. These aren't part of any run.
import { useState } from "react";

export interface Settings {
  theme: string;
  /** The color behind every screen. */
  backdrop: string;
  /** Whether the top bar's background moves. */
  movingBar: boolean;
  /** Moving Pokémon, or one of two kinds of still picture. */
  sprites: "animated" | "platinum" | "still";
  /** Other movement, such as pop-ups sliding in. */
  motion: boolean;
  showItems: boolean;
  /** Rotom's occasional visits to the link cables. */
  rotomVisits: boolean;
  /** Numbers the games don't show you, each of which can be hidden. */
  showIvs: boolean;
  showEvs: boolean;
  showFriendship: boolean;
  /** Show each trainer's Pokémon, moves and items on the Trainers screen. Off hides them, for a blind run. */
  showTrainerTeams: boolean;
  textShadow: boolean;
  hoverSize: "small" | "full";
  partyOrder: "linked" | "game";
  showHpNumbers: boolean;
  /** How long the mouse rests on a Pokémon before its pop-up. 0 turns them off. */
  popupMs: 0 | 350 | 700 | 1400;
  pcPreviewWhen: "always" | "locked";
}

export const DEFAULTS: Settings = {
  // Empty means the game's own first banner, which for Platinum is Platinum Skies.
  theme: "", backdrop: "#2f6c9c", movingBar: true, sprites: "animated", motion: true, showItems: true, rotomVisits: true, showIvs: true, showEvs: true, showFriendship: true, showTrainerTeams: true,
  textShadow: true, hoverSize: "small", partyOrder: "linked", showHpNumbers: true,
  popupMs: 700, pcPreviewWhen: "always",
};

const SAVED_AS = "soul-link-preview-settings";

/** Colors the page behind every screen. */
export function paintBackdrop(color: string) {
  document.body.style.background = `linear-gradient(color-mix(in srgb, ${color}, white 22%), ${color} 60rem) ${color}`;
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED_AS) ?? "{}");
      // Distortion World used to be the default and was saved along with every other setting,
      // so it only counts as a choice if it is picked again.
      if (saved.theme === "distortion" && !localStorage.getItem(`${SAVED_AS}-picked`)) delete saved.theme;
      return { ...DEFAULTS, ...saved };
    } catch {
      return DEFAULTS;
    }
  });
  const change = (next: Partial<Settings>) => setSettings((old) => {
    const merged = { ...old, ...next };
    if (next.theme !== undefined) localStorage.setItem(`${SAVED_AS}-picked`, "1");
    localStorage.setItem(SAVED_AS, JSON.stringify(merged));
    return merged;
  });
  return [settings, change] as const;
}
