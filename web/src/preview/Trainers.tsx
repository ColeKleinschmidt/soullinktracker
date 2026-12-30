// Every trainer in the game with the Pokémon they carry, ticked off as you beat them.
// Who has been beaten comes from the game's own flags, read by the tracker.
//
// There are hundreds of trainers, so the screen is built to stay light: a trainer's team is only
// drawn once its card is near the screen and open, cards that aren't changing are not redrawn,
// and cards far off screen are skipped by the browser.
import { Loading } from "./Loading";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { spriteUrl } from "../lib/sprites";
import { AreaPlate } from "./AreaPlate";
import type { WonWith } from "./data";
import { Icon } from "./icons";
import { type LoadedMap, type TrainerMon, type TrainerPack, pictureUrl, speciesName, speciesTypes, useMapPack } from "./mapPack";
import { NavIcon } from "./NavIcon";
import { Chip, Choices, Heading, usePreview } from "./parts";
import { DoubleLegend, Team } from "./TrainerParts";
import { TrainerIntro } from "./TrainerIntro";
import { useRivalPack, useStarter } from "./levelCap";
import { KEY_HINT, beatenWith, markerFor, pairOf, takeWantedTrainer, variantsOf, versionFor, wonWith } from "./trainerLinks";
import { BeatCount, Victory } from "./Victory";
import { TYPE_COLORS } from "./typeColors";
import { wildPicture } from "./wildMon";
import { scrollToTop } from "./emu";
import { fuzzyIncludes } from "./fuzzy";

type Row = TrainerPack["list"][number];
type Pack = LoadedMap["pack"];
const FILTERS = [["all", "All"], ["open", "Remaining"], ["done", "Beaten"]] as const;
type Filter = (typeof FILTERS)[number][0];

const highest = (row: Row) => Math.max(...row[4].map((mon) => mon[1]));

/** The Elite Four and the champion get gold trim and a crown. */
const isTop = (pack: Pack, row: Row) => ["Elite Four", "Champion"].includes(pack.trainers!.classes[row[1]]);
const GOLD_EDGE = "linear-gradient(#ffe27a, #e0a800)";

/** True once the element has come near the screen, and stays true. */
function useNear(margin = 700) {
  const ref = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || near) return;
    const watcher = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: `${margin}px` });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [near, margin]);
  return [ref, near] as const;
}

/** The trainer's picture, or the head of it. */
function Portrait({ pack, row, icon = false, className, cls }: { pack: Pack; row: Row; icon?: boolean; className: string; cls?: number }) {
  const classId = pack.trainers!.classIds?.[cls ?? row[1]];
  if (classId === undefined) return <span className={`grid place-items-center text-muted ${className}`}>?</span>;
  return <img src={pictureUrl(pack, `trainers/${classId}${icon ? "-icon" : ""}.png`)} alt="" loading="lazy" decoding="async" className={`sprite ${className}`} />;
}

/** The trainer's picture where there is room for it: one of the story's people plays their intro once (TrainerIntro.tsx), everyone else stands still. */
function Figure({ pack, row, size, className, still }: { pack: Pack; row: Row; /** How tall the intro is, a length. */ size: string; className: string; /** What the still picture adds to the class. */ still: string }) {
  const classId = pack.trainers!.classIds?.[row[1]];
  const anim = classId === undefined ? undefined : pack.trainers!.anims?.[String(classId)];
  if (classId === undefined || !anim) return <Portrait pack={pack} row={row} className={`${className} ${still}`} />;
  return <TrainerIntro pack={pack} classId={classId} anim={anim} size={size} className={className} still={<Portrait pack={pack} row={row} className={`${className} ${still}`} />} />;
}

