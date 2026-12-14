// What the player has chosen for the game player in this browser: volume, speed and the controls. Kept apart from the tracker's own settings (preview/settings.ts).
import { useCallback, useState } from "react";
import { DEFAULT_CONTROLS, readControls, type Controls } from "./input";
import { NORMAL_STEP, clampStep } from "./speed";
import { SLOT_COUNT } from "./states";

export interface EmulatorSettings {
  /** 0 to 1. */
  volume: number;
  muted: boolean;
  /** Fast Forward is silent (the sound is high and quick when it is not). */
  muteFast: boolean;
  /** A step of DeSmuME's speed table (see speed.ts): the normal one unless the player moved it. */
  step: number;
  controls: Controls;
  /** The save slot (1 to 8) Quick save and Quick load use. */
  quickSlot: number;
  /** The other player is drawn over the game when they are in the same place. */
  showPartner: boolean;
  /** The lead Pokémon of each player follows them in the game, drawn over it like the partner. */
  showFollowers: boolean;
  /** Pick up where the player left off: automatic save states are kept, and the game starts from the newest. */
  resume: boolean;
  /** The game's own save is also kept on the player's account (when signed in), so another computer can continue the game (cloud.ts). */
  cloudSave: boolean;
}

const SAVED_AS = "soul-link-emulator";

export function readSettings(text: string | null): EmulatorSettings {
  const fresh: EmulatorSettings = { volume: 0.8, muted: false, muteFast: false, step: NORMAL_STEP, controls: structuredClone(DEFAULT_CONTROLS), quickSlot: 1, resume: true, showPartner: true, showFollowers: true, cloudSave: true };
  if (!text) return fresh;
  try {
    const saved = JSON.parse(text) as Partial<EmulatorSettings>;
    return {
      volume: typeof saved.volume === "number" ? Math.min(1, Math.max(0, saved.volume)) : fresh.volume,
      muted: saved.muted === true,
      muteFast: saved.muteFast === true,
      step: typeof saved.step === "number" ? clampStep(saved.step) : fresh.step,
      controls: readControls(JSON.stringify(saved.controls ?? null)),
      quickSlot: Number.isInteger(saved.quickSlot) && saved.quickSlot! >= 1 && saved.quickSlot! <= SLOT_COUNT ? saved.quickSlot! : fresh.quickSlot,
      resume: saved.resume !== false,
      cloudSave: saved.cloudSave !== false,
      showPartner: saved.showPartner !== false,
      showFollowers: saved.showFollowers !== false,
    };
  } catch {
    return fresh;
  }
}

export function useEmulatorSettings() {
  const [settings, setSettings] = useState<EmulatorSettings>(() => {
    try {
      return readSettings(localStorage.getItem(SAVED_AS));
    } catch {
      return readSettings(null);
    }
  });
  const change = useCallback((next: Partial<EmulatorSettings>) => {
    setSettings((old) => {
      const merged = { ...old, ...next };
      try {
        localStorage.setItem(SAVED_AS, JSON.stringify(merged));
      } catch {
        // Not kept this time; it still applies until the page is closed.
      }
      return merged;
    });
  }, []);
  return [settings, change] as const;
}
