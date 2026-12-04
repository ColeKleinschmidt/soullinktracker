// The level cap. When it's on, it is the highest level of the next key trainer (one the story
// won't go past until you beat them: gym leaders, the Elite Four, the champion, Team Galactic's
// commanders and boss) that you haven't beaten, and it moves on as you beat them.
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { type MapPack, type TrainerMon, pictureUrl, useMapPack } from "./mapPack";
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
  /** The game's number for their trainer class, to find its picture. */
  classId?: number;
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
    mons: row[4], level: Math.max(...row[4].map((mon) => mon[1])), classId: trainers.classIds?.[row[1]],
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

/** The cap, in the middle of the party screen's top row: the trainer it comes from, and the level you may not pass. Only while the rule is on. */
export function LevelCapBadge() {
  const cap = useCap();
  const { state } = usePreview();
  const { map } = useMapPack(state.game);
  if (!cap) return null;
  const { trainer } = cap;
  return (
    <p title={`Until you beat ${trainer.className} ${trainer.name} · ${trainer.place}`} aria-label={`Level cap ${cap.cap}`}
      className="flex h-11 items-center gap-2 rounded-xl border-[3px] border-ink bg-[linear-gradient(#ffe27a,#d9a520)] pl-1.5 pr-1 text-[#1b2540] shadow-[inset_0_0_0_2px_#fff6c9aa,0_3px_0_#1c2947] [text-shadow:none]">
      {map && trainer.classId !== undefined && (
        <img src={pictureUrl(map.pack, `trainers/${trainer.classId}-icon.png`)} alt="" className="sprite size-8 rounded-full border-2 border-ink bg-white" />
      )}
      <span className="flex flex-col text-[0.7rem] font-bold uppercase leading-[0.8rem] tracking-wider"><span>Level</span><span>cap</span></span>
      <span className="grid h-8 min-w-12 place-items-center rounded-lg border-2 border-ink bg-[#14203d] px-2 text-2xl leading-none text-white shadow-[inset_0_2px_0_#ffffff22]">{cap.cap}</span>
    </p>
  );
}
