// The level cap. When it's on, it is the highest level of the next key trainer (one the story
// won't go past until you beat them: gym leaders, the Elite Four, the champion, Team Galactic's
// commanders and boss) that you haven't beaten, and it moves on as you beat them.
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { type MapPack, type TrainerMon, pictureUrl, useMapPack } from "./mapPack";
import { ownerOf } from "./data";
import { gameProfile } from "./games";
import { usePreview } from "./parts";
import { beatenWith, starterOf, variantsOf, versionFor, withRival } from "./trainerLinks";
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
export function nextBigTrainer(defeated: number[] | undefined, pack: MapPack | undefined, starter: number | null = null): TrainerInfo | null {
  const trainers = pack?.trainers;
  if (!pack || !trainers?.list.length) return null;
  const beaten = beatenWith(pack, defeated);
  const byNumber = new Map(trainers.list.map((row) => [row[0], row]));
  const milestone = trainers.milestones.map((number) => byNumber.get(number)).find((one) => one && !beaten.has(one[0]));
  if (!milestone) return null;
  // A fight that comes in versions: the one that will be fought.
  const versions = variantsOf(pack, milestone[0]);
  const row = (versions && byNumber.get(versionFor(versions, starter))) || milestone;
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
  const starter = useStarter();
  const pack = useRivalPack(map?.pack);
  const value = useMemo(() => {
    const next = nextBigTrainer(defeated, pack, starter);
    return { next, cap: capFor(state.rules, next) };
  }, [state.rules, defeated, pack, starter]);
  return <TrainerContext.Provider value={value}>{children}</TrainerContext.Provider>;
}

/** A map pack with the rival under the name this player gave him in their game. */
export function useRivalPack(pack: MapPack | undefined): MapPack | undefined {
  const { state } = usePreview();
  const name = state.players.mine.rival;
  return useMemo(() => withRival(pack, name), [pack, name]);
}

/** Which of the game's starters the player has (0 for the first), or null. */
export function useStarter(): number | null {
  const { state } = usePreview();
  const lines = gameProfile(state.game).starters;
  const mine = Object.values(state.mons).filter((mon) => ownerOf(mon.key) === "mine").map((mon) => mon.species_id);
  return starterOf(mine, lines);
}

export const useCap = () => useContext(TrainerContext).cap;
export const useNextTrainer = () => useContext(TrainerContext).next;

/** The cap, in the middle of the party screen's top row: the trainer it comes from, and the level you may not pass. Only while the rule is on. */
export function LevelCapBadge() {
  const cap = useCap();
  const { state, openTrainer } = usePreview();
  const { map } = useMapPack(state.game);
  const reveal = state.rules.showKeyTrainers;
  if (!cap) return null;
  const { trainer } = cap;
  return (
    <p title={reveal ? `Until you beat ${trainer.className} ${trainer.name} · ${trainer.place}` : "Until you beat the next key trainer"} aria-label={`Level cap ${cap.cap}`}
      className="flex h-14 items-center gap-3 rounded-2xl border-[3px] border-ink bg-[linear-gradient(#ffe27a,#d9a520)] pl-2 pr-1.5 text-[#1b2540] shadow-[inset_0_0_0_2px_#fff6c9aa,0_4px_0_#1c2947] [text-shadow:none]">
      {reveal && map && trainer.classId !== undefined && (
        // The trainer's picture is the way to their card in the Trainers screen.
        <button type="button" onClick={() => openTrainer(trainer.number)} aria-label={`Show ${trainer.className} ${trainer.name} in Trainers`} title={`Show ${trainer.className} ${trainer.name}'s card`}
          className="rounded-full transition hover:scale-110 hover:brightness-105 active:scale-95 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink">
          <img src={pictureUrl(map.pack, `trainers/${trainer.classId}-icon.png`)} alt="" className="sprite size-10 rounded-full border-2 border-ink bg-white" />
        </button>
      )}
      {!reveal && <span aria-hidden className="grid size-10 place-items-center rounded-full border-2 border-ink bg-white text-2xl leading-none">?</span>}
      <span className="whitespace-nowrap text-lg font-bold uppercase leading-none tracking-wider">Level cap</span>
      <span className="grid h-11 min-w-16 place-items-center rounded-xl border-2 border-ink bg-[#14203d] px-3 text-4xl leading-none text-white shadow-[inset_0_2px_0_#ffffff22]">{cap.cap}</span>
    </p>
  );
}
