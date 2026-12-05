// The Moves tab: every move of the game, found by name, type, kind or what it says; a move opens a page with its numbers,
// the TM or HM that teaches it, and every Pokémon that learns it. All from the game's own data, so a ROM hack's moves show as they are.
import { useMemo, useState } from "react";
import { Dialog } from "../components/ui";
import { ItemIcon } from "../components/PokemonVisuals";
import { spriteUrl } from "../lib/sprites";
import { fuzzyIncludes } from "./fuzzy";
import { Icon } from "./icons";
import { type Dex, type LoadedMap } from "./mapPack";
import { Button, usePreview } from "./parts";
import { rootOf } from "./Pokedex";
import { CategoryIcon, Type } from "./summary";
import { TYPE_COLORS } from "./typeColors";
import { wildPicture } from "./wildMon";

const CATEGORIES = [["physical", "Physical"], ["special", "Special"], ["status", "Status"]] as const;

/** A machine's label: TM01 to TM92, then HM01 to HM08. */
const machineLabel = (machine: number) => machine <= 92 ? `TM${String(machine).padStart(2, "0")}` : `HM${String(machine - 92).padStart(2, "0")}`;

/** Who learns a move, and how: by level, by TM or HM, and by breeding (first stages only, since the rest inherit). */
function learners(dex: Dex, move: number) {
  const level: [number, number][] = [];
  const machine: number[] = [];
  const egg: number[] = [];
  const machines = dex.machines.map((one, index) => (one === move ? index + 1 : 0)).filter(Boolean);
  for (const [number, one] of Object.entries(dex.species)) {
    const id = Number(number);
    const at = one.learns.filter(([, learned]) => learned === move).map(([lv]) => lv);
    if (at.length) level.push([id, Math.min(...at)]);
    if (one.machines.some((m) => machines.includes(m))) machine.push(id);
    if (one.egg?.includes(move) && rootOf(dex, id) === id) egg.push(id);
  }
  return { level, machine, egg, machines };
}

function Learner({ id, dex, note, onPick }: { id: number; dex: Dex; note?: string; onPick: (id: number) => void }) {
  return (
    <li>
      <button type="button" onClick={() => onPick(id)}
        className="flex items-center gap-1 rounded-lg border-2 border-line bg-white py-0.5 pl-0.5 pr-2 hover:border-ink">
        <img src={spriteUrl(wildPicture(id))} alt="" loading="lazy" className="sprite size-8" />
        <span>{dex.species[String(id)]?.name}</span>
        {note && <span className="text-sm text-muted">{note}</span>}
      </button>
    </li>
  );
}

