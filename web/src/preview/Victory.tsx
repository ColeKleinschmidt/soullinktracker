// The party that beat a trainer, kept when the tracker saw the fight end, and who has beaten them so far.
import type { CSSProperties } from "react";
import type { Pokemon } from "../types";
import { PARTNER, type WonWith } from "./data";
import { NavIcon } from "./NavIcon";
import { PetSprite } from "./pokemon";
import { usePreview } from "./parts";
import { isSolo } from "./store";
import { Type } from "./summary";
import { TYPE_COLORS } from "./typeColors";

/** "1/2": how many of the two players have beaten a trainer, with a box for each. Nothing until one has. */
export function BeatCount({ you, partner }: { you: boolean; partner: boolean }) {
  const { state } = usePreview();
  // On your own it is one box: beaten, or nothing.
  if (isSolo(state)) {
    return you ? (
      <span title="Beaten" className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border-2 border-[#2f9e5b] bg-[#e3f6ea] px-1.5 leading-5 text-[#17603a]">
        <span aria-hidden className="grid size-4 place-items-center rounded-[3px] border-2 border-ink bg-soul text-white"><NavIcon name="tick" className="size-3" /></span>Beaten
      </span>
    ) : null;
  }
  if (!you && !partner) return null;
  const done = Number(you) + Number(partner);
  return (
    <span title={`You: ${you ? "beaten" : "not yet"}. ${PARTNER}: ${partner ? "beaten" : "not yet"}.`}
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border-2 px-1.5 leading-5 ${
        done === 2 ? "border-[#2f9e5b] bg-[#e3f6ea] text-[#17603a]" : "border-[#e0a800] bg-[#fff4cc] text-[#6b4d00]"}`}>
      {[you, partner].map((beaten, index) => (
        <span key={index} aria-hidden className={`grid size-4 place-items-center rounded-[3px] border-2 border-ink ${beaten ? "bg-soul text-white" : "bg-white"}`}>
          {beaten && <NavIcon name="tick" className="size-3" />}
        </span>
      ))}
      {done}/2
    </span>
  );
}

/** A soft wash of the Pokémon's type colours behind its picture. */
function wash(types: string[]): CSSProperties {
  const first = TYPE_COLORS[types[0]] ?? "#8da2c8";
  const second = TYPE_COLORS[types[1] ?? types[0]] ?? first;
  return { background: `linear-gradient(160deg, color-mix(in srgb, ${first} 55%, white), color-mix(in srgb, ${second} 40%, white))` };
}

function Winner({ mon, small }: { mon: WonWith; small: boolean }) {
  const { motion } = usePreview();
  const fainted = mon.hp === 0;
  return (
    <li className={`relative flex min-w-0 flex-col overflow-hidden rounded-xl border-2 border-[#ffe27a] bg-white text-ink shadow-[0_3px_0_#0b122688] ${fainted ? "saturate-0" : ""}`}>
      <div className="relative grid place-items-center px-1 pb-1 pt-4" style={wash(mon.types)}>
        <span className="absolute left-1.5 top-1.5 z-10 rounded-md border-2 border-ink bg-white px-1 leading-4">Lv {mon.level}</span>
        <span aria-hidden className={`absolute bottom-1 rounded-full bg-white/45 ${small ? "size-12" : "size-16"}`} />
        <PetSprite mon={mon as unknown as Pokemon} animate={motion} bare className={small ? "size-16" : "size-20"} />
      </div>
      <div className="space-y-0.5 border-t-2 border-ink/70 px-1.5 py-1 text-center">
        <p className="truncate leading-5" title={mon.species === mon.nickname ? undefined : mon.species}>{mon.nickname}</p>
        <p className="flex h-4 justify-center gap-1">{mon.types.map((type) => <Type key={type} type={type} className="h-4 w-12" />)}</p>
      </div>
    </li>
  );
}

function Lineup({ label, team, small }: { label: string; team: WonWith[]; small: boolean }) {
  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-1.5 text-[#ffe27a]">
        <span aria-hidden className="h-0.5 w-5 rounded bg-[#ffd23f]" />{label}<span aria-hidden className="h-0.5 flex-1 rounded bg-gradient-to-r from-[#ffd23f]/70 to-transparent" />
      </p>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">{team.map((mon) => <Winner key={mon.key} mon={mon} small={small} />)}</ul>
    </div>
  );
}

/** The teams that won, in gold-trimmed cards like the trainer's own: yours, and your partner's if they beat the trainer too. */
export function Victory({ mine, theirs }: { mine?: WonWith[]; theirs?: WonWith[] }) {
  if (!mine?.length && !theirs?.length) return null;
  const both = !!mine?.length && !!theirs?.length;
  return (
    <section aria-label="The team that won"
      className="relative space-y-2 overflow-hidden rounded-2xl border-[3px] border-[#e0a800] bg-[linear-gradient(135deg,#1a2147,#2b3a78_60%,#1c2947)] p-3 text-white shadow-[inset_0_0_0_2px_#ffe27a55,0_3px_0_#1c2947]">
      <span aria-hidden className="pointer-events-none absolute -right-8 -top-8 size-40 rounded-full bg-[#ffd23f]/15" />
      <h4 className="relative flex items-center gap-2 text-lg">
        <span className="grid size-6 place-items-center rounded-full border-2 border-ink bg-[#ffd23f] text-[#1b2540]"><NavIcon name="tick" className="size-4" /></span>
        Beaten with
      </h4>
      {!!mine?.length && <Lineup label={both ? "You" : "Your team"} team={mine} small={both} />}
      {!!theirs?.length && <Lineup label={both ? PARTNER : `${PARTNER}'s team`} team={theirs} small={both} />}
    </section>
  );
}
