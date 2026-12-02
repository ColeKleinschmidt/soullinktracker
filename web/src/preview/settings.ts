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
  textShadow: boolean;
  hoverSize: "small" | "full";
  partyOrder: "linked" | "game";
  showHpNumbers: boolean;
  /** How long the mouse rests on a Pokémon before its pop-up. 0 turns them off. */
  popupMs: 0 | 350 | 700 | 1400;
  pcPreviewWhen: "always" | "locked";
}

export const DEFAULTS: Settings = {
  theme: "distortion", backdrop: "#2f6c9c", movingBar: true, sprites: "animated", motion: true, showItems: true, rotomVisits: true, showIvs: true, showEvs: true, showFriendship: true,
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
      return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SAVED_AS) ?? "{}") };
    } catch {
      return DEFAULTS;
    }
  });
  const change = (next: Partial<Settings>) => setSettings((old) => {
    const merged = { ...old, ...next };
    localStorage.setItem(SAVED_AS, JSON.stringify(merged));
    return merged;
  });
  return [settings, change] as const;
}