function MoveSheet({ move, dex, onClose }: { move: number; dex: Dex; onClose: () => void }) {
  const { openSpecies } = usePreview();
  const one = dex.moves[String(move)];
  const info = dex.moveInfo?.[String(move)];
  const found = useMemo(() => learners(dex, move), [dex, move]);
  if (!one) return null;
  const [name, type, category, power, accuracy, pp] = one;
  const open = (id: number) => { onClose(); openSpecies({ species: id }); };
  const group = (title: string, list: ReturnType<typeof learners>["level"], note?: (value: number) => string) => list.length > 0 && (
    <section className="space-y-1.5">
      <h3 className="section-bar">{title} <span className="text-muted">{list.length}</span></h3>
      <ul className="flex flex-wrap gap-1">{list.map(([id, value]) => <Learner key={id} id={id} dex={dex} note={note?.(value)} onPick={open} />)}</ul>
    </section>
  );
  const facts: [string, string][] = [
    ["Power", power === null ? "—" : String(power)], ["Accuracy", accuracy === null ? "—" : String(accuracy)], ["PP", String(pp)],
    ["Priority", info && info[1] ? (info[1] > 0 ? `+${info[1]}` : String(info[1])) : "0"],
    ...(info && info[2] ? [["Extra effect", `${info[2]}%`] as [string, string]] : []),
    ["Contact", info ? (info[3] ? "Yes" : "No") : "—"],
  ];
  return (
    <Dialog label={name} onClose={onClose}
      className="m-auto max-h-none w-[min(48rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="no-scrollbar relative max-h-[calc(100dvh-2.5rem)] overflow-y-auto">
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-28"
          style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${TYPE_COLORS[type] ?? "#8da2c8"} 70%, transparent) 0%, transparent 100%)` }} />
        <div className="pointer-events-none sticky top-0 z-10 h-0">
          <span className="pointer-events-auto absolute right-2 top-2"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
        </div>
        <div className="space-y-4 px-4 py-[15px]">
          <div className="flex flex-wrap items-center gap-3 pr-10">
            <h2 className="text-4xl">{name}</h2>
            <Type type={type} />
            <CategoryIcon category={category} className="h-6 w-10 shrink-0" />
          </div>
          {info?.[0] && <p className="text-lg leading-snug">{info[0]}</p>}
          <dl className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {facts.map(([label, value]) => (
              <div key={label} className="rounded-lg border-2 border-line bg-white px-2 py-1 text-center">
                <dt className="text-sm text-muted">{label}</dt><dd className="text-xl leading-tight tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {found.machines.length > 0 && (
            <p className="flex flex-wrap items-center gap-2">
              {found.machines.map((machine) => (
                <span key={machine} className="flex items-center gap-1 rounded-lg border-2 border-line bg-white px-2 py-0.5">
                  <ItemIcon name={`${machine > 92 ? "hm" : "tm"}-${type.toLowerCase()}`} className="size-6" />{machineLabel(machine)}
                </span>
              ))}
              <span className="text-muted">teaches it</span>
            </p>
          )}
          {group("Learned by level up", found.level.sort((a, b) => a[1] - b[1] || a[0] - b[0]), (lv) => `Lv ${lv}`)}
          {group("Learned from the TM or HM", found.machine.map((id) => [id, 0] as [number, number]))}
          {group("Egg move", found.egg.map((id) => [id, 0] as [number, number]))}
          {!found.level.length && !found.machine.length && !found.egg.length && <p className="text-muted">No Pokémon learns this move in this game.</p>}
        </div>
      </div>
    </Dialog>
  );
}

/** The widths of the columns, shared by the heading bar and the rows so they line up. */
const COLUMNS = { name: "w-40 shrink-0 max-sm:w-32", type: "w-14 shrink-0", category: "w-14 shrink-0", power: "w-[4.5rem] shrink-0", accuracy: "w-[6.5rem] shrink-0", pp: "w-10 shrink-0" };
type SortKey = "name" | "type" | "category" | "power" | "accuracy" | "pp" | "description";

function MoveRow({ number, move, text, onOpen }: { number: string; move: Dex["moves"][string]; text: string; onOpen: (move: number) => void }) {
  const [name, type, category, power, accuracy, pp] = move;
  return (
    <li style={{ contentVisibility: "auto", containIntrinsicSize: "auto 2.5rem" }}>
      <button type="button" onClick={() => onOpen(Number(number))} title={`${name}: open its page`}
        style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${TYPE_COLORS[type] ?? "#8da2c8"} 42%, white) 0%, color-mix(in srgb, ${TYPE_COLORS[type] ?? "#8da2c8"} 14%, white) 38%, white 78%)` }}
        className="flex w-full items-center gap-2 rounded-lg border-2 border-line px-2 py-1 text-left hover:border-ink">
        <span className={`${COLUMNS.name} truncate text-lg leading-tight`}>{name}</span>
        <span className={`${COLUMNS.type} flex justify-center`}><Type type={type} className="h-4 w-12 shrink-0" /></span>
        <span className={`${COLUMNS.category} flex justify-center`}><CategoryIcon category={category} className="h-4 w-6 shrink-0" /></span>
        <span className={`${COLUMNS.power} text-right tabular-nums`} title="Power">{power ?? "—"}</span>
        <span className={`${COLUMNS.accuracy} text-right tabular-nums text-muted`} title="Accuracy">{accuracy ?? "—"}</span>
        <span className={`${COLUMNS.pp} text-right tabular-nums text-muted`} title="PP">{pp}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted max-md:hidden">{text}</span>
      </button>
    </li>
  );
}

