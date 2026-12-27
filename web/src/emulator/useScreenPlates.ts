// Tells the game's worker what to draw on the game's own party screen and summary: the level cap, and the Pokémon each one is linked with (screenPlates.ts). Sent when it changes, and to
// each new session of the game.
import { useEffect, useMemo, useRef } from "react";
import { useCap } from "../preview/levelCap";
import { usePreview } from "../preview/parts";
import { plateData } from "./screenPlates";
import type { EmulatorSession } from "./session";

export function useScreenPlates({ session, partner, playing }: { session: { current: EmulatorSession | null }; partner: string; playing: boolean }) {
  const { state } = usePreview();
  const cap = useCap()?.cap ?? null;
  const data = useMemo(() => plateData(state, cap, partner), [state.mons, state.bonds, cap, partner]);
  const sent = useRef<{ to: EmulatorSession | null; text: string }>({ to: null, text: "" });
  useEffect(() => {
    const now = session.current;
    if (!playing || !now) {
      sent.current = { to: null, text: "" };
      return;
    }
    const text = JSON.stringify(data);
    if (sent.current.to === now && sent.current.text === text) return;
    sent.current = { to: now, text };
    now.setPlates(data);
  }, [data, playing, session]);
}