/** A background in the colours of the types the trainer's team is mostly made of. */
function vibe(pack: Pack, row: Row) {
  const counts = new Map<string, number>();
  for (const mon of row[4]) for (const type of speciesTypes(pack, mon[0])) counts.set(type, (counts.get(type) ?? 0) + 1);
  const [first, second] = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([type]) => TYPE_COLORS[type]).filter(Boolean);
  if (!first) return "linear-gradient(115deg, #1c2947 0%, #2f4170 45%, #5679aa 100%)";
  // A team of one type has no second colour: use the first for both, or the whole background is invalid and shows white.
  return `linear-gradient(115deg, color-mix(in srgb, ${first} 35%, #101a30) 0%, color-mix(in srgb, ${first} 60%, #1c2947) 55%, color-mix(in srgb, ${second ?? first} 70%, #2f4170) 100%)`;
}

/** A place, with scenery to match what kind of place it is; selecting it shows it on the map. */
function PlaceButton({ pack, place, onOpen }: { pack: Pack; place: string; onOpen: (marker: string) => void }) {
  const marker = markerFor(pack, place);
  return <AreaPlate name={place} onOpen={marker ? () => onOpen(marker) : undefined} small />;
}

/** The two trainers of a double battle, and the sides their Pokémon are marked with. */
function sidesOf(pack: Pack, row: Row) {
  const pair = pairOf(pack, row[0]);
  const names = row[2].split(" & ");
  return pair && names.length === 2 ? { pair, sides: names as [string, string] } : undefined;
}

