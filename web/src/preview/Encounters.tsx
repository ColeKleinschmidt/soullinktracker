// The encounter map: the game's own overworld, with what each player has caught,
// what's still open, and every area's wild Pokémon.
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { spriteUrl } from "../lib/sprites";
import type { Pokemon } from "../types";
import { AreaPlate } from "./AreaPlate";
import { linkBlock } from "./battle";
import { PARTNER, ownerOf, type Owner } from "./data";
import { Icon } from "./icons";
import { hasEncounters, isSpecialCatch, speciesList, speciesName, type AreaTable, type SpecialEncounter, type EncounterRow, type LoadedMap, type MapArea, type SubMap } from "./mapPack";
import { type AreaStatus } from "./MapView";
import { Button, Chip, Choices, placeText, usePreview } from "./parts";
import { ItemNote } from "./ItemNote";
import { gameProfile } from "./games";
import { Tick } from "./Tick";
import { useTaken } from "./taken";
import { Odds } from "./Odds";
import { ItemIcon } from "../components/PokemonVisuals";
import { itemUrl } from "../lib/sprites";
import { trainerNamed } from "./trainerLinks";
import { groundItems, heldOf, ITEM_KIND_ONE, ITEM_KINDS, itemWords, squash, type GroundItem, type ItemKind } from "./mapItems";
import { NavIcon, type NavArt } from "./NavIcon";
import { Peek, PetSprite } from "./pokemon";
import { bondFor, isSolo } from "./store";
import { useCap } from "./levelCap";
import { wildPicture } from "./wildMon";

/** What the map is asked to open on: a place, a pair, or an item to search for. */
export interface MapFocus { place?: string; bond?: string; item?: string }

/** What is typed in the map's search, and the Pokémon that may hold an item it names (to Thief it from them). */
export const Searching = createContext<{ query: string; held: ReadonlySet<number> | null; match: (item: string) => boolean }>({ query: "", held: null, match: () => false });

/** What a Pokémon may hold, with the chance of each, always on one line (the owner: "items with long names like Never-Melt Ice are on two lines now, should always be one
 *  line, maybe just shorter text"; Clefairy's Leppa Berry and Moon Stone). Written in full when they fit; when they do not, the line is made snugger a step at a time
 *  (`.held-line[data-fit]` in preview.css: closer together, a smaller name, a smaller picture, no picture) and only as a last resort is a name cut short with an ellipsis (the
 *  whole line is in its tooltip). The one that was searched for is marked yellow. A wild Pokémon (and a static one) holds what its kind may: half the time the first, a
 *  twentieth the second. A traded one holds exactly the item the game gives it (`held`, 100%, or nothing). A gift holds nothing the game's data says, so it shows no line. */
