// The level cap. When it's on, it is the highest level of the next key trainer (one the story
// won't go past until you beat them: gym leaders, the Elite Four, the champion, Team Galactic's
// commanders and boss) that you haven't beaten, and it moves on as you beat them.
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { type MapPack, type TrainerMon, useMapPack } from "./mapPack";
import { usePreview } from "./parts";
import type { Rules } from "./data";

/** A trainer, as the screens show them. */
export interface TrainerInfo {
  number: number;
  name: string;
  className: string;
  place: string;
  /** [species, level] for each Pokémon they carry. */
  mons: TrainerMon[];
  /** The highest level among them. */
  level: number;
}

export interface LevelCap {
  cap: number;
  /** The trainer the cap comes from. */
  trainer: TrainerInfo;
}

interface Context {
  cap: LevelCap | null;
  /** The next key trainer, whether or not the cap is on. */
  next: TrainerInfo | null;
}

/** The next key trainer not yet beaten. */
export function nextBigTrainer(defeated: number[] | undefined, pack: MapPack | undefined): TrainerInfo | null {
  const trainers = pack?.trainers;
  if (!trainers?.list.length) return null;
  const beaten = new Set(defeated ?? []);
  const byNumber = new Map(trainers.list.map((row) => [row[0], row]));
  const row = trainers.milestones.map((number) => byNumber.get(number)).find((one) => one && !beaten.has(one[0]));
  if (!row) return null;
  return {
    number: row[0], name: row[2], className: trainers.classes[row[1]], place: trainers.places[row[3]],
    mons: row[4], level: Math.max(...row[4].map((mon) => mon[1])),
  };
}

export const capFor = (rules: Rules, next: TrainerInfo | null): LevelCap | null =>
  rules.levelCapAuto && next ? { cap: next.level, trainer: next } : null;

const TrainerContext = createContext<Context>({ cap: null, next: null });

/** Works these out once for every screen under it. */
export function CapProvider({ children }: { children: ReactNode }) {
  const { state } = usePreview();
  const { map } = useMapPack(state.game);
  const defeated = state.players.mine.defeated ?? undefined;
  const value = useMemo(() => {
    const next = nextBigTrainer(defeated, map?.pack);
    return { next, cap: capFor(state.rules, next) };
  }, [state.rules, defeated, map]);
  return <TrainerContext.Provider value={value}>{children}</TrainerContext.Provider>;
}

export const useCap = () => useContext(TrainerContext).cap;
export const useNextTrainer = () => useContext(TrainerContext).next;

/** The cap, small enough to sit in the middle of the party screen's top row. Only while the rule is on. */
export function LevelCapBadge() {
  const cap = useCap();
  if (!cap) return null;
  return (
    <p title={`Until you beat ${cap.trainer.className} ${cap.trainer.name} · ${cap.trainer.place}`}
      aria-label={`Level cap ${cap.cap}`}
      className="flex items-center gap-2 rounded-lg border-2 border-ink bg-[#cca832] px-3 py-0.5 text-[#1b2540] shadow-[0_3px_0_#1c2947] [text-shadow:none]">
      <span>Level cap</span>
      <span className="text-2xl leading-none">{cap.cap}</span>
    </p>
  );
}
