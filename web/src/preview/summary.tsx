// The parts of a Pokémon's summary, laid out like the games' summary screen.
// Used when pointing at a Pokémon and when comparing a linked pair.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ItemIcon } from "../components/PokemonVisuals";
import { STATS } from "../lib/pokemon";
import { squash } from "./mapItems";
import { useMapPack, type Dex } from "./mapPack";
import { usePreview } from "./parts";
import { typeFill } from "./typeColors";
import type { Pokemon } from "../types";

const MAX_IV = 31;
const MAX_FRIENDSHIP = 255;

// Pictures of the type labels from the games, numbered as the games number them.
const TYPE_ART = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/types/generation-iv/platinum/";
const TYPE_NUMBERS: Record<string, number> = {
  Normal: 1, Fighting: 2, Flying: 3, Poison: 4, Ground: 5, Rock: 6, Bug: 7, Ghost: 8, Steel: 9,
  Fire: 10, Water: 11, Grass: 12, Electric: 13, Psychic: 14, Ice: 15, Dragon: 16, Dark: 17,
};

export function Type({ type, className = "h-6 w-[72px]" }: { type: string; className?: string }) {
  const number = TYPE_NUMBERS[type];
  return number
    ? <img src={`${TYPE_ART}${number}.png`} alt={type} title={type} className={`sprite inline-block shrink-0 ${className}`} />
    // The "???" type (Curse) has no picture. Its text is 10px, the one small size the pixel font draws crisply.
    : <span className={`on-color inline-flex shrink-0 items-center justify-center rounded bg-muted text-[10px] leading-none ${className}`}>{type}</span>;
}

const moveIds = new WeakMap<Dex["moves"], Map<string, number>>();

/** Opens a move the way a Pokémon knows it (by name) as a window over the current screen. Nothing until the game's data is loaded,
    and nothing for a name the game's data doesn't have. */
export function useMoveOpener(): ((name: string) => void) | undefined {
  const { state, openMove } = usePreview();
  const { map } = useMapPack(state.game);
  const moves = map?.pack.dex?.moves;
  const ids = useMemo(() => {
    if (!moves) return undefined;
    let found = moveIds.get(moves);
    if (!found) { found = new Map(Object.entries(moves).map(([number, move]) => [squash(move[0]), Number(number)])); moveIds.set(moves, found); }
    return found;
  }, [moves]);
  return ids && moves ? (name) => {
    const id = ids.get(squash(name));
    if (id !== undefined) openMove(id);
  } : undefined;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] overflow-hidden rounded-md border-2 border-line bg-white">
      <dt className="on-color flex items-center bg-[#5b6f93] px-2 py-1">{label}</dt>
      <dd className="flex min-w-0 flex-col justify-center px-2 py-1">{children}</dd>
    </div>
  );
}

const statName = (key: string | null | undefined) => STATS.find(([stat]) => stat === key)?.[1];

/** Ability, nature, held item and friendship. */
export function Traits({ mon }: { mon: Pokemon }) {
  const { settings } = usePreview();
  const raised = statName(mon.nature_raises);
  const lowered = statName(mon.nature_lowers);
  return (
    <dl className="space-y-1">
      <Field label="Ability"><span>{mon.ability}</span></Field>
      <Field label="Nature">
        <span>{mon.nature}</span>
        {raised && lowered ? (
          <span className="flex flex-wrap gap-x-2">
            <span className="stat-up">▲{raised}</span>
            <span className="stat-down">▼{lowered}</span>
          </span>
        ) : <span className="text-muted">No stat changes</span>}
      </Field>
      <Field label="Item">
        {mon.held_item ? (
          <span className="flex min-w-0 items-center gap-1">
            <ItemIcon name={mon.held_item} className="size-6" held />
            <span className="min-w-0">{mon.held_item}</span>
          </span>
        ) : <span className="text-muted">None</span>}
      </Field>
      {mon.friendship != null && settings.showFriendship && (
        <Field label="Friendship">
          <span className="flex items-center gap-2" aria-label={`Friendship ${mon.friendship} of ${MAX_FRIENDSHIP}`}>
            <span className="h-2.5 flex-1 overflow-hidden rounded-sm border border-ink/40 bg-raised">
              <span className="block h-full bg-[#ee6c9d]" style={{ width: `${(100 * mon.friendship) / MAX_FRIENDSHIP}%` }} />
            </span>
            <span className="tabular-nums">{mon.friendship}</span>
          </span>
        </Field>
      )}
    </dl>
  );
}