/** The next key trainer, big: who they are, how strong, and what they carry. */
function NextKeyTrainer({ pack, row, milestone, number, total, beaten, partnerBeaten, mineWon, theirsWon, teams, reveal, isNext, nextId, onPick, onOpenMap }: {
  pack: Pack; row: Row; /** The key trainer's number in the list of milestones (the row may be one version of a fight). */ milestone: number;
  number: number; total: number; beaten: Set<number>; partnerBeaten: Set<number>; mineWon?: WonWith[]; theirsWon?: WonWith[]; teams: boolean;
  /** False when the rule to show key trainers is off: every key trainer not yet beaten is question marks. */
  reveal: boolean;
  isNext: boolean; nextId?: number; onPick: (id: number) => void; onOpenMap: (marker: string) => void;
}) {
  const trainers = pack.trainers!;
  const place = trainers.places[row[3]];
  const secret = !reveal && !beaten.has(row[0]);
  const double = secret ? undefined : sidesOf(pack, row);
  const top = !secret && isTop(pack, row);
  const champ = !secret && trainers.classes[row[1]] === "Champion";
  const byNumber = useMemo(() => new Map(trainers.list.map((one) => [one[0], one])), [trainers]);
  // Six question-mark cards: a hidden team shows no sign of how big it is.
  const hiddenTeam = useMemo<TrainerMon[]>(() => Array.from({ length: 6 }, () => [0, 0, [], 0, 0]), []);
  return (
    <section aria-label="Next key trainer" className="overflow-hidden rounded-2xl border-2 border-ink bg-white shadow-[0_4px_0_#1c2947]">
      <div className="relative grid gap-x-6 gap-y-3 overflow-hidden px-5 py-4 text-white sm:grid-cols-[auto_minmax(0,1fr)_auto]"
        style={{ background: champ && !secret ? "radial-gradient(circle at 50% 0%, #4b3a8f, transparent 70%), linear-gradient(135deg, #1a1538, #2b1f5c 55%, #161230)" : secret ? "linear-gradient(115deg, #1c2947 0%, #2f4170 45%, #5679aa 100%)" : vibe(pack, row) }}>
        {/* The champion: a night-sky banner with a thick gold rim and twinkling stars. */}
        {champ && <span aria-hidden className="pointer-events-none absolute inset-0" style={{ boxShadow: "inset 0 0 0 4px #ffd23f, inset 0 0 0 7px #1a1538, inset 0 0 0 9px #ffe27a99, inset 0 0 40px #ffd23f66" }} />}
        {champ && [["12%", "18%", "0s"], ["38%", "70%", "0.7s"], ["58%", "16%", "1.4s"], ["76%", "74%", "0.35s"], ["90%", "24%", "1.1s"]].map(([left, topPos, delay]) => (
          <span key={left} aria-hidden className="twinkle pointer-events-none absolute text-xl leading-none text-[#ffe27a]" style={{ left, top: topPos, animationDelay: delay }}>✦</span>
        ))}
        {/* A gold sheen and rim, inside the banner so the card keeps its size. */}
        {top && <span aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(115deg, transparent 25%, rgba(255,226,122,0.38) 42%, rgba(255,255,255,0.28) 50%, rgba(255,226,122,0.38) 58%, transparent 75%)", boxShadow: "inset 0 0 0 3px #ffd23f99, inset 0 0 28px #ffd23f55" }} />}
        {top && <span aria-hidden className="sheen-sweep pointer-events-none absolute inset-y-0 left-0 w-1/5 will-change-transform"
          style={{ background: "linear-gradient(90deg, transparent, rgba(255,240,179,0.45), rgba(255,255,255,0.6), rgba(255,240,179,0.45), transparent)" }} />}
        <span aria-hidden className="pointer-events-none absolute -left-10 top-1/2 size-64 -translate-y-1/2 rounded-full bg-white/10" />
        {/* A fixed width, so a wide picture can't push the writing along. */}
        <div className="relative flex h-44 w-44 items-end justify-center self-end overflow-x-clip max-sm:mx-auto">
          <span aria-hidden className="absolute bottom-0 h-8 w-32 rounded-[50%] bg-black/30 blur-[2px]" />
          {secret
            ? <span title={KEY_HINT} className="relative grid h-44 w-32 place-items-center text-9xl text-white/70 drop-shadow-[0_4px_0_rgba(0,0,0,0.3)]">?</span>
            : double
              ? <Portrait pack={pack} row={row} className="relative h-36 max-w-[50%] object-contain drop-shadow-[0_4px_0_rgba(0,0,0,0.3)]" />
              : <Figure key={row[0]} pack={pack} row={row} size="11rem" className="relative drop-shadow-[0_4px_0_rgba(0,0,0,0.3)]" still="h-44 max-w-full object-contain" />}
          {double && <Portrait pack={pack} row={row} cls={double.pair.cls} className="relative h-36 max-w-[50%] object-contain drop-shadow-[0_4px_0_rgba(0,0,0,0.3)]" />}
        </div>
        <div className="relative min-w-0 space-y-2 self-start pt-2">
          <p className="flex h-7 items-center gap-2 overflow-hidden whitespace-nowrap">
            <span className="rounded-md bg-[#ffcc33] px-2 text-[#1b2540]">{isNext ? "Next key trainer" : beaten.has(row[0]) ? "Key trainer · beaten" : "Key trainer · coming up"}</span>
            <span className="rounded-md border-2 border-white/50 bg-black/25 px-2 text-[#cfe3ff]">{number}/{total}</span>
            <BeatCount you={beaten.has(row[0])} partner={partnerBeaten.has(row[0])} />
          </p>
          <h2 className={`h-9 truncate text-4xl leading-none max-sm:text-3xl ${champ ? "bg-gradient-to-b from-[#fff6c8] via-[#ffd23f] to-[#e0a800] bg-clip-text text-transparent [text-shadow:none] drop-shadow-[0_2px_0_#00000066]" : ""}`}>{secret ? <span title={KEY_HINT}>?</span> : row[2]}</h2>
          <p className="flex h-10 items-center gap-2">
            {secret
              ? <span title={KEY_HINT} className="flex h-10 shrink-0 items-center rounded-[0.45rem] border-[3px] border-white/50 bg-white/10 px-4">?</span>
              : top
              ? <span className="flex h-10 shrink-0 items-center whitespace-nowrap rounded-[0.45rem] border-[3px] border-[#fff0b3] px-2 text-[#1b2540] [text-shadow:none]" style={{ background: GOLD_EDGE }}>{trainers.classes[row[1]]}</span>
              : <span className="flex h-10 shrink-0 items-center whitespace-nowrap rounded-[0.45rem] border-[3px] border-white/50 bg-white/10 px-2">{trainers.classes[row[1]]}</span>}
            {double && (
              <span className="flex h-10 min-w-0 shrink items-center gap-2 whitespace-nowrap rounded-[0.45rem] border-[3px] border-white/50 bg-white/10 px-2">
                <span className="shrink-0">Double battle</span><DoubleLegend names={double.sides} />
              </span>
            )}
            <span className="flex min-w-0">{secret ? <span title={KEY_HINT} className="flex"><AreaPlate name="?" label="? ? ?" small /></span> : <PlaceButton pack={pack} place={place} onOpen={onOpenMap} />}</span>
          </p>
          {/* How far through the key trainers you are: a box for each, all on one line. */}
          <ol aria-label="Key trainers" className="grid gap-1 pt-1" style={{ gridTemplateColumns: `repeat(${trainers.milestones.length}, minmax(0, 1fr))` }}>
            {trainers.milestones.map((id) => {
              const one = byNumber.get(id);
              const done = beaten.has(id);
              const current = id === milestone;
              return (
                <li key={id} className="min-w-0">
                  <button type="button" id={`key-trainer-${id}`} onClick={() => onPick(id)} aria-current={current}
                    title={one && (reveal || done) ? `${trainers.classes[one[1]]} ${one[2]}` : KEY_HINT}
                    className={`grid aspect-square w-full min-w-0 place-items-center rounded-lg border-2 text-sm hover:brightness-110 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-white ${
                      current ? "border-[#ffcc33] bg-[#ffcc33] text-[#1b2540]"
                      : id === nextId ? "border-[#7be39a] bg-[#3fbf6a] text-[#0d2a18]"
                      : done ? "border-white bg-white text-[#1b2540]"
                      : "border-white/40 bg-white/10 text-white/70"}`}>
                    {done && <NavIcon name="tick" className="size-4" />}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        <p className="relative grid min-w-28 place-items-center self-start rounded-2xl border-2 border-white/60 bg-black/25 px-5 py-3 text-center">
          <span className="text-[#cfe3ff]">Level cap</span>
          <span className="text-6xl leading-none">{secret ? "?" : highest(row)}</span>
        </p>
      </div>
      <div className={`bg-raised p-3 ${isNext ? "" : "opacity-70 saturate-50"}`}>
        <Team key={row[0]} mons={secret ? hiddenTeam : row[4]} pack={pack} shown={teams && !secret} hint={secret ? KEY_HINT : "Teams are hidden in Settings"} large animate aces={!secret} sides={double?.sides} split={double?.pair.split} />
      </div>
      {!teams && !secret && <p className="bg-raised px-3 pb-3 text-muted">{row[4].length} Pokémon · highest level {highest(row)}. Their team is hidden in Settings.</p>}
      {(mineWon || theirsWon) && <div className="bg-raised px-3 pb-3"><Victory mine={mineWon} theirs={theirsWon} /></div>}
    </section>
  );
}

/** One trainer. A beaten one folds up to a single line; selecting the line opens it again. */
const TrainerCard = memo(function TrainerCard({ pack, row, beaten, partnerBeat, mineWon, theirsWon, isKey, secret, open, onToggle, teams }: {
  pack: Pack; row: Row; beaten: boolean; partnerBeat: boolean; mineWon?: WonWith[]; theirsWon?: WonWith[]; isKey: boolean;
  /** A key trainer not yet beaten, with the rule to show key trainers off: the whole card is a question mark. */
  secret: boolean; open: boolean;
  onToggle: (number: number, open: boolean) => void; teams: boolean;
}) {
  const trainers = pack.trainers!;
  const [ref, near] = useNear();
  const double = sidesOf(pack, row);
  const top = isTop(pack, row);
  if (secret) {
    return (
      <article ref={ref} id={`trainer-${row[0]}`} title={KEY_HINT}
        className="scroll-mt-24 overflow-hidden rounded-xl border-2 border-line bg-raised">
        <div className="flex items-center gap-3 px-3 py-1.5">
          <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-md border-2 border-ink bg-white" />
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg bg-white text-2xl text-muted">?</span>
          <span className="min-w-0 flex-1 text-2xl leading-tight text-muted">?</span>
          <span className="shrink-0 text-muted">Lv ?</span>
          <span aria-hidden className="size-5 shrink-0" />
        </div>
      </article>
    );
  }
  return (
    <article ref={ref} id={`trainer-${row[0]}`}
      style={{ contentVisibility: "auto", containIntrinsicSize: `auto ${open ? "28rem" : "3.5rem"}` }}
      className={`scroll-mt-24 overflow-hidden rounded-xl border-2 bg-white ${top ? "border-[#e0a800] shadow-[0_3px_0_#1c2947]" : isKey ? "border-ink shadow-[0_3px_0_#1c2947]" : "border-line"}`}>
      <button type="button" aria-expanded={open} onClick={() => onToggle(row[0], open)}
        style={top ? { background: "linear-gradient(115deg, transparent 25%, rgba(255,226,122,0.38) 42%, rgba(255,255,255,0.28) 50%, rgba(255,226,122,0.38) 58%, transparent 75%), linear-gradient(90deg, #fff0b3, #ffe27a 50%, #fff0b3)" } : undefined}
        className={`flex w-full items-center gap-3 px-3 py-1.5 text-left ${top ? "" : isKey ? "bg-warn-soft" : "bg-raised"} ${beaten ? "opacity-75 saturate-50" : ""} hover:brightness-95`}>
        <span aria-label={beaten ? "Beaten" : "Not beaten"}
          className={`grid size-7 shrink-0 place-items-center rounded-md border-2 border-ink ${beaten ? "bg-soul text-white" : "bg-white"}`}>
          {beaten && <NavIcon name="tick" className="size-4" />}
        </span>
        {near && <Portrait pack={pack} row={row} icon className="size-10 shrink-0" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg leading-tight">{row[2]}</span>
          <span className="block truncate text-muted">{trainers.classes[row[1]]}</span>
        </span>
        {/* Folded up, the team shows as little pictures so it can still be seen at a glance. */}
        {near && !open && teams && (
          <span className="hidden items-center sm:flex">
            {row[4].map((mon, index) => <img key={index} src={spriteUrl(wildPicture(mon[0]))} alt="" loading="lazy" decoding="async" className="sprite -mx-0.5 size-9" />)}
          </span>
        )}
        {trainers.review?.[row[0]] && <Chip className="bg-warn-soft text-ink"><span title={trainers.review[row[0]]}>Check place</span></Chip>}
        {double && <Chip className="flex min-w-0 items-center gap-2 bg-white text-ink"><span className="shrink-0">Double battle</span><DoubleLegend names={double.sides} /></Chip>}
        <BeatCount you={beaten} partner={partnerBeat} />
        {top && <Chip className="bg-[#1c2947] text-[#ffd23f]">{trainers.classes[row[1]]}</Chip>}
        {isKey && !top && <Chip className="bg-white text-ink"><Icon name="badge" className="size-4" />Key trainer</Chip>}
        <span className="shrink-0 text-muted">Lv {highest(row)}</span>
        <Icon name="right" className={`size-5 shrink-0 ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (near ? (
        <>
        <div className={`flex gap-3 border-t-2 border-line p-2 max-sm:flex-col ${beaten ? "opacity-75 saturate-50" : ""}`}>
          <div className="flex w-32 shrink-0 items-center justify-center overflow-x-clip rounded-xl bg-[radial-gradient(circle_at_50%_40%,#ffffff,#dfe7f2)] p-2 max-sm:w-full">
            {double
              ? <Portrait pack={pack} row={row} className="max-h-24 w-auto max-w-[50%] drop-shadow-[0_3px_0_rgba(16,24,44,0.2)]" />
              : <Figure pack={pack} row={row} size="8rem" className="drop-shadow-[0_3px_0_rgba(16,24,44,0.2)]" still="max-h-32 w-auto" />}
            {double && <Portrait pack={pack} row={row} cls={double.pair.cls} className="max-h-24 w-auto max-w-[50%] drop-shadow-[0_3px_0_rgba(16,24,44,0.2)]" />}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Team mons={row[4]} pack={pack} shown={teams} aces={isKey} sides={double?.sides} split={double?.pair.split} />
            {!teams && <p className="text-muted">{row[4].length} Pokémon · highest level {highest(row)}</p>}
          </div>
        </div>
        {(mineWon || theirsWon) && <div className="px-2 pb-2"><Victory mine={mineWon} theirs={theirsWon} /></div>}
        </>
      ) : <div className="h-96 border-t-2 border-line" />)}
    </article>
  );
});

function Loaded({ map }: { map: LoadedMap }) {
  const { state, settings, openArea } = usePreview();
  const pack = useRivalPack(map.pack)!;
  const trainers = pack.trainers!;
  const teams = settings.showTrainerTeams;
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  // Cards the player opened or folded by hand. Without a choice, a beaten trainer is folded.
  const [chosen, setChosen] = useState<Record<number, boolean>>({});
  // A key trainer picked to look at instead of the next one.
  const [peek, setPeek] = useState<number | null>(null);

  const readMine = state.players.mine.defeated;
  // A fight that comes in versions counts as beaten once any version is.
  const mine = useMemo(() => beatenWith(pack, readMine), [pack, readMine]);
  const theirs = useMemo(() => beatenWith(pack, state.players.theirs.defeated), [pack, state.players.theirs.defeated]);
  const byNumber = useMemo(() => new Map(trainers.list.map((row) => [row[0], row])), [trainers]);
  const keys = useMemo(() => new Set([...trainers.milestones, ...Object.values(trainers.variants ?? {}).flat()]), [trainers]);
  // The rival has a team for each starter he may have; only the one you will meet is shown (all of them if your starter isn't known).
  const starter = useStarter();
  const hidden = useMemo(() => {
    const out = new Set<number>();
    if (starter === null) return out;
    for (const numbers of Object.values(trainers.variants ?? {})) {
      const keep = versionFor(numbers, starter);
      numbers.forEach((one) => one !== keep && out.add(one));
    }
    return out;
  }, [trainers, starter]);

  // Places run in the order the game's trainers get tougher, which is roughly how you'd meet them.
  const places = useMemo(() => {
    const groups = new Map<number, Row[]>();
    for (const row of trainers.list) {
      if (hidden.has(row[0])) continue;
      const rows = groups.get(row[3]);
      if (rows) rows.push(row); else groups.set(row[3], [row]);
    }
    return [...groups.entries()]
      .map(([place, rows]) => ({
        name: trainers.places[place],
        rows: [...rows].sort((a, b) => highest(a) - highest(b) || a[0] - b[0]),
        toughness: rows.reduce((sum, row) => sum + highest(row), 0) / rows.length,
      }))
      .sort((a, b) => a.toughness - b.toughness);
  }, [trainers, hidden]);
  // A place with every trainer beaten drops to the bottom.
  const ordered = useMemo(() => {
    const finished = (rows: Row[]) => rows.length > 0 && rows.every((row) => mine.has(row[0]));
    return places.map((place) => ({ ...place, finished: finished(place.rows) }))
      .sort((a, b) => Number(a.finished) - Number(b.finished));
  }, [places, mine]);

  // A key trainer not yet beaten, while the rule to show key trainers is off, is hidden everywhere: a question mark.
  const reveal = state.rules.showKeyTrainers;
  const secretRow = (row: Row) => !reveal && keys.has(row[0]) && !mine.has(row[0]);
  // What each trainer can be found by: name, class, place and, unless hidden, their Pokémon.
  const words = useMemo(() => new Map(trainers.list.map((row) => [row[0], [
    row[2], trainers.classes[row[1]], trainers.places[row[3]],
    ...(teams ? row[4].map((mon) => speciesName(pack, mon[0])) : []),
  ].join("\n").toLowerCase()])), [trainers, pack, teams]);
  const query = search.trim().toLowerCase();
  // What was typed, exactly; if no trainer has it, allowing for a typing slip.
  const loose = query !== "" && !trainers.list.some((row) => !secretRow(row) && words.get(row[0])!.includes(query));
  const matches = (row: Row) => {
    if (filter === "open" && mine.has(row[0])) return false;
    if (filter === "done" && !mine.has(row[0])) return false;
    // A hidden key trainer can't be found by what they are: a search leaves them out.
    if (query && secretRow(row)) return false;
    return !query || (loose ? fuzzyIncludes(words.get(row[0])!, query) : words.get(row[0])!.includes(query));
  };

  const toggle = useCallback((number: number, open: boolean) => setChosen((now) => ({ ...now, [number]: !open })), []);
  const setAll = (open: boolean) => setChosen(Object.fromEntries(trainers.list.map((row) => [row[0], open])));


  const nextMilestone = trainers.milestones.find((number) => !mine.has(number));
  const shownMilestone = peek ?? nextMilestone;
  // The row of the key trainer being looked at: for a fight with versions, the one you will meet.
  const shownKey = shownMilestone === undefined ? undefined
    : byNumber.get((() => { const versions = variantsOf(pack, shownMilestone); return versions ? versionFor(versions, starter) : shownMilestone; })());
  const shownIndex = shownMilestone === undefined ? -1 : trainers.milestones.indexOf(shownMilestone);

  // Coming here from another screen's link to one trainer. A key trainer is shown in the card at the top (which
  // is where the next one always is); any other trainer's own card opens and is scrolled to.
  useEffect(() => {
    const wanted = takeWantedTrainer();
    if (wanted === null) return;
    const milestone = trainers.milestones.find((number) => number === wanted || variantsOf(pack, number)?.includes(wanted));
    if (milestone !== undefined) {
      setPeek(milestone === nextMilestone ? null : milestone);
      scrollToTop();
      return;
    }
    setChosen((now) => ({ ...now, [wanted]: true }));
    const go = () => document.getElementById(`trainer-${wanted}`)?.scrollIntoView({ block: "start" });
    const timers = [requestAnimationFrame(go) as unknown as number, window.setTimeout(go, 250)];
    return () => { cancelAnimationFrame(timers[0]); clearTimeout(timers[1]); };
  }, []);
  const total = trainers.list.length - hidden.size;
  const done = useMemo(() => trainers.list.filter((row) => !hidden.has(row[0]) && mine.has(row[0])).length, [trainers, mine, hidden]);

  // Left and right walk through the key trainers, whatever else is on the screen, unless you are typing.
  useEffect(() => {
    const walk = (event: KeyboardEvent) => {
      if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || event.defaultPrevented) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if ((event.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      // A Pokémon's page open over this screen uses the arrows itself.
      if (document.querySelector("dialog[open]")) return;
      const count = trainers.milestones.length;
      if (shownIndex < 0 || count < 2) return;
      // Past either end it carries on from the other (left of the first is the last).
      const to = trainers.milestones[(shownIndex + (event.key === "ArrowRight" ? 1 : -1) + count) % count];
      event.preventDefault();
      setPeek(to === nextMilestone ? null : to);
      // The selection outline goes with it, instead of staying on the box that was clicked.
      requestAnimationFrame(() => document.getElementById(`key-trainer-${to}`)?.focus({ preventScroll: true }));
    };
    window.addEventListener("keydown", walk);
    return () => window.removeEventListener("keydown", walk);
  }, [shownIndex, trainers.milestones, nextMilestone]);

  return (
    <div className="space-y-4">
      <Heading title="Trainers">
        <span className="on-color">{readMine ? `${done} of ${total} beaten` : ""}</span>
      </Heading>

      {!readMine && (
        <p role="status" className="panel p-3">
          Your game isn't sending trainer data yet. Replace the reader script in your tracker folder with the
          newest one from the setup page, run it again in DeSmuME, and the ticks will appear.
        </p>
      )}

      {shownKey ? (
        <NextKeyTrainer pack={pack} row={shownKey} milestone={shownMilestone!} number={shownIndex + 1} total={trainers.milestones.length} beaten={mine} partnerBeaten={theirs} teams={teams} reveal={reveal}
          mineWon={wonWith(pack, state.players.mine.beaten_with, shownKey[0])} theirsWon={wonWith(pack, state.players.theirs.beaten_with, shownKey[0])}
          isNext={shownMilestone === nextMilestone} nextId={nextMilestone} onPick={(id) => setPeek(id === nextMilestone ? null : id)}
          onOpenMap={(marker) => openArea(marker)} />
      ) : readMine && trainers.milestones.length > 0 && (
        <p role="status" className="panel p-4 text-center text-xl">Every key trainer is beaten. Well played.</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder={teams ? "Find a trainer, place or Pokémon" : "Find a trainer or place"} aria-label="Search trainers"
          className="min-w-40 flex-1 rounded-md border-2 border-ink bg-white px-2 py-0.5 text-ink" />
        <Choices label="Show trainers" value={filter} onChange={setFilter} options={FILTERS} />
        <div role="group" aria-label="Open or close every trainer" className="flex w-fit gap-1 rounded-lg border-2 border-ink bg-white p-0.5">
          {([["Open all", true], ["Close all", false]] as const).map(([text, open]) => (
            <button key={text} type="button" onClick={() => setAll(open)} className="rounded-md px-2.5 py-0.5 text-muted hover:bg-raised">{text}</button>
          ))}
        </div>
      </div>

      {ordered.map((place, order) => {
        const shown = place.rows.filter(matches);
        if (!shown.length) return null;
        const beaten = place.rows.filter((row) => mine.has(row[0])).length;
        return (
          <section key={`${order}-${place.name}`} className={`space-y-2 ${readMine && place.finished ? "opacity-60" : ""}`}>
            <div className="nav-title flex items-center justify-between gap-2 rounded-xl px-3 py-1.5">
              {/* A place with only hidden key trainers would give them away, so its name is hidden too. */}
              {shown.every(secretRow) && shown.length === place.rows.length
                ? <span title={KEY_HINT} className="flex"><AreaPlate name="?" label="? ? ?" small /></span>
                : <PlaceButton pack={pack} place={place.name} onOpen={openArea} />}
              <span>{readMine ? `${beaten}/${place.rows.length}` : place.rows.length}</span>
            </div>
            {shown.map((row) => (
              <TrainerCard key={row[0]} pack={pack} row={row} beaten={mine.has(row[0])} partnerBeat={theirs.has(row[0])}
                mineWon={wonWith(pack, state.players.mine.beaten_with, row[0])} theirsWon={wonWith(pack, state.players.theirs.beaten_with, row[0])}
                isKey={keys.has(row[0])} secret={secretRow(row)} open={chosen[row[0]] ?? !mine.has(row[0])} teams={teams} onToggle={toggle} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

export function Trainers() {
  const { state } = usePreview();
  const { map, problem } = useMapPack(state.game);
  if (!map) {
    return <Loading label="Loading the trainers" problem={problem} />;
  }
  if (!map.pack.trainers?.list.length) {
    return <p role="status" className="panel mx-auto max-w-xl p-6 text-center">This game's map pack has no trainer data yet.</p>;
  }
  return <Loaded map={map} />;
}