export function MovesTab({ map, only: asked }: { map: LoadedMap; /** Show just these moves, for the reason in the title (an ability named them); `show` is one whose page opens. */ only: { title: string; moves: number[]; show?: number } | null }) {
  const dex = map.pack.dex;
  const [only, setOnly] = useState(asked);
  const [search, setSearch] = useState("");
  const [type, setType] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(asked?.show ?? null);
  // Which column the list is ordered by, and which way (clicking a heading goes up, then down, then back to the game's order).
  const [sort, setSort] = useState<{ key: SortKey; direction: 1 | -1 } | null>(null);
  const cycle = (key: SortKey) => setSort(sort?.key !== key ? { key, direction: 1 } : sort.direction === 1 ? { key, direction: -1 } : null);

  const words = useMemo(() => {
    const by = new Map<string, string>();
    if (!dex) return by;
    for (const [number, [name, kind, cat]] of Object.entries(dex.moves)) {
      const machine = dex.machines.indexOf(Number(number));
      by.set(number, [name, kind, cat, dex.moveInfo?.[number]?.[0] ?? "", machine >= 0 ? machineLabel(machine + 1) : ""].join("\n").toLowerCase());
    }
    return by;
  }, [dex]);

  if (!dex?.moveInfo) return <p role="status" className="panel mx-auto max-w-xl p-6 text-center">This game's data doesn't have the move pages yet. Rebuild its map pack.</p>;
  const query = search.trim().toLowerCase();
  const pick = (loose: boolean) => Object.entries(dex.moves).filter(([number, move]) => (!only || only.moves.includes(Number(number))) && (!type || move[1] === type) && (!category || move[2] === category)
    && (!query || (loose ? fuzzyIncludes(words.get(number)!, query) : words.get(number)!.includes(query))));
  const exact = pick(false);
  const found = query && !exact.length ? pick(true) : exact;
  const order = () => {
    if (!sort) return found;
    const value = (number: string, move: Dex["moves"][string]): string | number | null => {
      switch (sort.key) {
        case "name": return move[0].toLowerCase();
        case "type": return move[1];
        case "category": return move[2];
        case "power": return move[3];
        case "accuracy": return move[4];
        case "pp": return move[5];
        default: return (dex.moveInfo?.[number]?.[0] ?? "").toLowerCase();
      }
    };
    // A move with no number (power or accuracy "—") goes last whichever way it is ordered.
    return [...found].sort(([a, one], [b, two]) => {
      const [x, y] = [value(a, one), value(b, two)];
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return (x < y ? -1 : x > y ? 1 : 0) * sort.direction;
    });
  };
  const shown = order();
  const types = Object.keys(TYPE_COLORS);

  return (
    <div className="space-y-3">
      <div className="panel space-y-1.5 px-2 py-1.5">
        <div className="flex items-center gap-2">
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search moves"
            placeholder="Name, type, kind, description, or a TM or HM number" className="min-w-0 flex-1 rounded-md border-2 border-ink bg-white px-2 py-0.5 text-ink" />
          <span className="w-32 shrink-0 whitespace-nowrap text-right tabular-nums text-muted">{shown.length} of {Object.keys(dex.moves).length}</span>
        </div>
        {/* One line, always: the type badges share the room left after the three kinds, and shrink with it. */}
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Type" className="flex min-w-0 flex-1 gap-0.5">
            {types.map((one) => (
              <button key={one} type="button" aria-pressed={type === one} onClick={() => setType(type === one ? null : one)}
                title={type === one ? `${one}: showing only this type. Click to show all.` : one}
                className={`flex min-w-0 max-w-14 flex-1 rounded-md border-2 p-px transition ${type === one ? "scale-110 border-ink bg-white shadow-[0_0_0_3px_#ffd23f,0_3px_0_#10182c66]" : type ? "border-transparent opacity-40 hover:opacity-100" : "border-transparent hover:border-line"}`}>
                <Type type={one} className="h-5 w-full min-w-0 object-contain" />
              </button>
            ))}
          </div>
          <span aria-hidden className="h-6 w-0.5 shrink-0 rounded-full bg-muted/40" />
          <div role="group" aria-label="Kind of move" className="flex shrink-0 gap-1">
            {CATEGORIES.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(category === id ? null : id)} title={label}
                className={`flex rounded-md border-2 p-px px-1 transition ${category === id ? "border-ink bg-white shadow-[0_0_0_3px_#ffd23f,0_3px_0_#10182c66]" : category ? "border-transparent opacity-40 hover:opacity-100" : "border-transparent hover:border-line"}`}>
                <CategoryIcon category={id} className="h-5 w-8" />
              </button>
            ))}
          </div>
        </div>
      </div>
      {only && (
        <p className="flex items-center gap-2 rounded-lg border-2 border-[#e0a800] bg-[#fff4cc] px-2 py-1 text-[#6b4d00]">
          <span className="min-w-0 flex-1 truncate">Showing only {only.title}</span>
          <Button className="py-0!" onClick={() => setOnly(null)}>Show all moves</Button>
        </p>
      )}
      {/* The headings are buttons: each orders the list by its column, going up, then down, then back to the game's order. */}
      <div role="row" className="flex items-center gap-2 rounded-lg bg-ink px-[calc(0.5rem+2px)] py-0.5 text-sm text-white max-sm:hidden">
        {([["name", "Move", COLUMNS.name, "justify-start"], ["type", "Type", COLUMNS.type, "justify-center"], ["category", "Kind", COLUMNS.category, "justify-center"],
          ["power", "Power", COLUMNS.power, "justify-end"], ["accuracy", "Accuracy", COLUMNS.accuracy, "justify-end"], ["pp", "PP", COLUMNS.pp, "justify-end"],
          ["description", "Description", "min-w-0 flex-1 max-md:hidden", "justify-start"]] as const).map(([key, label, width, align]) => (
          <button key={key} type="button" role="columnheader" onClick={() => cycle(key)} title={`Order by ${label.toLowerCase()}`}
            aria-sort={sort?.key === key ? (sort.direction === 1 ? "ascending" : "descending") : "none"}
            className={`${width} ${align} flex items-center gap-1 rounded px-0.5 hover:bg-white/15 ${sort?.key === key ? "bg-white/20" : ""}`}>
            <span className="truncate">{label}</span>
            {sort?.key === key && <span aria-hidden className="text-[0.6rem] leading-none text-[#ffd23f]">{sort.direction === 1 ? "▲" : "▼"}</span>}
          </button>
        ))}
      </div>
      <ul className="space-y-1">
        {shown.map(([number, move]) => <MoveRow key={number} number={number} move={move} text={dex.moveInfo?.[number]?.[0] ?? ""} onOpen={setOpen} />)}
        {!shown.length && <li className="text-muted">Nothing matches.</li>}
      </ul>
      {open !== null && <MoveSheet move={open} dex={dex} onClose={() => setOpen(null)} />}
    </div>
  );
}
