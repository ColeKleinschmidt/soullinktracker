// The encounter map: the game's own overworld, with what each player has caught,
// what's still open, and every area's wild Pokémon.
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react";
import { spriteUrl } from "../lib/sprites";
import type { Pokemon } from "../types";
import { AreaPlate } from "./AreaPlate";
import { linkBlock } from "./battle";
import { PARTNER, ownerOf, type Owner } from "./data";
import { Icon } from "./icons";
import { hasEncounters, isSpecialCatch, useMapPack, partnerFeed, usePartnerPosition, type AreaTable, type Door, type SpecialEncounter, type EncounterRow, type LoadedMap, type MapArea, type MapPack, type Person, type SubMap } from "./mapPack";
import { InteriorCard } from "./InteriorCard";
import { RoomBar } from "./RoomBar";
import { buildingById, entryOf, hasInterior, itemsIn, partsOf, peopleOf, roomById, roomLabel, roomsOf, roomsOfBuilding, targetOfDoor, targetOfPerson, useInside, type Target } from "./rooms";
import { MapView, type AreaStatus } from "./MapView";
import { Button, Chip, Choices, usePreview } from "./parts";
import { apiKind } from "./api";
import { PartnerFace } from "./PartnerMarker";
import { ItemNote } from "./ItemNote";
import { gameProfile } from "./games";
import { Tick } from "./Tick";
import { useTaken } from "./taken";
import { Odds } from "./Odds";
import { ItemIcon } from "../components/PokemonVisuals";
import { itemUrl } from "../lib/sprites";
import { trainerNamed } from "./trainerLinks";
import { fuzzyIncludes } from "./fuzzy";
import { ShopIcon } from "./ShopIcon";
import { SubMapView } from "./SubMapView";
import { shopName } from "./ShopSheet";
import { groundItems, heldOf, ITEM_KIND_ONE, ITEM_KINDS, itemWords, squash, type GroundItem, type ItemKind } from "./mapItems";
import { NavIcon, type NavArt } from "./NavIcon";
import { PersonSprite } from "./PersonSprite";
import { buildingArt } from "./AreaPlate";
import { Peek, PetSprite } from "./pokemon";
import { bondFor } from "./store";
import { useCap } from "./levelCap";
import { wildPicture } from "./wildMon";

/** What the map is asked to open on: a place, a pair, or an item to search for. */
export interface MapFocus { place?: string; bond?: string; item?: string }

/** What is typed in the map's search, and the Pokémon that may hold an item it names (to Thief it from them). */
const Searching = createContext<{ query: string; held: ReadonlySet<number> | null; match: (item: string) => boolean }>({ query: "", held: null, match: () => false });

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
          <span className="held-odds">{odds}%</span>
        </span>
      ))}
    </span>
  );
}