/** IVs and EVs, with the nature's raised stat in red and lowered one in blue. */
export function StatTable({ mon }: { mon: Pokemon }) {
  const { settings: { showIvs, showEvs } } = usePreview();
  const { ivs, evs } = mon;
  if (!ivs || !evs || (!showIvs && !showEvs)) return null;
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 overflow-hidden rounded-md border-2 border-line bg-white">
      <caption className="sr-only">Individual and effort values for {mon.nickname}</caption>
      <thead>
        <tr className="on-color bg-[#5b6f93]">
          <th scope="col" className="w-[6.75rem] px-2 py-0.5 text-left">Stat</th>
          {showIvs && <th scope="col" className="px-1 py-0.5 text-left">IV</th>}
          {showEvs && <th scope="col" className="w-14 px-2 py-0.5 text-right">EV</th>}
        </tr>
      </thead>
      <tbody>
        {STATS.map(([key, label]) => {
          const tone = key === mon.nature_raises ? "stat-up" : key === mon.nature_lowers ? "stat-down" : "";
          return (
            <tr key={key} className="even:bg-raised">
              <th scope="row" className={`whitespace-nowrap px-2 py-0.5 text-left ${tone}`}>
                {label}{tone && <span aria-label={tone === "stat-up" ? "raised by nature" : "lowered by nature"}>{tone === "stat-up" ? "▲" : "▼"}</span>}
              </th>
              {showIvs && (
              <td className="px-1 py-0.5">
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="h-2 min-w-0 flex-1 overflow-hidden rounded-sm bg-line">
                    <span className={`block h-full ${ivs[key] === MAX_IV ? "bg-[#f0a81c]" : "bg-[#3f93d2]"}`}
                      style={{ width: `${(100 * ivs[key]) / MAX_IV}%` }} />
                  </span>
                  <span className="w-6 text-right tabular-nums">{ivs[key]}</span>
                </span>
              </td>
              )}
              {showEvs && <td className={`px-2 py-0.5 text-right tabular-nums ${evs[key] ? "" : "text-muted"}`}>{evs[key]}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const SHORT_STATS = ["HP", "Atk", "Def", "SpA", "SpD", "Spe"];

/** IVs and EVs laid on their side, where height is scarce. */
export function StatStrip({ mon }: { mon: Pokemon }) {
  const { settings: { showIvs, showEvs } } = usePreview();
  if (!mon.ivs || !mon.evs || (!showIvs && !showEvs)) return null;
  const tone = (key: string) =>
    key === mon.nature_raises ? "stat-up" : key === mon.nature_lowers ? "stat-down" : "";
  return (
    <table className="w-full table-fixed overflow-hidden rounded-md border-2 border-line bg-white text-center">
      <thead>
        <tr className="bg-raised">
          <th><span className="sr-only">Value</span></th>
          {STATS.map(([key], i) => <th key={key} className={tone(key)}>{SHORT_STATS[i]}</th>)}
        </tr>
      </thead>
      <tbody>
        {([["IV", mon.ivs, showIvs], ["EV", mon.evs, showEvs]] as const).filter((row) => row[2]).map(([label, values]) => (
          <tr key={label}>
            <th className="text-muted">{label}</th>
            {STATS.map(([key]) => <td key={key} className="tabular-nums">{values[key]}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const CATEGORY_COLORS: Record<string, string> = {
  k: "#10182c", r: "#c83018", y: "#f89030", w: "#ffffff", o: "#ffe060", n: "#4a5878", a: "#8c8c94",
};
// The three marks the games give a move: a burst, rings and a swirl.
const CATEGORY_ART: Record<string, string[]> = {
  physical: ["rrrrrrrrrrrrrr", "rryrrrryrrrryr", "rrryyryyyryyrr", "rrrryyoooyyrrr", "ryyyyooooyyyyr",
    "rrrryyoooyyrrr", "rrryyryyyryyrr", "rryrrrryrrrryr"],
  special: ["nnnnnnnnnnnnnn", "nnnwwwwwwwwnnn", "nwwnnnnnnnnwwn", "nwnnnwwwwnnnwn", "nwnnnwwwwnnnwn",
    "nwwnnnnnnnnwwn", "nnnwwwwwwwwnnn", "nnnnnnnnnnnnnn"],
  status: ["aaaaaaaaaaaaaa", "aaaawwwwwwaaaa", "aawwaaaaaawwaa", "aawaawwwwaaawa", "aawaawaaawaawa",
    "aawwaawwwwaawa", "aaawwaaaaaawaa", "aaaaawwwwwwaaa"],
};

export function CategoryIcon({ category, className = "h-5 w-8 shrink-0" }: { category: string; className?: string }) {
  const art = CATEGORY_ART[category];
  if (!art) return null;
  return (
    <svg viewBox="-1 -1 16 10" shapeRendering="crispEdges" role="img" aria-label={category}
      className={className}>
      <rect x="-1" y="-1" width="16" height="10" fill={CATEGORY_COLORS.k} />
      {art.flatMap((row, y) => [...row].map((mark, x) =>
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={CATEGORY_COLORS[mark]} />))}
    </svg>
  );
}

/** One line of text. If it's too wide it's narrowed to fit, keeping its height,
    as the games do with long names. */
export function Squeeze({ children, start = false }: { children: string; /** Keep the text at the left instead of centering it. */ start?: boolean }) {
  const outer = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const fit = () => {
      const room = outer.current!.clientWidth;
      const needed = inner.current!.offsetWidth;
      if (room && needed) setScale(Math.min(1, room / needed));
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(outer.current!);
    document.fonts.ready.then(() => inner.current && fit());
    return () => watcher.disconnect();
  }, [children]);
  return (
    <span ref={outer} className={`flex min-w-0 flex-1 overflow-hidden whitespace-nowrap ${start ? "justify-start" : "justify-center"}`}>
      <span className={`flex w-0 ${start ? "justify-start" : "justify-center"}`}>
        <span ref={inner} className="shrink-0" style={{ transform: `scale(${scale}, 1)`, transformOrigin: start ? "left center" : undefined }}>{children}</span>
      </span>
    </span>
  );
}

/** A move's card when the pointer is on its button: it brightens, lifts and gets a dark rim, so it reads as the thing that will open. */
const LIFT = "transition has-[button:hover]:-translate-y-px has-[button:hover]:border-ink has-[button:hover]:brightness-110 has-[button:hover]:shadow-[inset_0_2px_0_#ffffff55,0_2px_0_#10182c]";

/** A move's name, narrowed to fit. Once the game's data is loaded it is a button that opens the move on the Moves tab; whatever it
    sits in (a card that opens the Pokémon, a pop-up) is left alone by the click. */
function MoveName({ name, open }: { name: string; open?: (name: string) => void }) {
  if (!open) return <span className="flex min-w-0 flex-1 px-1"><Squeeze>{name}</Squeeze></span>;
  return (
    <button type="button" title={`${name}: open it on the Moves tab`}
      onClick={(event) => { event.stopPropagation(); open(name); }}
      onKeyDown={(event) => event.stopPropagation()}
      className="flex min-w-0 flex-1 px-1 underline-offset-4 hover:underline hover:decoration-2">
      <Squeeze>{name}</Squeeze>
    </button>
  );
}

/** Each move in its type's color, name only. Each opens on the Moves tab. */
export function Moves({ mon }: { mon: Pokemon }) {
  const open = useMoveOpener();
  return (
    <ul aria-label="Moves" className="grid grid-cols-2 gap-1.5">
      {Array.from({ length: 4 }, (_, i) => {
        const name = mon.moves[i];
        if (!name) return <li key={i} aria-hidden className="rounded-md border-2 border-dashed border-line text-center leading-8 text-muted">—</li>;
        return (
          <li key={name} className={`move-card on-color flex min-w-0 overflow-hidden rounded-md border-2 border-ink/70 leading-8 shadow-[inset_0_2px_0_#ffffff55] ${LIFT}`}
            style={{ background: typeFill(mon.move_details?.[i]?.type) }}>
            <MoveName name={name} open={open} />
          </li>
        );
      })}
    </ul>
  );
}

/** The moves with all their numbers, for looking closely at a pair. */
export function MoveTable({ mon }: { mon: Pokemon }) {
  const open = useMoveOpener();
  const number = (value: number | null | undefined) => value ?? "—";
  return (
    <table className="w-full table-fixed border-separate border-spacing-y-1">
      <caption className="sr-only">{mon.nickname}'s moves</caption>
      <thead>
        <tr className="text-muted">
          <th className="text-left">Move</th>
          <th className="w-12">Pow</th>
          <th className="w-12">Acc</th>
          <th className="w-9">PP</th>
          <th className="w-10"><span className="sr-only">Category</span></th>
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: 4 }, (_, i) => {
          const name = mon.moves[i];
          if (!name) {
            return (
              <tr key={`empty-${i}`} aria-hidden className="text-center text-muted">
                <th>
                  <span className="block rounded-md border-2 border-dashed border-line leading-7">—</span>
                </th>
                <td colSpan={4} />
              </tr>
            );
          }
          const move = mon.move_details?.[i];
          return (
            <tr key={name} className="bg-white text-center">
              <th scope="row" className="rounded-l-md">
                <span className={`move-card on-color flex overflow-hidden rounded-md border-2 border-ink/70 leading-7 shadow-[inset_0_2px_0_#ffffff55] ${LIFT}`}
                  style={{ background: typeFill(move?.type) }}>
                  <MoveName name={name} open={open} />
                </span>
              </th>
              <td className="tabular-nums">{number(move?.power)}</td>
              <td className="tabular-nums">{number(move?.accuracy)}</td>
              <td className="tabular-nums">{number(move?.pp)}</td>
              <td className="rounded-r-md">{move?.category && <CategoryIcon category={move.category} />}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