function HeldLines({ pack, species, kind, held, className = "" }: { pack: LoadedMap["pack"]; species: number; kind?: SpecialEncounter["kind"]; held?: number; className?: string }) {
  const { match } = useContext(Searching);
  const name = (item: number) => itemWords(pack.dex?.items[String(item)] ?? pack.itemNames?.[String(item)] ?? "");
  const list: [string, number][] = kind === "Trade" ? (held ? [[name(held), 100]] : [])
    : kind === "Gift" || kind === "Egg" ? [] : heldOf(pack, species);
  const line = useRef<HTMLSpanElement>(null);
  const sign = list.map(([item, odds]) => `${item}:${odds}`).join("|");
  // Measured before the first drawing, and again whenever the line, or what is in it, changes size (the panel's width, the pixel font arriving).
  useLayoutEffect(() => {
    const box = line.current;
    if (!box) return;
    const fit = () => {
      for (let step = 0; step <= 4; step++) {
        box.dataset.fit = String(step);
        if (box.scrollWidth <= box.clientWidth + 1) break;
      }
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(box);
    void document.fonts?.ready.then(fit);
    return () => watcher.disconnect();
  }, [sign]);
  if (!list.length) return null;
  return (
    <span ref={line} className={`held-line ${className}`} title={list.map(([item, odds]) => `${item} ${odds}%`).join(", ")}>
      {list.map(([item, odds]) => (
        <span key={item} className={`held-item ${match(item) ? "rounded-md bg-warn-soft px-1 text-ink" : "text-muted"}`}>
          <ItemIcon name={item} className="held-icon size-5 shrink-0" held />
          <span className="held-name">{item}</span>
          <span className="odds-chip">{odds}%</span>
        </span>
      ))}
    </span>
  );
}

export const STATUS: Record<AreaStatus, { label: string; chip: string }> = {
  caught: { label: "Caught here", chip: "bg-soul-soft text-soul" },
  open: { label: "Uncaught", chip: "bg-warn-soft text-warn" },
  missed: { label: "Missed", chip: "bg-bad-soft text-bad" },
  fallen: { label: "Fallen", chip: "bg-raised text-muted" },
  none: { label: "No wild Pokémon", chip: "bg-raised text-muted" },
};

const METHODS = [
  ["grass", "Grass"], ["surf", "Surf"], ["oldRod", "Old Rod"], ["goodRod", "Good Rod"], ["superRod", "Super Rod"],
] as const;
type Time = "morning" | "day" | "night";

export const allRows = (table: AreaTable): EncounterRow[] => METHODS.flatMap(([method]) => {
  if (method !== "grass") return table[method]?.rows ?? [];
  const grass = table.grass;
  return grass ? [...grass.morning, ...grass.day, ...grass.night, ...grass.swarm, ...grass.radar] : [];
});

/** The Pokémon from an area, by the number each one records. */
export function monsByArea(mons: Pokemon[]) {
  const found = new Map<number, Pokemon[]>();
  for (const mon of mons) {
    if (mon.met_location_id === undefined) continue;
    found.set(mon.met_location_id, [...(found.get(mon.met_location_id) ?? []), mon]);
  }
  return found;
}

function Met({ mon, who, area }: { mon?: Pokemon; who: string; area: number }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      {mon ? <Peek mon={mon} className="shrink-0"><PetSprite mon={mon} className="size-12" itemClass="size-5" /></Peek>
        : <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full border-2 border-dashed border-line text-muted">?</span>}
      <span className="min-w-0">
        <span className="block truncate">{mon?.nickname ?? "—"}</span>
        <span className="block truncate text-muted">{who}</span>
        {mon && mon.met_location_id !== area && <span className="block truncate text-warn">From {mon.met_location}</span>}
      </span>
    </div>
  );
}

/** A Nuzlocke's side of an area: the Pokémon you have from it (each is the area's one encounter), whether it is alive, and the Missed button. */
function SoloRunHere({ area }: { area: MapArea }) {
  const { state, dispatch, openSpecies } = usePreview();
  const mine = Object.values(state.mons).filter((mon) => mon.met_location_id === area.id && ownerOf(mon.key) === "mine");
  const missed = state.missed.mine.includes(area.id);
  return (
    <div className="space-y-2">
      {mine.map((mon) => {
        const fallen = !!bondFor(state, mon.key)?.fallen;
        return (
          <div key={mon.key} className="flex items-center justify-between gap-2 rounded-xl border-2 border-line p-2">
            <Met mon={mon} who={fallen ? "Fell" : placeText(mon)} area={area.id} />
            <span className="flex shrink-0 items-center gap-2">
              <Chip className={fallen ? "bg-bad-soft text-bad" : "bg-soul-soft text-soul"}>{fallen ? "Fallen" : "Alive"}</Chip>
              <Button className="py-0!" onClick={() => openSpecies({ species: mon.species_id, mon })}>Open</Button>
            </span>
          </div>
        );
      })}
      {!mine.length && <p className="text-muted">You have no Pokémon from here.</p>}
      {!mine.length && hasEncounters(area) && (
        <Button className={missed ? "bg-bad-soft!" : ""} aria-pressed={missed}
          onClick={() => dispatch({ type: "missed", area: area.id, missed: !missed })}>
          <Icon name={missed ? "check" : "close"} />{missed ? "Marked missed — undo" : "Mark my encounter missed"}
        </Button>
      )}
    </div>
  );
}

/** What each player has from an area, with linking and the Missed button. */
export function RunHere({ area, focus }: { area: MapArea; focus: MapFocus | null }) {
  const { state, dispatch, openBond, openLinker } = usePreview();
  if (isSolo(state)) return <SoloRunHere area={area} />;
  const here = Object.values(state.mons).filter((mon) => mon.met_location_id === area.id);
  const pairs = [...new Set(here.flatMap((mon) => bondFor(state, mon.key) ?? []))];
  const loose = (owner: Owner) => here.filter((mon) => ownerOf(mon.key) === owner && !bondFor(state, mon.key));
  const [mine, theirs] = [loose("mine"), loose("theirs")];
  const iHave = here.some((mon) => ownerOf(mon.key) === "mine");
  const iMissed = state.missed.mine.includes(area.id);
  const partnerMissed = state.missed.theirs.includes(area.id);
  return (
    <div className="space-y-2">
      {pairs.map((bond) => (
        <div key={bond.id} className={`space-y-1 rounded-xl border-2 p-2 ${bond.id === focus?.bond ? "border-[#ff9f1c] bg-warn-soft/60 ring-2 ring-[#ff9f1c]/80" : "border-line"}`}>
          <div className="grid grid-cols-2 gap-2">
            <Met mon={state.mons[bond.mine]} who="You" area={area.id} />
            <Met mon={state.mons[bond.theirs]} who={PARTNER} area={area.id} />
          </div>
          <div className="flex items-center justify-between gap-2">
            <Chip className={bond.fallen ? "bg-bad-soft text-bad" : "bg-soul-soft text-soul"}>{bond.fallen ? "Fallen" : "Linked"}</Chip>
            <Button className="py-0!" onClick={() => openBond(bond.id)}>Open</Button>
          </div>
        </div>
      ))}
      {Array.from({ length: Math.max(mine.length, theirs.length) }, (_, i) => {
        const [a, b] = [mine[i], theirs[i]];
        const blocked = a && b && linkBlock(state.rules, a, b);
        return (
          <div key={(a ?? b).key} className="space-y-1 rounded-xl border-2 border-line p-2">
            <div className="grid grid-cols-2 gap-2">
              <Met mon={a} who="You" area={area.id} />
              <Met mon={b} who={PARTNER} area={area.id} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <Chip className={blocked ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"}>
                {blocked ? `Both ${blocked}` : "Not linked"}
              </Chip>
              {a && b && !blocked
                ? <Button variant="primary" className="py-0!" onClick={() => dispatch({ type: "link", mine: a.key, theirs: b.key })}>Link them</Button>
                : <Button className="py-0!" onClick={() => openLinker((a ?? b).key)}>Link…</Button>}
            </div>
          </div>
        );
      })}
      {!here.length && <p className="text-muted">Neither of you has a Pokémon from here.</p>}
      <div className="flex flex-wrap items-center justify-start gap-2">
        {!iHave && hasEncounters(area) && (
          <Button className={iMissed ? "bg-bad-soft!" : ""} aria-pressed={iMissed}
            onClick={() => dispatch({ type: "missed", area: area.id, missed: !iMissed })}>
            <Icon name={iMissed ? "check" : "close"} />{iMissed ? "Marked missed — undo" : "Mark my encounter missed"}
          </Button>
        )}
        <span className="text-muted">
          {partnerMissed ? `${PARTNER} missed this one.` : ""}
        </span>
      </div>
    </div>
  );
}

/** Several parts of an area merged: each species once, with its widest levels and best chance. */
function mergeParts(lists: EncounterRow[][]): { rows: EncounterRow[]; seen: Map<number, number> } {
  const byMon = new Map<number, EncounterRow>();
  const seen = new Map<number, number>();
  for (const list of lists) {
    for (const [species, low, high, chance] of list) {
      seen.set(species, (seen.get(species) ?? 0) + 1);
      const before = byMon.get(species);
      byMon.set(species, before ? [species, Math.min(before[1], low), Math.max(before[2], high), Math.max(before[3], chance)] : [species, low, high, chance]);
    }
  }
  return { rows: [...byMon.values()].sort((a, b) => b[3] - a[3] || a[0] - b[0]), seen };
}

function EncounterList({ map, rows, area, seen, parts }: {
  map: LoadedMap; rows: EncounterRow[]; area: number; seen?: Map<number, number>; parts?: number;
}) {
  const { state, openSpecies } = usePreview();
  const cap = useCap();
  const holds = useContext(Searching).held ?? new Set<number>();
  // Families you already have, which the duplicate rule would count against.
  const owned = useMemo(() => new Set(Object.values(state.mons)
    .filter((mon) => ownerOf(mon.key) === "mine").map((mon) => mon.family)), [state.mons]);
  const caughtHere = new Set(Object.values(state.mons)
    .filter((mon) => ownerOf(mon.key) === "mine" && mon.met_location_id === area).map((mon) => mon.species_id));
  return (
    <ul className="space-y-1">
      {rows.map(([species, low, high, chance]) => {
        const name = speciesName(map.pack, species);
        const family = map.pack.species[String(species)]?.[1] ?? -1;
        const here = caughtHere.has(species);
        const dupe = state.rules.dupesWarning && !here && owned.has(family);
        const over = !!cap && low > cap.cap;
        return (
          <li key={species} role="button" tabIndex={0} title={`${name}: open its page`} onClick={() => openSpecies({ species })}
            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openSpecies({ species }); } }}
            className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 rounded-lg border-2 px-1.5 hover:border-ink ${here ? "border-soul bg-soul-soft" : holds.has(species) ? "border-[#e0a800] bg-[#fff4cc]" : "border-line bg-white"}`}>
            <img src={spriteUrl(wildPicture(species))} alt="" loading="lazy" className={`sprite -my-1 row-span-2 size-12 shrink-0 ${dupe ? "opacity-40 grayscale" : ""}`} />
            <span className="min-w-0">
              <span className={`flex items-center gap-1.5 truncate ${dupe ? "text-muted" : ""}`}>
                {name}
                {here && <Icon name="check" className="size-4 text-good" />}
                {dupe && <span className="rounded bg-raised px-1 text-muted">Dupe</span>}
              </span>
              <span className={`block ${over ? "text-bad" : "text-muted"}`}>
                Lv {low === high ? low : `${low}–${high}`}
                {seen && parts && seen.get(species)! < parts && ` · ${seen.get(species)} of ${parts} parts`}
              </span>
            </span>
            <Odds chance={chance} />
            {/* What it holds goes under the name and the chance, across both, so two items with long names have the row's whole width. */}
            <HeldLines pack={map.pack} species={species} className="col-span-2 col-start-2 pb-0.5" />
          </li>
        );
      })}
    </ul>
  );
}

type Way = "grass" | "surf" | "fish";
const RODS = [["oldRod", "Old Rod"], ["goodRod", "Good Rod"], ["superRod", "Super Rod"]] as const;

/** Whether any wild Pokémon of this area's grass, water and rods, or its special encounters (honey trees, gifts), is in the set. */
export const wildHolds = (area: MapArea, held: ReadonlySet<number> | null) => !!held && area.tables.some((table) => allRows(table).some(([species]) => held.has(species)));
export const specialHolds = (area: MapArea, held: ReadonlySet<number> | null) => !!held && !!area.special?.some((one) => held.has(one.species));

/** The Pokémon that hold the item searched for, if any of them can be met in this area's wild tables. */
function useHolders(area: MapArea): ReadonlySet<number> | null {
  const { held } = useContext(Searching);
  return wildHolds(area, held) ? held : null;
}

/** Where, how and when the Pokémon that hold a searched item can be met in an area, so the filters can start on that. */
function autoFilters(area: MapArea, held: ReadonlySet<number> | null): { part: number | "all"; way: Way | "all"; time: Time | "all" } {
  const none = { part: "all" as const, way: "all" as const, time: "all" as const };
  if (!held) return none;
  const has = (rows: EncounterRow[]) => rows.some(([species]) => held.has(species));
  const used = area.tables.map((table, index) => ({
    index,
    grass: !!table.grass && has([...table.grass.morning, ...table.grass.day, ...table.grass.night]),
    surf: has(table.surf?.rows ?? []),
    fish: RODS.some(([rod]) => has(table[rod]?.rows ?? [])),
    times: table.grass ? (["morning", "day", "night"] as const).filter((one) => has(table.grass![one])) : [],
  })).filter((one) => one.grass || one.surf || one.fish);
  if (!used.length) return none;
  const ways = (["grass", "surf", "fish"] as const).filter((id) => used.some((one) => one[id]));
  const times = [...new Set(used.flatMap((one) => one.times))];
  return {
    part: used.length === 1 && area.tables.length > 1 ? used[0].index : "all",
    way: ways.length === 1 ? ways[0] : "all",
    time: ways.includes("grass") && times.length === 1 ? times[0] : "all",
  };
}

/** What the panel is about when it is not the whole place: a room shown, or a building chosen in a town. */
export interface Scope { label: string; rooms: SubMap[] }

export function Wild({ map, area, scope }: { map: LoadedMap; area: MapArea; scope?: Scope }) {
  // Caves and big routes are several game maps under one name. Everything is shown
  // together by default; a part, a way of finding them or a time can narrow it. After searching for an item a wild
  // Pokémon holds, they start on the part, way and time that Pokémon can be met in, and only it is listed.
  const held = useHolders(area);
  const [start] = useState(() => autoFilters(area, held));
  const [part, setPart] = useState<number | "all">(start.part);
  const [way, setWay] = useState<Way | "all">(start.way);
  const [time, setTime] = useState<Time | "all">(start.time);
  // With a scope (a room, a building), the tables of its rooms alone (the game gives each map its own), unless the whole place is asked for.
  const [wide, setWide] = useState(false);
  if (!area.tables.length) return <p className="text-muted">No wild Pokémon appear here.</p>;
  const only = !!scope && !wide;
  const own = [...new Set((scope?.rooms ?? []).flatMap((one) => (one.table === undefined ? [] : [one.table])))];
  const tables = only ? own.map((index) => area.tables[index]) : part === "all" ? area.tables : [area.tables[Math.min(part, area.tables.length - 1)]];
  const roomNote = scope && (
    <p className="flex flex-wrap items-center gap-2 text-muted">
      {only ? (own.length ? `${scope.label} only.` : `No wild Pokémon appear in ${scope.label}.`) : `All of ${area.name}.`}
      <Button className="h-7 py-0!" onClick={() => setWide(!wide)}>{only ? `Show all of ${area.name}` : `Only ${scope.label}`}</Button>
    </p>
  );
  if (only && !tables.length) return roomNote;
  const grassTables = tables.filter((table) => table.grass);
  const hasWay = (id: Way) => id === "fish" ? tables.some((table) => RODS.some(([rod]) => table[rod])) : tables.some((table) => table[id]);
  const ways = (["grass", "surf", "fish"] as const).filter(hasWay);

  const same = (a: EncounterRow[], b: EncounterRow[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  /** Times only matter if the grass really changes with them. */
  const timesDiffer = grassTables.some((table) => !same(table.grass!.morning, table.grass!.day) || !same(table.grass!.day, table.grass!.night));
  const times = (time === "all" || !timesDiffer ? (timesDiffer ? ["morning", "day", "night"] : ["day"]) : [time]) as Time[];

  const show = (id: Way) => way === "all" || way === id;
  const section = (title: ReactNode, lists: EncounterRow[][], parts: number, key: string, tally = true) => {
    const { rows, seen } = mergeParts(held ? lists.map((list) => list.filter(([species]) => held.has(species))) : lists);
    if (!rows.length) return null;
    return (
      <div key={key} className="space-y-1">
        {title}
        <EncounterList map={map} rows={rows} area={area.id} seen={tally ? seen : undefined} parts={tally ? parts : undefined} />
      </div>
    );
  };
  const heading = (icon: ReactNode, text: string) => ways.length > 1 || way !== "all" || text.endsWith("Rod") ? (
    <p className="eyebrow flex items-center gap-1.5">{icon}{text}</p>
  ) : null;
  const icon = (art: NavArt) => <NavIcon name={art} className="size-5 shrink-0" />;
  const rodIcon = (name: string) => <ItemIcon name={name} className="size-6" />;

  const grassLists = grassTables.flatMap((table) => times.map((one) => table.grass![one]));
  const sections = [
    show("grass") && section(heading(icon("grass"), "Grass & Caves"), grassLists, grassTables.length * times.length, "grass", times.length === 1),
    show("surf") && section(heading(icon("water"), "Surfing"), tables.filter((t) => t.surf).map((t) => t.surf!.rows), tables.filter((t) => t.surf).length, "surf"),
    ...(show("fish") ? RODS.map(([rod, label]) => section(heading(rodIcon(label), label),
      tables.filter((t) => t[rod]).map((t) => t[rod]!.rows), tables.filter((t) => t[rod]).length, rod)) : []),
  ];

  const pick = <Id extends string>(now: Id | "all", set: (id: Id | "all") => void) => (id: Id) => set(id === now ? "all" : id);
  const wayIcons: Record<Way, ReactNode> = { grass: icon("grass"), surf: icon("water"), fish: rodIcon("Good Rod") };
  const timeIcons = { morning: icon("dawn"), day: icon("day"), night: icon("night") };
  return (
    <div className="space-y-2">
      {roomNote}
      {area.tables.length > 1 && !only && !scope && (
        <label className="flex items-center gap-2">
          <span className="text-muted">Looking at</span>
          <select value={part} onChange={(event) => setPart(event.target.value === "all" ? "all" : Number(event.target.value))}
            className="py-0.5! text-base!">
            <option value="all">Everywhere here</option>
            {area.tables.map((_, i) => <option key={i} value={i}>Part {i + 1} of {area.tables.length}</option>)}
          </select>
        </label>
      )}
      <div className="space-y-1.5">
        <Choices full label="How to find them" value={way as Way} onChange={pick(way, setWay)}
          options={[["grass", "Grass"], ["surf", "Surfing"], ["fish", "Fishing"]]} icons={wayIcons}
          disabled={(["grass", "surf", "fish"] as const).filter((id) => !ways.includes(id))} />
        <Choices full label="Time of day" value={time as Time} onChange={pick(time, setTime)}
          options={[["morning", "Morning"], ["day", "Day"], ["night", "Night"]]} icons={timeIcons}
          disabled={timesDiffer && (way === "all" || way === "grass") ? [] : ["morning", "day", "night"]} />
      </div>
      {sections}
    </div>
  );
}

/** Swarms and the Poké Radar change what grass holds, which is rarely what you're after. */
export function Swarms({ map, area }: { map: LoadedMap; area: MapArea }) {
  const held = useHolders(area);
  const grass = area.tables.filter((table) => table.grass);
  const only = (rows: EncounterRow[]) => held ? rows.filter(([species]) => held.has(species)) : rows;
  const swarm = mergeParts(grass.map((table) => only(table.grass!.swarm)));
  const radar = mergeParts(grass.map((table) => only(table.grass!.radar)));
  const count = (swarm.rows.length ? 1 : 0) + (radar.rows.length ? 1 : 0);
  // Open from the start only if this is the one way to meet anything here.
  const normal = area.tables.some((table) => !!(table.surf || table.oldRod || table.goodRod || table.superRod
    || (table.grass && [...table.grass.morning, ...table.grass.day, ...table.grass.night].length)));
  if (!count) return null;
  return (
    <Fold title="Swarms & Poké Radar" count={count} icon={<ItemIcon name="Poké Radar" className="size-5" />}
      defaultOpen={!normal && !area.special?.length}>
      {swarm.rows.length > 0 && (
        <div className="space-y-1">
          <p className="eyebrow">During a Swarm</p>
          <EncounterList map={map} rows={swarm.rows} area={area.id} />
        </div>
      )}
      {radar.rows.length > 0 && (
        <div className="space-y-1">
          <p className="eyebrow">With the Poké Radar</p>
          <EncounterList map={map} rows={radar.rows} area={area.id} />
        </div>
      )}
    </Fold>
  );
}

/** A section that starts closed, for things most people don't need most of the time. */
export function Fold({ title, count, icon, defaultOpen = false, children }: {
  title: string; count: number; icon: ReactNode; defaultOpen?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="space-y-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 text-left">
        <span aria-hidden className="fold-arrow" />
        {icon}
        <span className="eyebrow">{title}</span>
        <span className="text-muted">{count}</span>
      </button>
      {open && children}
    </div>
  );
}

/** A gift or static taken is saved in the same list as missed areas, under a number no area has. */
const takenKey = (area: number, species: number) => 1_000_000 + area * 1000 + species;

/** A sentence with words that stand for a trainer, a Pokémon or an item, which are links. */
export type Part = string | { trainer: string } | { species: string } | { item: string };

/** What the data's condition names mean, in proper sentences. */
const CONDITIONS: Record<string, Part[]> = {
  "item-adamant-orb": ["With the ", { item: "Adamant Orb" }], "item-lustrous-orb": ["With the ", { item: "Lustrous Orb" }],
  "item-odd-keystone": ["With the ", { item: "Odd Keystone" }],
  "item-armor-fossil": ["Needs the ", { item: "Armor Fossil" }], "item-claw-fossil": ["Needs the ", { item: "Claw Fossil" }],
  "item-dome-fossil": ["Needs the ", { item: "Dome Fossil" }], "item-helix-fossil": ["Needs the ", { item: "Helix Fossil" }],
  "item-root-fossil": ["Needs the ", { item: "Root Fossil" }], "item-skull-fossil": ["Needs the ", { item: "Skull Fossil" }],
  "item-old-amber": ["Needs the ", { item: "Old Amber" }],
  "other-giratina-not-caught-in-distortion-world": ["If you didn't catch ", { species: "Giratina" }, " in the Distortion World"],
  "other-regirock-regice-registeel-in-party": ["With ", { species: "Regirock" }, ", ", { species: "Regice" }, " and ", { species: "Registeel" }, " in your party"],
  "other-talk-to-cynthias-grandmother": ["After talking to Cynthia's grandmother"],
  "other-talked-to-32-people-underground": ["After talking to 32 people underground"],
  "story-progress-beat-galactic-coronet": ["After beating Team Galactic on Mt. Coronet"],
  "story-progress-beat-team-galactic-iron-island": ["After beating Team Galactic on Iron Island"],
  "story-progress-before-national-dex": ["Before you get the National Dex"],
  "story-progress-cure-eldritch-nightmares": ["After curing the nightmares"],
  "story-progress-defeat-jupiter": ["After defeating ", { trainer: "Jupiter" }],
  "story-progress-defeat-mars": ["After defeating ", { trainer: "Mars" }],
  "story-progress-hall-of-fame": ["After entering the Hall of Fame"],
  "story-progress-national-dex": ["After you get the National Dex"],
  "story-progress-oak-eterna-city": ["After meeting Professor Oak in Eterna City"],
  "time-night": ["At night"],
};

export function describe(conditions: string[]): Part[][] {
  return conditions.flatMap((one): Part[][] => {
    if (one.startsWith("honey-tree-group")) return [];
    if (one.startsWith("trade-")) return [["In exchange for a ", { species: one.slice(6) }]];
    return [CONDITIONS[one] ?? [one.replace(/^[a-z]+-/, "").replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())]];
  });
}

/** One condition: its words, with each trainer, Pokémon and item a button to its own page (the Trainers screen, the Pokémon's page, the map). */
export function Condition({ map, parts }: { map: LoadedMap; parts: Part[] }) {
  const { openSpecies, openTrainer, openItem } = usePreview();
  const items = useMemo(() => new Set(groundItems(map.pack).map((one) => squash(one.name))), [map.pack]);
  const link = "rounded-sm text-[#2a4fa3] underline decoration-dotted underline-offset-2 hover:bg-raised";
  return (
    <>
      {parts.map((part, index) => {
        if (typeof part === "string") return <span key={index}>{part}</span>;
        if ("species" in part) {
          const found = speciesList(map.pack).find(([, name]) => squash(name) === squash(part.species));
          return found
            ? <button key={index} type="button" className={link} title={`Open ${found[1]}'s page`} onClick={() => openSpecies({ species: found[0] })}>{found[1]}</button>
            : <span key={index}>{part.species.replace(/^./, (c) => c.toUpperCase())}</span>;
        }
        if ("trainer" in part) {
          const number = trainerNamed(map.pack, part.trainer);
          return number !== undefined
            ? <button key={index} type="button" className={link} title={`Show ${part.trainer} in Trainers`} onClick={() => openTrainer(number)}>{part.trainer}</button>
            : <span key={index}>{part.trainer}</span>;
        }
        return items.has(squash(part.item))
          ? <button key={index} type="button" className={link} title={`Find the ${part.item} on the map`} onClick={() => openItem(part.item)}>{part.item}</button>
          : <span key={index}>{part.item}</span>;
      })}
    </>
  );
}