const STATUS: Record<AreaStatus, { label: string; chip: string }> = {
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

const allRows = (table: AreaTable): EncounterRow[] => METHODS.flatMap(([method]) => {
  if (method !== "grass") return table[method]?.rows ?? [];
  const grass = table.grass;
  return grass ? [...grass.morning, ...grass.day, ...grass.night, ...grass.swarm, ...grass.radar] : [];
});

/** The Pokémon from an area, by the number each one records. */
function monsByArea(mons: Pokemon[]) {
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

/** What each player has from an area, with linking and the Missed button. */
function RunHere({ area, focus }: { area: MapArea; focus: MapFocus | null }) {
  const { state, dispatch, openBond, openLinker } = usePreview();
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
        const [name, family] = map.pack.species[String(species)] ?? [`#${species}`, -1];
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
const wildHolds = (area: MapArea, held: ReadonlySet<number> | null) => !!held && area.tables.some((table) => allRows(table).some(([species]) => held.has(species)));
const specialHolds = (area: MapArea, held: ReadonlySet<number> | null) => !!held && !!area.special?.some((one) => held.has(one.species));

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
interface Scope { label: string; rooms: SubMap[] }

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
function Swarms({ map, area }: { map: LoadedMap; area: MapArea }) {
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
function Fold({ title, count, icon, defaultOpen = false, children }: {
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
          const found = Object.entries(map.pack.species).find(([, [name]]) => squash(name) === squash(part.species));
          return found
            ? <button key={index} type="button" className={link} title={`Open ${found[1][0]}'s page`} onClick={() => openSpecies({ species: Number(found[0]) })}>{found[1][0]}</button>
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

function Special({ map, area }: { map: LoadedMap; area: MapArea }) {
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
    const name = map.pack.species[String(one.species)]?.[0] ?? `#${one.species}`;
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

const FILTERS = [["none", "None"], ["all", "All"], ["open", "Uncaught"], ["caught", "Caught"], ["missed", "Missed"]] as const;
type Filter = (typeof FILTERS)[number][0];

const KINDS = [["none", "None"], ["any", "All"], ["Wild", "Wild"], ["Gift", "Gift"], ["Egg", "Egg"], ["Static", "Static"],
  ["Trade", "Trade"], ["Honey tree", "Honey Tree"]] as const;
type Kind = (typeof KINDS)[number][0];

/** The game's own pictures for each kind: its items, and the pixel scenes drawn for the rest. */
const picture = (name: string) => <ItemIcon name={name} className="size-5" />;
const KIND_ICONS: Partial<Record<Kind, ReactNode>> = {
  Wild: <NavIcon name="grass" className="size-5 shrink-0" />,
  Gift: picture("Premier Ball"),
  Egg: picture("Mystery Egg"),
  Static: picture("Sprayduck"),
  Trade: picture("Pal Pad"),
  "Honey tree": picture("Honey"),
};
const STATUS_ICONS: Partial<Record<Filter, ReactNode>> = {
  open: picture("Poké Ball"),
  caught: <Icon name="check" className="size-4 text-good" />,
  missed: <Icon name="close" className="size-4 shrink-0" />,
};

type ItemChoice = ItemKind | "hidden" | "all" | "none";
/** Hidden items are their own choice; every other choice is by what the item is. */
const fitsChoice = (choice: ItemChoice, one: GroundItem) =>
  choice === "all" || (choice === "hidden" ? one.source === "hidden" : choice === one.kind);
const ITEM_PICTURES: Partial<Record<ItemChoice, ReactNode>> = {
  ...Object.fromEntries(ITEM_KINDS.map(([id, , picture]) => [id, <ItemIcon key={id} name={picture} className="size-5" />])),
  hidden: <ItemIcon name="Itemfinder" className="size-5" />,
};

/** The places a search found: one line of them, then how many more, which opens the rest in place (the same block growing,
    so every line is spaced alike). It floats over the map, so opening it never moves anything. */
function PlaceList({ pack, places, people = [], placeOf, selected, onSelect, onPerson }: {
  pack: LoadedMap["pack"]; places: MapArea[]; people?: Person[]; placeOf?: (id: number) => string; selected: number | null; onSelect: (id: number) => void; onPerson?: (person: Person) => void;
}) {
  const row = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState(places.length);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const list = row.current;
    if (!list) return;
    const measure = () => {
      const chips = [...list.children] as HTMLElement[];
      if (chips.length) setFit(chips.filter((chip) => chip.offsetTop === chips[0].offsetTop).length);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(list);
    return () => watch.disconnect();
  }, [places, people]);
  const more = people.length + places.length - fit;
  return (
    <div className={`relative flex items-start gap-2 border-b-[3px] border-ink p-2 ${open ? "bg-raised shadow-[0_8px_0_#10182c55]" : "bg-raised/95"}`}>
      <ul ref={row} className={`flex min-w-0 flex-1 flex-wrap gap-1.5 ${open ? "max-h-60 overflow-y-auto pb-1" : "h-8 overflow-hidden"}`}>
        {/* A person the search found: their figure, what they are and where. */}
        {people.map((one) => (
          <li key={`person-${one.id}`}>
            <Button className="h-7 py-0!" onClick={() => onPerson?.(one)} title={`${one.name}: ${one.note}`}>
              <PersonSprite pack={pack} person={one} className="size-6 shrink-0" />{one.name}<span className="text-muted">{placeOf?.(one.area)}</span>
            </Button>
          </li>
        ))}
        {places.map((one) => (
          <li key={one.id}>
            <Button className="h-7 py-0!" aria-pressed={one.id === selected} onClick={() => onSelect(one.id)}>{one.name}</Button>
          </li>
        ))}
        {!places.length && !people.length && <li className="leading-7 text-muted">Nothing matches.</li>}
      </ul>
      {(more > 0 || open) && (
        <Button className="h-7 shrink-0 py-0!" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Less" : `+${more}`}</Button>
      )}
    </div>
  );
}

/** The Shards a Shard tutor asks for a move, in words: "2 red, 4 blue and 2 yellow". */
function shardText(costs: number[]): string {
  const parts = costs.map((count, index) => [count, ["red", "blue", "yellow", "green"][index]] as const).filter(([count]) => count > 0).map(([count, colour]) => `${count} ${colour}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] ?? "";
}

/** The people worth looking for in an area (or the room chosen): who they are, what they do, what a tutor teaches, and a button to see where they stand. */
function PeopleHere({ pack, people, onOpen }: { pack: LoadedMap["pack"]; people: Person[]; onOpen: (person: Person) => void }) {
  return (
    <ul className="space-y-1.5">
      {people.map((one) => {
        const room = roomById(pack, one.sub[0]);
        const where = buildingById(pack, room?.building)?.name ?? (room ? roomLabel(pack, room) : "");
        return (
          <li key={one.id} className="space-y-1 rounded-lg border-2 border-line bg-white p-1.5">
            <button type="button" onClick={() => onOpen(one)} title="See where they stand" className="flex w-full items-center gap-2 text-left">
              <PersonSprite pack={pack} person={one} className="size-9 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{one.name}</span>
                {where && <span className="block truncate text-sm text-muted">{where}</span>}
              </span>
            </button>
            <p className="text-muted">{one.note}</p>
            {one.moves && (
              <ul className="flex flex-wrap gap-1">
                {one.moves.map(([name, ...costs]) => (
                  <li key={name} title={costs.length ? `${name}: ${shardText(costs)} Shards` : name} className="rounded-md border-2 border-line bg-raised px-1.5 text-sm">{name}</li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** What the panel beside the map has, one button for each, to jump to it: Pokémon, items, shops... The one at the top of the panel is on. */
function JumpBar({ sections, active, onJump }: { sections: readonly (readonly [string, string])[]; active: string; onJump: (id: string) => void }) {
  return (
    <div className="shrink-0 border-b-[3px] border-ink bg-raised px-3 py-1.5">
      <Choices label="Jump to" full tight value={active} options={sections} onChange={onJump} />
    </div>
  );
}

type HereChoice = ItemChoice;

/** The items lying in one area, everything in it whether or not its kind is on the map, with a row of kinds to narrow them. */
function ItemsHere({ items, onRoom }: { items: GroundItem[]; onRoom?: (item: GroundItem) => void }) {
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

/** "Your partner is here" at the top of the panel of the place they are in, with a button that takes you to them: their room, or their spot on the map. */
function PartnerHere({ pack, name, avatar, gender, room, onShow }: { pack: MapPack; name: string; avatar: string | null; gender?: number | null; room?: string; onShow: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border-2 border-[#ff5d8f] bg-[#fff0f5] py-1 pl-1.5 pr-1">
      <PartnerFace pack={pack} name={name} avatar={avatar} gender={gender} />
      <span className="min-w-0 flex-1 leading-tight">{name} is here{room ? <span className="block text-muted">{room}</span> : null}</span>
      <Button className="h-7 shrink-0 py-0!" onClick={onShow} title={room ? `Open ${room}, where ${name} is` : `Centre the map on ${name}`}>{room ? "Go to them" : "Show on map"}</Button>
    </div>
  );
}

function Loaded({ map, focus }: { map: LoadedMap; focus: MapFocus | null }) {
  const { state, openShop, openItemPage } = usePreview();
  const { pack } = map;
  // The partner, where their game says they are (needs the newest reader script and a pack built with `maps`).
  const partner = state.players.theirs;
  // Which map they are in: this screen is built again when it changes (a door) and not for each step, which only their marker draws (see `partnerFeed`).
  const partnerMap = usePartnerPosition(!!partner.location, partner.location);
  const partnerRoom = partnerMap == null ? undefined : roomById(pack, partnerMap);
  // The place they are in (a room's own place, or the map's), for the line "your partner is here" in that place's panel and the overworld marker's name.
  const partnerArea = partnerMap == null ? undefined : pack.areas.find((one) => one.id === (partnerRoom?.area ?? pack.maps?.[partnerMap]?.[0]));
  const partnerOnMap = partnerArea && { name: partner.name, avatar: partner.avatar_url, gender: partner.gender, place: partnerArea.name };
  // In a room, which one: their tile in it is drawn on that room's picture, and their chip in the bar marked.
  const partnerInRoom = partnerRoom ? { name: partner.name, avatar: partner.avatar_url, gender: partner.gender, map: partnerRoom.id } : null;
  const partnerPlace = partnerArea?.id;
  // The counter the panel's button raises to have the map centre on them.
  const [findPartner, setFindPartner] = useState(0);
  // When there is no marker, say why (the owner could not tell): no partner yet, their game not connected, a reader that sends no position, a spot the map cannot place.
  const alone = state.runs.find((run) => run.id === state.runId)?.partner === "No partner yet";
  const partnerNote = apiKind() === "preview" || partnerArea ? null
    : alone ? "No partner has joined this run yet."
      : partner.status === "waiting" ? `${partner.name}'s game isn't connected yet.`
        : partner.status === "stale" ? `Lost contact with ${partner.name}'s game.`
          : partner.status === "error" ? `${partner.name}'s game can't be read.`
            : partnerMap == null ? `${partner.name}'s game is connected but sends no position: they need the newest reader script.`
              : `${partner.name} is somewhere this map can't place (map ${partnerMap}).`;
  // (Compared without capitals or marks: an older saved run may have a place's name as an older build wrote it, "ROTOM's Room" for "Rotom's Room".)
  const byName = (name: string) => pack.areas.find((area) => squash(area.name) === squash(name))?.id;
  const mons = Object.values(state.mons);
  // Games and the pack number areas the same way, even where they spell names differently.
  const idOfPlace = (place: string) => mons.find((mon) => mon.met_location === place)?.met_location_id ?? byName(place);
  const everyItem = useMemo(() => groundItems(pack), [pack]);
  // Every species that can be met somewhere: in the wild, in a honey tree, as a gift or a static.
  const catchable = useMemo(() => new Set<number>(pack.areas.flatMap((one) => [
    ...one.tables.flatMap((table) => allRows(table).map(([species]) => species)), ...(one.special ?? []).map((special) => special.species)])), [pack]);
  // Asked for an item (from an evolution that needs one), the map opens searching for it, on the first place that has it.
  const askedItem = focus?.item ? everyItem.find((one) => squash(one.name).includes(squash(focus.item!))) : undefined;
  const [selected, setSelected] = useState<number | null>(() => askedItem?.area ?? (focus?.place ? idOfPlace(focus.place) : undefined) ?? byName("Route 201") ?? pack.areas[0]?.id ?? null);
  const [search, setSearch] = useState(focus?.item ?? "");
  // What the map panel shows: the overworld, or a room of the place chosen (see rooms.ts), with the item it was opened for, if any.
  const { inside, open: openRoom, enter, leave } = useInside(pack, everyItem, selected, setSelected, askedItem);
  // The interior the map points at without being in it: the door that was clicked (an entrance dot, a building), which the card and the panel beside the
  // map are about. The card is shown for each choice until it is put away.
  const [picked, setPicked] = useState<Target | null>(null);
  const [offerClosed, setOfferClosed] = useState<string | null>(null);
  /** Chooses a place by any other way than a marker's door. */
  const choosePlace = (id: number) => { setSelected(id); setPicked(null); };
  /** A marker was clicked on the map: its place is chosen, and the interior of its door, if it is one. */
  const pickDoor = (id: number, door?: Door) => { setSelected(id); setPicked(door ? targetOfDoor(pack, id, door) : null); };
  /** A marker was double-clicked: its interior opens, by that door if it is one. */
  const openDoor = (id: number, door?: Door) => {
    const target = door ? targetOfDoor(pack, id, door) : null;
    const one = pack.areas.find((area) => area.id === id);
    if (target) openRoom(target.map, target.at);
    else if (one) enter(one);
  };
  /** A person was clicked on the map or in the results: their building is chosen and its card is up. A double click (or the button in the panel) opens their room, with the
      tile they stand on in the middle. */
  const pickPerson = (person: Person) => { setSelected(person.area); setPicked(targetOfPerson(person)); };
  const openPerson = (person: Person) => openRoom(person.sub[0], [person.sub[1], person.sub[2]]);
  /** Opens a place from the bar over a room or a list in the panel (a row that says "open it", like a building's): by the door its own marker stands for, the Old Chateau's
      front hall for the Old Chateau. A place with no room is only chosen. */
  const goTo = (id: number) => {
    const one = pack.areas.find((area) => area.id === id);
    if (one && roomsOf(pack, id).length) enter(one);
    else choosePlace(id);
  };
  const [filter, setFilter] = useState<Filter>("none");
  const [kind, setKind] = useState<Kind>("none");
  // Which kind of item to look for. None at first, so the map stays readable.
  const [itemKind, setItemKind] = useState<ItemChoice>("none");
  const itemOptions: readonly (readonly [ItemChoice, string])[] = [
    ["none", "None"],
    ["all", "All"],
    ...ITEM_KINDS.map(([id, text]) => [id, `${text} ${everyItem.filter((one) => one.kind === id).length}`] as const),
    ["hidden", `Hidden ${everyItem.filter((one) => one.source === "hidden").length}`],
  ];

  const mine = useMemo(() => monsByArea(Object.values(state.mons).filter((mon) => ownerOf(mon.key) === "mine" && !isSpecialCatch(pack, mon))), [state.mons, pack]);
  /** Every Pokémon of yours by where it came from, the wild one first: gifts and statics keep their spot on the map, though they don't count as the area's catch. */
  const everyCatch = useMemo(() => {
    const found = monsByArea(Object.values(state.mons).filter((mon) => ownerOf(mon.key) === "mine"));
    for (const [id, list] of found) found.set(id, [...list].sort((a, b) => Number(isSpecialCatch(pack, a)) - Number(isSpecialCatch(pack, b))));
    return found;
  }, [state.mons, pack]);
  const status = (id: number): AreaStatus => {
    const caught = mine.get(id);
    if (caught) return caught.every((mon) => bondFor(state, mon.key)?.fallen) ? "fallen" : "caught";
    if (state.missed.mine.includes(id)) return "missed";
    const here = pack.areas.find((area) => area.id === id);
    return here && hasEncounters(here) ? "open" : "none";
  };

  /** With a kind chosen, only caught Pokémon of that kind keep their picture on the map. */
  const shownCatches = useMemo(() => {
    if (kind === "none" || kind === "any") return everyCatch;
    const fits = new Map<number, Pokemon[]>();
    for (const [id, list] of everyCatch) {
      const here = pack.areas.find((one) => one.id === id);
      const keep = list.filter((mon) => kind === "Wild"
        ? here?.tables.some((table) => allRows(table).some(([species]) => species === mon.species_id))
        : here?.special?.some((one) => one.kind === kind && one.species === mon.species_id));
      if (keep.length) fits.set(id, keep);
    }
    return fits;
  }, [kind, everyCatch, pack]);

  const asked = state.bonds.find((bond) => bond.id === focus?.bond);
  const found = new Set<number>((asked ? [asked.mine, asked.theirs].map((key) => state.mons[key].met_location_id) : [])
    .filter((id): id is number => id !== undefined));

  const query = search.trim().toLowerCase();
  const squashed = squash(query);
  /** What the search finds, exactly or, if that finds nothing, allowing for a typing slip. Items are found by kind and by name, the same way Pokémon are. */
  const look = (loose: boolean) => {
    const said = (text: string) => loose ? fuzzyIncludes(text.toLowerCase(), query) : text.toLowerCase().includes(query);
    const saidItem = (text: string) => loose ? fuzzyIncludes(itemWords(text).toLowerCase(), query) : squash(text).includes(squashed);
    const species = query ? Object.entries(pack.species).filter(([, [name]]) => said(name)) : [];
    // Searching an item also finds the Pokémon that may hold it, to Thief it from them (only those that can be met anywhere).
    const heldBy = squashed ? [...catchable].filter((id) => heldOf(pack, id).some(([item]) => saidItem(item))) : [];
    const wanted = new Set([...species.map(([id]) => Number(id)), ...heldBy]);
    const itemsWanted = everyItem.filter((one) => (itemKind !== "none" && fitsChoice(itemKind, one)) || (squashed !== "" && saidItem(one.name)));
    const itemAreas = new Set(itemsWanted.map((one) => one.area));
    // The people worth looking for are found by what they are called and what else they go by ("forgetter" for the Move Deleter).
    const folk = query ? (pack.people ?? []).filter((one) => said(one.name) || one.words.some(said)) : [];
    const folkAreas = new Set(folk.map((one) => one.area));
    const hasKind = (area: MapArea) => kind === "none" || (kind === "any" ? area.tables.length > 0 || !!area.special?.length
      : kind === "Wild" ? area.tables.length > 0 : !!area.special?.some((one) => one.kind === kind));
    const matching = pack.areas.filter((area) => (filter === "none" || (filter === "all" ? status(area.id) !== "none" : status(area.id) === filter)) && hasKind(area)
      && (itemKind === "none" || itemAreas.has(area.id))
      && (!query || said(area.name) || itemAreas.has(area.id) || folkAreas.has(area.id)
        || area.tables.some((table) => allRows(table).some(([one]) => wanted.has(one)))
        || area.special?.some((one) => wanted.has(one.species))));
    return { heldBy, itemsWanted, matching, saidItem, folk };
  };
  const exact = look(false);
  const { heldBy, itemsWanted, matching, saidItem, folk } = query && !exact.matching.length ? look(true) : exact;
  const folkFound = useMemo(() => new Set(folk.map((one) => one.id)), [folk]);
  const taken = useTaken();
  // Items you already have are left off the map (they stay in the lists, ticked and greyed).
  const onMap = itemsWanted.filter((one) => one.at && !taken.has(one));
  const heldSet = heldBy.length ? new Set(heldBy) : null;
  const searching = { query, held: heldSet, match: saidItem };
  const matches = query || filter !== "none" || kind !== "none" || itemKind !== "none" ? new Set(matching.map((area) => area.id)) : null;

  const area = pack.areas.find((one) => one.id === selected);
  // With an item filter on and no Pokémon filter, an area shows only its items (of that kind); with a Pokémon filter and
  // no item filter, only its Pokémon. With both, or neither, it shows everything.
  const itemFilterOn = itemKind !== "none";
  const pokemonFilterOn = kind !== "none" || filter !== "none";
  const itemsOnly = itemFilterOn && !pokemonFilterOn;
  const pokemonOnly = pokemonFilterOn && !itemFilterOn;
  // Searching an item some wild Pokémon here hold: the area shows just those Pokémon (and the item itself, if it lies here).
  const heldMode = !!area && (wildHolds(area, heldSet) || specialHolds(area, heldSet));
  // Searching an item that lies in this area: the area shows just that item, and nothing else.
  const itemMode = !!area && squashed !== "" && everyItem.some((one) => one.area === area.id && saidItem(one.name));
  const narrowed = heldMode || itemMode;
  const areaItems = area ? everyItem.filter((one) => one.area === area.id && (!itemsOnly || fitsChoice(itemKind, one))
    && (!narrowed || saidItem(one.name))) : [];
  // The shops in this area, each opening its stock.
  const shopsHere = area && pack.dex?.shops ? (pack.shops ?? []).filter((shop) => shop.area === area.id) : [];
  // The rooms of the area, the place it is a part of if it is one, the places that are parts of it, and the room shown now (the lists beside the map
  // are that room's while one is shown).
  const roomsHere = roomsOf(pack, area?.id ?? null);
  const parentArea = area?.parent !== undefined ? pack.areas.find((one) => one.id === area.parent) : undefined;
  const partsHere = partsOf(pack, area?.id ?? null);
  const roomNow = inside && area && roomById(pack, inside.map)?.area === area.id ? roomById(pack, inside.map) : undefined;
  // What the card offers (the door that was chosen, else where the chosen place's own marker leads) and what the panel is about: the room shown, or the
  // building that was chosen in a town (a cave, a tower or a gym is the place itself).
  const target: Target | null = inside || !area ? null : picked?.area === area.id ? picked : hasInterior(pack, area) ? entryOf(pack, everyItem, area) : null;
  const targetRoom = target ? roomById(pack, target.map) : undefined;
  const targetBuilding = buildingById(pack, targetRoom?.building);
  const pickedRoom = picked && area && picked.area === area.id && area.squares.length ? roomById(pack, picked.map) : undefined;
  const scope: Scope | undefined = roomNow ? { label: roomLabel(pack, roomNow), rooms: [roomNow] }
    : pickedRoom ? { label: buildingById(pack, pickedRoom.building)?.name ?? roomLabel(pack, pickedRoom), rooms: roomsOfBuilding(pack, pickedRoom.building) } : undefined;
  const listedItems = scope ? areaItems.filter((one) => scope.rooms.some((room) => room.id === one.sub?.map)) : areaItems;
  const buildingsHere = (pack.buildings ?? []).filter((one) => one.area === area?.id);
  // The people worth looking for here (in the room or building chosen, if one is).
  const folkListed = area ? peopleOf(pack, area.id).filter((one) => !scope || scope.rooms.some((room) => room.id === one.sub[0])) : [];
  // Rooms of a place whose door has a marker of its own (a cave, a tower, a gym), and a place's own rooms that no building lists.
  const looseRooms = roomsHere.filter((one) => !buildingsHere.some((building) => building.id === one.building));
  const insideFold = !pokemonOnly && !narrowed && !itemsOnly && (buildingsHere.length > 0 || looseRooms.length > 0 || !!parentArea || partsHere.length > 0);
  // The parts of the panel there are to jump to, in the order they are shown.
  const sections: readonly (readonly [string, string])[] = [
    ...(!itemsOnly ? [["pokemon", "Pokémon"] as const] : []),
    ...(!pokemonOnly && listedItems.length > 0 ? [["items", "Items"] as const] : []),
    ...(!pokemonOnly && !narrowed && shopsHere.length > 0 ? [["shops", "Shops"] as const] : []),
    ...(!pokemonOnly && !itemsOnly && folkListed.length > 0 ? [["people", "People"] as const] : []),
    ...(insideFold ? [["inside", buildingsHere.length ? "Buildings" : "Interior"] as const] : []),
  ];
  const panel = useRef<HTMLDivElement>(null);
  const [jumpActive, setJumpActive] = useState("pokemon");
  /** Which part of the panel is at its top: the last whose start has been scrolled to (or the last, at the bottom). */
  const scrolled = (event: UIEvent<HTMLDivElement>) => {
    const box = event.currentTarget;
    const at = box.scrollTop + 16, bottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    const visible = [...box.querySelectorAll<HTMLElement>("[data-section]")];
    const now = bottom && box.scrollTop > 0 ? visible[visible.length - 1] : [...visible].reverse().find((one) => one.offsetTop <= at) ?? visible[0];
    if (now && now.dataset.section !== jumpActive) setJumpActive(now.dataset.section!);
  };
  const jumpTo = (id: string) => {
    const box = panel.current, target = box?.querySelector<HTMLElement>(`[data-section=${id}]`);
    if (!box || !target) return;
    setJumpActive(id);
    box.scrollTo({ top: Math.max(target.offsetTop - 8, 0), behavior: "smooth" });
  };
  const counts = pack.areas.reduce((all, one) => {
    const kind = status(one.id);
    return { ...all, [kind]: (all[kind] ?? 0) + 1 };
  }, {} as Partial<Record<AreaStatus, number>>);

  const section = (title: string, children: ReactNode) => (
    <section className="space-y-2">
      <h3 className="section-bar">{title}</h3>
      {children}
    </section>
  );

  return (
    <Searching.Provider value={searching}>
    <div className="map-screen">
      <section aria-label="Map" className="panel isolate flex min-h-0 flex-col overflow-hidden">
        {/* The search stays at the end of the first line. When there is no room, the two filter groups wrap among themselves, never the search. */}
        <div className="nav-title flex items-start gap-2 px-3 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-ink [text-shadow:none]">
            <Choices tight label="Kind of encounter" value={kind} onChange={(id) => setKind(id === kind ? "none" : id)} options={KINDS} icons={KIND_ICONS} />
            <span aria-hidden className="hairline h-7 shrink-0" />
            <Choices tight label="Show areas" value={filter} onChange={(id) => setFilter(id === filter ? "none" : id)} options={FILTERS} icons={STATUS_ICONS} />
          </div>
          <span aria-hidden className="hairline h-8 shrink-0" />
          {/* As tall as one filter bar beside it, and stretching to the end of the row. */}
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
            placeholder="Search…" aria-label="Search the map"
            className="min-w-28 flex-1 rounded-lg border-2 border-ink bg-white px-2.5 py-1 text-ink [text-shadow:none] placeholder:text-muted/60" />
        </div>
        {inside && <RoomBar pack={pack} map={inside.map} onOut={leave} onPlace={goTo} />}
        <div className="relative min-h-0 flex-1">
          {matches && <div className="absolute inset-x-0 top-0 z-30"><PlaceList pack={pack} places={matching} people={folk} placeOf={(id) => pack.areas.find((one) => one.id === id)?.name ?? ""} selected={selected} onSelect={choosePlace} onPerson={pickPerson} /></div>}
          {partnerNote && <p className="pointer-events-none absolute bottom-2 left-1/2 z-20 max-w-[calc(100%-6rem)] -translate-x-1/2 rounded-lg border-2 border-[#ff5d8f] bg-[#fff0f5]/95 px-2 py-0.5 text-center leading-tight">{partnerNote}</p>}
          {inside && <SubMapView pack={pack} inside={inside} items={everyItem} partner={partnerInRoom} onRoom={(map, at) => openRoom(map, at)} onOut={leave} />}
          {area && target && targetRoom && offerClosed !== `${area.id}:${target.map}` && (
            <InteriorCard key={`${area.id}:${target.map}`} pack={pack} items={everyItem} title={targetBuilding?.name ?? area.name} place={targetBuilding ? area.name : undefined}
              rooms={area.squares.length ? roomsOfBuilding(pack, targetRoom.building) : roomsOf(pack, targetRoom.area)} shown={targetRoom}
              parts={targetBuilding ? [] : partsHere.filter((one) => roomsOf(pack, one.id).length > 0)}
              onOpen={() => openRoom(target.map, target.at)} onPart={(part) => choosePlace(part.id)} onClose={() => setOfferClosed(`${area.id}:${target.map}`)} />
          )}
          {/* Kept while a room is shown (hidden): coming back finds the map where it was, with its pictures loaded, instead of building it again each time. */}
          <div className={inside ? "hidden" : "size-full"}><MapView map={map} selected={selected} showSelected={!matches} found={found} matches={matches} status={status} catches={shownCatches} items={onMap} focusItems={pokemonOnly ? [] : areaItems.filter((one) => !taken.has(one))} shops={pack.dex?.shops ? pack.shops : undefined} buildings={pack.buildings} pickedMap={picked?.map} onShop={openShop} onItem={openItemPage} people={partnerOnMap ? [partnerOnMap] : undefined} findPartner={findPartner}
            figures={pack.people} figureFocus={folkFound} onFigure={pickPerson} onOpenFigure={openPerson}
            onSelect={pickDoor} onOpen={openDoor} /></div>
        </div>
        {everyItem.length > 0 && (
          <div className="nav-title flex shrink-0 flex-wrap items-center gap-2 border-t-[3px] border-ink px-3 py-2">
            <span className="text-ink [text-shadow:none]">
              <Choices label="Kind of item" value={itemKind} onChange={(id) => setItemKind(id === itemKind ? "none" : id)}
                options={itemOptions} icons={ITEM_PICTURES} disabled={itemOptions.filter(([id]) => id !== "none" && id !== "all" && !everyItem.some((one) => fitsChoice(id, one))).map(([id]) => id)} />
            </span>
          </div>
        )}
        {/* One line, never two: the counts keep their size and what the search found takes the room that is left, shortened if it must be. */}
        <ul className="flex items-center gap-x-4 whitespace-nowrap border-t-[3px] border-ink px-3 py-1.5">
          {(["caught", "open", "missed", "fallen"] as const).map((kind) => (
            <li key={kind} className="flex shrink-0 items-center gap-1.5">
              <span aria-hidden className={`map-pin map-pin-${kind} !static !size-4 !translate-none`} />
              {STATUS[kind].label} <span className="text-muted">{counts[kind] ?? 0}</span>
            </li>
          ))}
          {/* What the search found, on the right, with a little divider before it and a pale yellow wash so it is easy to see. */}
          {(heldBy.length > 0 || itemsWanted.length > 0) && (
            <li className="ml-auto flex min-w-0 items-center justify-end gap-x-3">
              <span aria-hidden className="hairline h-6 shrink-0" />
              {heldBy.length > 0 && (
                <span className="flex min-w-0 items-center gap-1.5 rounded-md border-2 border-[#e0a800] bg-[#fff4cc] px-2 text-[#6b4d00]"
                  title={`Held by ${heldBy.map((id) => pack.species[String(id)]?.[0] ?? `#${id}`).join(", ")}: Thief it from them.`}>
                  <ItemIcon name={heldOf(pack, heldBy[0]).find(([item]) => saidItem(item))?.[0] ?? ""} className="size-5 shrink-0" held />
                  <span className="truncate">Held by {heldBy.slice(0, 3).map((id) => pack.species[String(id)]?.[0] ?? `#${id}`).join(", ")}{heldBy.length > 3 ? ` +${heldBy.length - 3}` : ""}</span>
                </span>
              )}
              {itemsWanted.length > 0 && (
                <span className="flex shrink-0 items-center gap-1.5 rounded-md border-2 border-[#e0a800] bg-[#fff4cc] px-2 text-[#6b4d00]"
                  title={onMap.length ? "Zoom in on the map to see them." : "None of them are on the overworld."}>
                  <ItemIcon name="Itemfinder" className="size-5" />
                  {itemsWanted.length} item{itemsWanted.length === 1 ? "" : "s"}, {onMap.length} on the map
                </span>
              )}
            </li>
          )}
        </ul>
      </section>

      <section aria-label={area?.name ?? "Area"} className="panel isolate flex min-h-0 flex-col overflow-hidden">
        {area ? (
          <>
            <div className="nav-title flex items-center justify-between gap-2 px-3 py-2">
              <AreaPlate name={area.name} />
              {!itemsOnly && <Chip className={`${STATUS[status(area.id)].chip} [text-shadow:none]`}>{STATUS[status(area.id)].label}</Chip>}
            </div>
            {/* One button for each part of the panel that is there (Pokémon, items, shops...) to jump to it, the one in view on. */}
            {sections.length > 1 && <JumpBar key={`jump-${area.id}`} sections={sections} active={sections.some(([id]) => id === jumpActive) ? jumpActive : sections[0][0]} onJump={jumpTo} />}
            <div key={`panel-${area.id}`} ref={panel} onScroll={scrolled} className="relative min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
              {partnerPlace === area.id && (
                <PartnerHere pack={pack} name={partner.name} avatar={partner.avatar_url} gender={partner.gender} room={partnerInRoom ? roomLabel(pack, roomById(pack, partnerInRoom.map)!) : undefined}
                  onShow={() => { if (partnerInRoom) { const spot = partnerFeed.get(); openRoom(partnerInRoom.map, spot ? [spot.x, spot.z] : null); } else { if (inside) leave(); setFindPartner((count) => count + 1); } }} />
              )}
              {!itemsOnly && (
                <div data-section="pokemon" className="space-y-4">
                  {!narrowed && section("Your run here", <RunHere area={area} focus={focus} />)}
                  {(!narrowed || (heldMode && wildHolds(area, heldSet))) && section(scope ? `Wild Pokémon in ${scope.label}` : "Wild Pokémon", <Wild key={`${area.id}-${heldMode ? heldBy.join(",") : ""}-${scope?.rooms.map((one) => one.id).join(",") ?? ""}`} map={map} area={area} scope={scope} />)}
                  {(!narrowed || (heldMode && specialHolds(area, heldSet))) && (area.special?.length ? section("Special encounters", <Special map={map} area={area} />) : null)}
                  {(!narrowed || heldMode) && <Swarms map={map} area={area} />}
                </div>
              )}
              {!pokemonOnly && listedItems.length > 0 && (
                <div data-section="items">
                  <Fold key={`${area.id}-${scope?.rooms.map((one) => one.id).join(",") ?? ""}`} defaultOpen title={scope ? `Items in ${scope.label}` : "Items here"} count={listedItems.length} icon={<ItemIcon name="Itemfinder" className="size-5" />}>
                    <ItemsHere items={listedItems} onRoom={(one) => openRoom(one.sub!.map, null, one)} />
                  </Fold>
                </div>
              )}
              {!pokemonOnly && !narrowed && shopsHere.length > 0 && (
                <div data-section="shops">
                  <Fold key={`shops-${area.id}`} defaultOpen title="Shops here" count={shopsHere.length} icon={<ShopIcon className="size-5" />}>
                    <ul className="space-y-1">
                      {shopsHere.map((shop) => (
                        <li key={shop.id}>
                          <button type="button" onClick={() => openShop(shop.id)} title="See what it sells"
                            className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-1.5 py-1 text-left hover:border-ink">
                            <ShopIcon className="size-5" />
                            <span className="min-w-0 flex-1 truncate text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{shopName(pack, shop)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </Fold>
                </div>
              )}
              {!pokemonOnly && !itemsOnly && folkListed.length > 0 && (
                <div data-section="people">
                  <Fold key={`people-${area.id}-${scope?.rooms.map((one) => one.id).join(",") ?? ""}`} defaultOpen title="People" count={folkListed.length} icon={<PersonSprite pack={pack} person={folkListed[0]} className="size-6" />}>
                    <PeopleHere pack={pack} people={folkListed} onOpen={openPerson} />
                  </Fold>
                </div>
              )}
              {insideFold && (
                <div data-section="inside">
                  <Fold key={`inside-${area.id}`} defaultOpen title={buildingsHere.length ? "Buildings" : "Interior"} count={buildingsHere.length + looseRooms.length + partsHere.length} icon={<Icon name="map" className="size-5" />}>
                    <div className="space-y-2">
                      {parentArea && (
                        <div className="flex items-center gap-2"><span className="shrink-0 text-muted">Part of</span><AreaPlate name={parentArea.name} slim title={`${parentArea.name}: open it`} onOpen={() => choosePlace(parentArea.id)} /></div>
                      )}
                      {/* The buildings, one to a row: its kind's picture, its name, how many rooms and items it has. */}
                      {buildingsHere.length > 0 && (
                        <ul className="space-y-1">
                          {buildingsHere.map((one) => {
                            const rooms = roomsOfBuilding(pack, one.id);
                            const lying = rooms.reduce((all, room) => all + itemsIn(everyItem, room.id).length, 0);
                            return (
                              <li key={one.id}>
                                <button type="button" onClick={() => openDoor(area.id, one.doors[0])} title={`Open ${one.name}`}
                                  className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-1.5 py-1 text-left hover:border-ink">
                                  <NavIcon name={buildingArt(one.name)} className="size-5 shrink-0" />
                                  <span className="min-w-0 flex-1 truncate">{one.name}</span>
                                  {rooms.length > 1 && <span className="shrink-0 text-sm text-muted">{rooms.length} rooms</span>}
                                  {lying > 0 && <span className="shrink-0 rounded-full bg-[#ff9d2e] px-1.5 text-sm text-ink" title={`${lying} item${lying === 1 ? "" : "s"}`}>{lying}</span>}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {looseRooms.length > 0 && (
                        <ul className="space-y-1">
                          {looseRooms.map((one) => {
                            const lying = itemsIn(everyItem, one.id).length;
                            return (
                              <li key={one.id}>
                                <button type="button" onClick={() => openRoom(one.id)} title={`${roomLabel(pack, one)}, ${area.name}`}
                                  className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-1.5 py-1 text-left hover:border-ink">
                                  <Icon name="map" className="size-5 shrink-0" />
                                  <span className="min-w-0 flex-1 truncate">{roomLabel(pack, one)}</span>
                                  {lying > 0 && <span className="shrink-0 rounded-full bg-[#ff9d2e] px-1.5 text-sm text-ink" title={`${lying} item${lying === 1 ? "" : "s"}`}>{lying}</span>}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {partsHere.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-muted">Includes</p>
                          <ul className="space-y-1">
                            {partsHere.map((one) => <li key={one.id}><AreaPlate name={one.name} slim fill title={`${one.name}: open it`} onOpen={() => goTo(one.id)} /></li>)}
                          </ul>
                        </div>
                      )}
                    </div>
                  </Fold>
                </div>
              )}
              {itemsOnly && !areaItems.length && <p className="text-muted">None of the chosen kind of item are here.</p>}
            </div>
          </>
        ) : <p className="p-4 text-muted">Choose an area on the map.</p>}
      </section>
    </div>
    </Searching.Provider>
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
  const body = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState("pokemon");
  const jump = (id: string) => {
    const box = body.current, target = box?.querySelector<HTMLElement>(`[data-section=${id}]`);
    if (!box || !target) return;
    setActive(id);
    box.scrollTo({ top: Math.max(target.offsetTop - 8, 0), behavior: "smooth" });
  };
  return (
    <section aria-label={area.name} className="panel isolate flex min-h-0 flex-col overflow-hidden">
      <div className="nav-title flex items-center justify-between gap-2 px-3 py-2">
        <AreaPlate name={area.name} />
        <Chip className={`${STATUS[kind].chip} [text-shadow:none]`}>{STATUS[kind].label}</Chip>
      </div>
      {sections.length > 1 && <JumpBar key={`jump-${area.id}`} sections={sections} active={active} onJump={jump} />}
      <div ref={body} className="relative min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        <div data-section="pokemon" className="space-y-4">
          {section("Your run here", <RunHere area={area} focus={null} />)}
          {section("Wild Pokémon", <Wild key={area.id} map={map} area={area} />)}
          {area.special?.length ? section("Special encounters", <Special map={map} area={area} />) : null}
          <Swarms map={map} area={area} />
        </div>
        {items.length > 0 && (
          <div data-section="items">
            <Fold key={`items-${area.id}`} defaultOpen title="Items here" count={items.length} icon={<ItemIcon name="Itemfinder" className="size-5" />}>
              <ItemsHere items={items} />
            </Fold>
          </div>
        )}
      </div>
    </section>
  );
}

export function Encounters({ focus = null }: { focus?: MapFocus | null }) {
  const { state } = usePreview();
  const { map, problem } = useMapPack(state.game);
  if (!map) {
    return <p role="status" className="panel mx-auto max-w-xl p-6 text-center">{problem ?? "Loading the map…"}</p>;
  }
  return <Loaded key={map.pack.fingerprint} map={map} focus={focus} />;
}
