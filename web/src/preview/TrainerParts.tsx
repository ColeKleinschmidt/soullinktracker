// The pieces of the Trainers screen: a trainer's Pokémon laid out as a team sheet.
import { memo } from "react";
import { usePreview } from "./parts";
import { Sprite } from "../components/PokemonVisuals";
import { itemUrl } from "../lib/sprites";
import { type LoadedMap, type TrainerMon } from "./mapPack";
import { natureInfo } from "./natures";
import { CategoryIcon, Squeeze, Type } from "./summary";
import { TYPE_COLORS, typeFill } from "./typeColors";
import { wildPicture } from "./wildMon";

type Pack = LoadedMap["pack"];

/** A soft wash of the Pokémon's type colours, for the top of its card. */
function wash(types: string[]) {
  const first = TYPE_COLORS[types[0]] ?? "#8da2c8";
  const second = TYPE_COLORS[types[1] ?? types[0]] ?? first;
  return `linear-gradient(160deg, color-mix(in srgb, ${first} 55%, white), color-mix(in srgb, ${second} 40%, white))`;
}

/** One of a trainer's Pokémon: picture, name, types and level, what it holds, and what it knows. */
function MonCard({ mon, pack, shown, large, animate, accent, ace, hint }: {
  mon: TrainerMon; pack: Pack; shown: boolean; large: boolean; animate: boolean; accent?: string; ace: boolean; hint?: string;
}) {
  const names = pack.trainers!.names;
  const { openSpecies } = usePreview();
  const [species, level, moves, item, ability, nature] = mon;
  const frame = "relative flex min-w-0 flex-col overflow-hidden rounded-xl border-2";
  const strip = accent ? <span aria-hidden className="absolute inset-x-0 top-0 z-10 h-1.5" style={{ background: accent }} /> : null;
  if (!shown) {
    return (
      // The whole card is one question mark: no word under it, no picture, nothing to read.
      <div className={`${frame} border-line bg-raised`} title={hint}>
        {strip}
        <div className="grid h-full min-h-60 place-items-center text-7xl text-muted">?</div>
      </div>
    );
  }
  const [name, , types = []] = pack.species[String(species)] ?? [`#${species}`, -1];
  const itemName = item ? names?.items[String(item)] : undefined;
  const abilityName = ability ? names?.abilities[String(ability)] : undefined;
  const natureOf = natureInfo(nature);
  const known = moves.filter(Boolean).slice(0, 4);
  return (
    <div role="button" tabIndex={0} title={`${name}: open its page`} onClick={() => openSpecies({ species, set: { level, moves, item, ability, nature } })}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openSpecies({ species, set: { level, moves, item, ability, nature } }); } }}
      className={`${frame} cursor-pointer bg-white hover:brightness-95 ${ace ? "border-[#e0a800] shadow-[0_0_0_2px_#ffd23f,0_3px_0_#1c294733]" : "border-ink shadow-[0_3px_0_#1c294733]"}`}>
      {strip}
      <div className="relative grid place-items-center px-2 pb-1 pt-4" style={{ background: wash(types) }}>
        <span className="absolute left-2 top-2.5 z-10 rounded-md border-2 border-ink bg-white px-1.5 leading-5">Lv {level}</span>
        {ace && (
          <span title="Ace: this trainer's highest-level Pokémon"
            className="absolute right-2 top-2.5 z-10 text-lg leading-5 tracking-wider text-[#ffcc33]"
            style={{ textShadow: "2px 0 #1c2947, -2px 0 #1c2947, 0 2px #1c2947, 0 -2px #1c2947, 2px 2px #1c2947, -2px -2px #1c2947, 2px -2px #1c2947, -2px 2px #1c2947" }}>ACE</span>
        )}
        <span aria-hidden className={`absolute bottom-2 rounded-full bg-white/45 ${large ? "size-20" : "size-16"}`} />
        <Sprite mon={wildPicture(species)} animate={animate} className={`drop-shadow-[0_3px_0_rgba(16,24,44,0.25)] ${large ? "size-24" : "size-20"}`} />
      </div>
      <div className="space-y-1 border-y-2 border-ink bg-white px-2 py-1 text-center">
        <p className={`truncate ${large ? "text-xl" : "text-lg"} leading-tight`}>{name}</p>
        <p className="flex h-4 justify-center gap-1">{types.map((type) => <Type key={type} type={type} className="h-4 w-12" />)}</p>
      </div>
      <dl className="space-y-0.5 border-b-2 border-line px-2 py-1">
        <div className="flex h-5 items-center gap-1.5">
          <dt className="sr-only">Holds</dt>
          <dd className="flex min-w-0 flex-1 items-center gap-1">
            {itemName
              ? <><img src={itemUrl(itemName)} alt="" loading="lazy" className="sprite size-5 shrink-0" /><span className="truncate">{itemName}</span></>
              : <span aria-label="No item" className="block w-full rounded-md border-2 border-dashed border-line text-center leading-4 text-muted">—</span>}
          </dd>
        </div>
        {/* Always there, a dash when it is not known, so every card is the same height. */}
        <div className="flex items-center gap-1.5">
          <dt className="shrink-0 text-muted">Ability</dt>
          <dd className="truncate">{abilityName ?? "—"}</dd>
        </div>
        <div className="flex items-center gap-1.5" title={natureOf?.text}>
          <dt className="shrink-0 text-muted">Nature</dt>
          <dd className="truncate">{natureOf?.name ?? "—"}</dd>
        </div>
      </dl>
      <ul aria-label="Moves" className="mt-auto space-y-1 p-1.5">
        {[0, 1, 2, 3].map((index) => {
          const move = known[index] ? names?.moves[String(known[index])] : undefined;
          if (!move) return <li key={index} aria-hidden className="rounded-md border-2 border-dashed border-line text-center leading-7 text-muted">—</li>;
          return (
            <li key={index} title={`${move[0]}: ${move[1]}, ${move[2]}${move[3] ? `, power ${move[3]}` : ""}`}
              className="move-card on-color flex min-w-0 items-center gap-1 rounded-md border-2 border-ink/70 px-1 leading-7 shadow-[inset_0_2px_0_#ffffff55]"
              style={{ background: typeFill(move[1]) }}>
              {/* Squeezing a long name looks odd on narrow cards, so there it is cut short instead. */}
              {large ? <Squeeze>{move[0]}</Squeeze> : <span className="min-w-0 flex-1 truncate text-center text-sm">{move[0]}</span>}
              <CategoryIcon category={move[2]} className={large ? "h-5 w-8 shrink-0" : "h-4 w-6 shrink-0"} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export const SIDES = ["#4f8cf0", "#ef6a5a"] as const;

/** The two trainers of a double battle, each with the colour its Pokémon are marked with. Small and inline, so a double battle's card is no taller than any other. */
export function DoubleLegend({ names }: { names: [string, string] }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {names.map((name, side) => (
        <span key={side} className="flex min-w-0 items-center gap-1">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full border border-black/40" style={{ background: SIDES[side] }} />
          <span className="truncate">{name}</span>
        </span>
      ))}
    </span>
  );
}

/** A trainer's whole team: always six places on one line, blank where they have fewer.
    In a double battle, `sides` is true-ish and the first trainer's Pokémon are marked blue and the other's red (the names are shown by `DoubleLegend`, never above the team). */
export const Team = memo(function Team({ mons, pack, shown, large = false, animate = false, sides, split = 0, aces = false, hint }: {
  mons: TrainerMon[]; pack: Pack; shown: boolean; large?: boolean; animate?: boolean;
  /** What hovering over a hidden card says. */
  hint?: string;
  sides?: [string, string]; split?: number;
  /** Mark the highest-level Pokémon (all of them if tied). Only key trainers have aces. */
  aces?: boolean;
}) {
  const top = Math.max(...mons.map((mon) => mon[1]));
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[52rem] space-y-1.5">
        <div className="grid grid-cols-6 gap-2">
          {Array.from({ length: 6 }, (_, index) => mons[index]
            ? <MonCard key={index} mon={mons[index]} pack={pack} shown={shown} large={large} animate={animate}
                accent={sides ? SIDES[index < split ? 0 : 1] : undefined}
                ace={aces && mons[index][1] === top} hint={hint} />
            : <div key={index} aria-hidden className="min-h-40 rounded-xl border-[3px] border-dashed border-line" />)}
        </div>
      </div>
    </div>
  );
});