export function Special({ map, area }: { map: LoadedMap; area: MapArea }) {
  const { state, dispatch, openSpecies } = usePreview();
  const { held } = useContext(Searching);
  // After searching for an item some of them hold, only those are shown.
  const holders = specialHolds(area, held) ? held : null;
  const special = area.special!.filter((one) => !holders || holders.has(one.species));
  const caught = new Set(Object.values(state.mons).filter((mon) => ownerOf(mon.key) === "mine").map((mon) => mon.species_id));
  // A tree can give a species at different levels and odds; one card each is enough.
  const trees = [...special.filter((one) => one.kind === "Honey tree" || one.kind === "Daily").reduce((all, one) => {
    const before = all.get(one.species);
    return all.set(one.species, before ? { ...before, low: Math.min(before.low, one.low), high: Math.max(before.high, one.high) } : one);
  }, new Map<number, (typeof area.special & object)[number]>()).values()];
  const rest = special.filter((one) => one.kind !== "Honey tree" && one.kind !== "Daily");
  const oneOff = (kind: string) => kind !== "Honey tree" && kind !== "Daily";
  // You pick one starter: with one of the three lines in hand, the other two are out of reach.
  const lines = gameProfile(state.game).starters;
  const picked = lines.some((line) => line.some((id) => caught.has(id)));
  const card = (one: (typeof rest)[number], key: string) => {
    const name = speciesName(map.pack, one.species);
    const line = one.kind === "Gift" ? lines.find((starter) => starter[0] === one.species) : undefined;
    // A starter counts as had at any stage of its line (Grotle is Turtwig's line).
    const have = line ? line.some((id) => caught.has(id)) : caught.has(one.species);
    const other = !!line && picked && !have;
    const taking = takenKey(area.id, one.species);
    // A starter is had, or gone because another was chosen: nothing a person marks (the owner: "the starter checkboxes should not be manually checkable, it will auto fill").
    const taken = (!line && state.missed.mine.includes(taking)) || other;
    // A note on how to get it already says when, so the general conditions ("After defeating Jupiter") would only repeat it.
    const notes = one.note ? [] : describe(one.conditions);
    return (
      <li key={key} role="button" tabIndex={0} title={`${name}: open its page`} onClick={() => openSpecies({ species: one.species })}
        onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); openSpecies({ species: one.species }); } }}
        className={`flex cursor-pointer items-center gap-2 rounded-lg border-2 px-1.5 py-1 hover:border-ink ${have ? "border-soul bg-soul-soft" : "border-line bg-white"} ${taken ? "opacity-60" : ""}`}>
        <img src={spriteUrl(wildPicture(one.species))} alt="" loading="lazy" className={`sprite size-12 shrink-0 self-center ${taken ? "grayscale" : ""}`} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2">
            {name}
            <span className="rounded bg-raised px-1 text-muted">{one.kind.replace("tree", "Tree")}</span>
          </span>
          <span className="block text-muted">Lv {one.low === one.high ? one.low : `${one.low}–${one.high}`}</span>
          <HeldLines pack={map.pack} species={one.species} kind={one.kind} held={one.held} />
          {/* How to get a gift or an egg: who gives it and when. */}
          {one.note && <ItemNote note={one.note} />}
          {notes.length > 0 && (
            <ul className="text-left text-muted" onClick={(event) => event.stopPropagation()}>
              {notes.map((note, index) => <li key={index} className="flex gap-1.5"><span aria-hidden>·</span><span><Condition map={map} parts={note} /></span></li>)}
            </ul>
          )}
        </span>
        {/* At the end of the card, the same box as on every list: green with a check for one you have, grey with a check for one that is gone (someone took it, or you chose another starter), empty to tick when someone else took it. */}
        {have ? <Tick state="have" label={`${name}: you have it`} title="You have it" />
          : other ? <Tick state="gone" label={`${name}: you chose another starter`} title="You chose another starter" />
            : line ? <Tick state="empty" label={`${name}: not chosen yet`} title="Fills in by itself when you choose it" />
            : oneOff(one.kind) && <Tick state={taken ? "gone" : "empty"} label={`${name} taken`} title={taken ? "Taken. Click to undo." : "Mark as taken"}
              onToggle={() => dispatch({ type: "missed", area: taking, missed: !taken })} />}
      </li>
    );
  };
  return (
    <div className="space-y-2">
      <ul className="space-y-1">{rest.map((one, i) => card(one, `${one.kind}-${one.species}-${i}`))}</ul>
      {trees.length > 0 && (
        <>
          <Fold title={trees[0].kind === "Daily" ? "Changes Every Day" : "Honey Trees"} count={trees.length}
            icon={trees[0].kind === "Daily" ? <NavIcon name="day" className="size-5 shrink-0" /> : <ItemIcon name="Honey" className="size-5" />}
            defaultOpen={(!rest.length && !area.tables.length) || !!holders}>
            <ul className="space-y-1">{trees.map((one, i) => card(one, `tree-${one.species}-${i}`))}</ul>
          </Fold>
        </>
      )}
    </div>
  );
}

