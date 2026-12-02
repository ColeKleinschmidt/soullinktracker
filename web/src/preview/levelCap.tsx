// The level cap: a number you set by hand, or the highest level of the next big trainer
// (gym leader, Elite Four member or champion) that you haven't beaten.
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { type MapPack, useMapPack } from "./mapPack";
import { usePreview } from "./parts";
import type { Rules } from "./data";

export interface LevelCap {
  cap: number;
  /** What the cap comes from, in words. */
  label: string;
  /** True when it follows a trainer, so the picker applies. */
  fromTrainer: boolean;
}

const highest = (mons: [number, number][]) => Math.max(...mons.map((mon) => mon[1]));

/** The cap now in force, or null if there isn't one. */
export function capFor(rules: Rules, defeated: number[] | undefined, pack: MapPack | undefined): LevelCap | null {
  const trainers = pack?.trainers;
  if (rules.levelCapAuto && trainers?.list.length) {
    const beaten = new Set(defeated ?? []);
    const byNumber = new Map(trainers.list.map((row) => [row[0], row]));
    const target = byNumber.get(rules.capTrainer)
      ?? trainers.milestones.map((number) => byNumber.get(number)).find((row) => row && !beaten.has(row[0]));
    if (target) {
      return {
        cap: highest(target[4]), fromTrainer: true,
        label: `${trainers.classes[target[1]]} ${target[2]} · ${trainers.places[target[3]]}`,
      };
    }
    return null;
  }
  return rules.levelCap > 0 ? { cap: rules.levelCap, label: "Set in your rules", fromTrainer: false } : null;
}

const CapContext = createContext<LevelCap | null>(null);

/** Works the cap out once for every screen under it. */
export function CapProvider({ children }: { children: ReactNode }) {
  const { state } = usePreview();
  const { map } = useMapPack(state.game);
  const defeated = state.players.mine.defeated ?? undefined;
  const cap = useMemo(() => capFor(state.rules, defeated, map?.pack), [state.rules, defeated, map]);
  return <CapContext.Provider value={cap}>{children}</CapContext.Provider>;
}

export const useCap = () => useContext(CapContext);

/** The cap across the top of the party screen, with a way to pick which trainer it follows. */
export function LevelCapBar() {
  const { state, dispatch } = usePreview();
  const { map } = useMapPack(state.game);
  const cap = useCap();
  if (!cap) return null;
  const trainers = map?.pack.trainers;
  const byNumber = new Map((trainers?.list ?? []).map((row) => [row[0], row]));
  return (
    <section aria-label="Level cap" className="panel flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5">
      <p className="flex items-baseline gap-2">
        <span className="text-muted">Level cap</span>
        <span className="text-3xl leading-none">{cap.cap}</span>
      </p>
      <p className="min-w-0 flex-1 truncate text-muted">{cap.label}</p>
      {cap.fromTrainer && trainers && (
        <label className="flex items-center gap-2">
          <span className="text-muted">Following</span>
          <select value={state.rules.capTrainer} aria-label="Which trainer sets the level cap"
            onChange={(event) => dispatch({ type: "rules", rules: { capTrainer: Number(event.target.value) } })}
            className="rounded-md border-2 border-ink bg-white px-2 py-0.5">
            <option value={0}>The next big battle</option>
            {trainers.milestones.map((number) => {
              const row = byNumber.get(number);
              return row && <option key={number} value={number}>{trainers.classes[row[1]]} {row[2]} (Lv {highest(row[4])})</option>;
            })}
          </select>
        </label>
      )}
    </section>
  );
}