export type ItemChoice = ItemKind | "hidden" | "all" | "none";
/** Hidden items are their own choice; every other choice is by what the item is. */
export const fitsChoice = (choice: ItemChoice, one: GroundItem) =>
  choice === "all" || (choice === "hidden" ? one.source === "hidden" : choice === one.kind);
export const ITEM_PICTURES: Partial<Record<ItemChoice, ReactNode>> = {
  ...Object.fromEntries(ITEM_KINDS.map(([id, , picture]) => [id, <ItemIcon key={id} name={picture} className="size-5" />])),
  hidden: <ItemIcon name="Itemfinder" className="size-5" />,
};

/** What the panel beside the map has, one button for each, to jump to it: Pokémon, items, shops... The one at the top of the panel is on. */
export function JumpBar({ sections, active, onJump }: { sections: readonly (readonly [string, string])[]; active: string; onJump: (id: string) => void }) {
  return (
    <div className="shrink-0 border-b-[3px] border-ink bg-raised px-3 py-1.5">
      <Choices label="Jump to" full tight value={active} options={sections} onChange={onJump} />
    </div>
  );
}

type HereChoice = ItemChoice;

/** The items lying in one area, everything in it whether or not its kind is on the map, with a row of kinds to narrow them. */
export function ItemsHere({ items, onRoom }: { items: GroundItem[]; onRoom?: (item: GroundItem) => void }) {
  const { openItemPage } = usePreview();
  const taken = useTaken();
  const [choice, setChoice] = useState<HereChoice>("all");
  const { query, match } = useContext(Searching);
  const fits = (id: HereChoice, one: GroundItem) => fitsChoice(id, one);
  // Only the kinds that are here, each with how many.
  const options: (readonly [HereChoice, string])[] = [
    ["all", `All ${items.length}`],
    ...ITEM_KINDS.filter(([id]) => items.some((one) => one.kind === id)).map(([id]) => [id, `${items.filter((one) => one.kind === id).length}`] as const),
    ...(items.some((one) => one.source === "hidden") ? [["hidden", `${items.filter((one) => one.source === "hidden").length}`] as const] : []),
  ];
  // One line: a picture and a count for each, the name when the pointer rests on it.
  const hints: Partial<Record<HereChoice, string>> = { ...Object.fromEntries(ITEM_KINDS.map(([id, text]) => [id, text])), hidden: "Hidden items", all: "Everything here" };
  const shown = items.filter((one) => fits(choice, one));
  return (
    <div className="space-y-1.5">
      {options.length > 2 && (
        <Choices full tight label="Kind of item here" value={choice} onChange={(id) => setChoice(id === choice ? "all" : id)}
          options={options} hints={hints} icons={ITEM_PICTURES} />
      )}
      <ul className="space-y-1">
        {shown.map((one, index) => (
          <li key={index} className="flex items-center gap-1">
            {/* The card is as wide as every other: the button that shows the item in its room is inside it, at its end, with room kept for it. */}
            <div className="relative min-w-0 flex-1">
            {/* Each item opens its page as a window over the map (a hidden item of an older pack, with no item number, has nothing to open). */}
            <button type="button" disabled={!one.id} onClick={() => openItemPage(one.id)} title={one.id ? `${one.name}: open its page` : undefined}
              className={`flex w-full min-w-0 items-center gap-2 rounded-lg border-2 px-1.5 py-1 text-left ${one.sub && onRoom ? "pr-10" : ""} ${one.id ? "hover:border-ink" : "cursor-default"} ${taken.has(one) ? "opacity-55 grayscale" : ""} ${query !== "" && match(one.name) ? "border-[#e0a800] bg-[#fff4cc]" : "border-line bg-white"}`}>
              <img src={itemUrl(one.picture)} alt="" loading="lazy" className="sprite size-7 shrink-0" />
              {/* The name and what kind it is on one line, the note under them across the whole row, so a long description has room. */}
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2">
                  <span className={one.id ? "underline decoration-dotted decoration-2 underline-offset-4" : ""}>{one.name}{one.count > 1 ? ` x${one.count}` : ""}</span>
                  <span className="rounded bg-raised px-1 text-muted">{one.source === "given" ? "Given" : one.source === "hidden" ? "Hidden" : ITEM_KIND_ONE[one.kind]}</span>
                </span>
                {one.note && <ItemNote note={one.note} />}
              </span>
            </button>
            {/* An item in a cave or building has a room on the sub-map: a button that shows it there. */}
            {one.sub && onRoom && (
              <button type="button" onClick={() => onRoom(one)} title="Show it in its room" aria-label={`${one.name}: show it in its room`}
                className="absolute right-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg border-2 border-line bg-white hover:border-ink"><Icon name="map" /></button>
            )}
            </div>
            {/* A tick for an item you already have, at the end like every other list: the game's own flag does it for items lying on the ground, anything else by hand. */}
            <Tick state={taken.has(one) ? "have" : "empty"} onToggle={taken.byGame(one) ? undefined : () => taken.toggle(one)} label={`${one.name}: got it`}
              title={taken.why(one) === "game" ? "You have this: the game says it was picked up"
                : taken.why(one) === "bag" ? "You have this: it has been in your bag, or a Pokémon of yours holds it"
                  : taken.has(one) ? "Got it (click to undo)" : "Tick it when you have it"} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The map's panel for one place on its own: the place's plate and whether you have caught there, how your run stands in it, then its wild and special Pokémon. Beside the game on
 *  the Play page it follows where the player is. */
export function AreaPanel({ map, area }: { map: LoadedMap; area: MapArea }) {
  const { state } = usePreview();
  const { pack } = map;
  const caught = Object.values(state.mons).filter((mon) => ownerOf(mon.key) === "mine" && !isSpecialCatch(pack, mon) && mon.met_location_id === area.id);
  const kind: AreaStatus = caught.length
    ? (caught.every((mon) => bondFor(state, mon.key)?.fallen) ? "fallen" : "caught")
    : state.missed.mine.includes(area.id) ? "missed" : hasEncounters(area) ? "open" : "none";
  const section = (title: string, children: ReactNode) => (
    <section className="space-y-2">
      <h3 className="section-bar">{title}</h3>
      {children}
    </section>
  );
  const items = useMemo(() => groundItems(pack).filter((one) => one.area === area.id), [pack, area.id]);
  const sections = [["pokemon", "Pokémon"] as const, ...(items.length ? [["items", "Items"] as const] : [])];
  // Here the toggle really switches (the Pokémon of the place, or its items) instead of scrolling a long column, which in a narrow panel beside the game is the clearer way.
  const [view, setView] = useState<"pokemon" | "items">("pokemon");
  useEffect(() => setView("pokemon"), [area.id]);
  return (
    <section aria-label={area.name} className="panel isolate flex min-h-0 flex-col overflow-hidden">
      {/* (The status chip goes under the name when the panel is narrow, as in the Home page's right card, instead of squeezing the name to "Jubi...".) */}
      <div className="nav-title flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-2">
        <AreaPlate name={area.name} />
        <Chip className={`${STATUS[kind].chip} [text-shadow:none]`}>{STATUS[kind].label}</Chip>
      </div>
      {sections.length > 1 && <JumpBar key={`jump-${area.id}`} sections={sections} active={view} onJump={(id) => setView(id === "items" ? "items" : "pokemon")} />}
      <div className="relative min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {view === "items" && items.length > 0 ? (
          <ItemsHere items={items} />
        ) : (
          <div className="space-y-4">
            {section("Your run here", <RunHere area={area} focus={null} />)}
            {section("Wild Pokémon", <Wild key={area.id} map={map} area={area} />)}
            {area.special?.length ? section("Special encounters", <Special map={map} area={area} />) : null}
            <Swarms map={map} area={area} />
          </div>
        )}
      </div>
    </section>
  );
}
