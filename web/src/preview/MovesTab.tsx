// The Moves tab: every move of the game, found by name, type, kind or what it says; a move opens a page with its numbers,
// the TM or HM that teaches it, and every Pokémon that learns it. All from the game's own data, so a ROM hack's moves show as they are.
import { useMemo, useState } from "react";
import { fuzzyIncludes } from "./fuzzy";
import { type Dex, type LoadedMap } from "./mapPack";
import { machineLabel } from "./MoveSheet";
import { Button, usePreview } from "./parts";
import { CategoryIcon, Type } from "./summary";
import { TYPE_COLORS } from "./typeColors";

const CATEGORIES = [["physical", "Physical"], ["special", "Special"], ["status", "Status"]] as const;

/** The widths of the columns, shared by the heading bar and the rows so they line up. */
const COLUMNS = { name: "w-40 shrink-0 max-sm:w-32", type: "w-[4.5rem] shrink-0", category: "w-[4.5rem] shrink-0", power: "w-[4.5rem] shrink-0", accuracy: "w-[6.5rem] shrink-0", pp: "w-10 shrink-0" };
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

export function MovesTab({ map, only: asked }: { map: LoadedMap; /** Show just these moves, for the reason in the title (an ability named them). */ only: { title: string; moves: number[] } | null }) {
  const dex = map.pack.dex;
  const { openMove } = usePreview();
  const [only, setOnly] = useState(asked);
  const [search, setSearch] = useState("");
  const [type, setType] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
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
        {shown.map(([number, move]) => <MoveRow key={number} number={number} move={move} text={dex.moveInfo?.[number]?.[0] ?? ""} onOpen={openMove} />)}
        {!shown.length && <li className="text-muted">Nothing matches.</li>}
      </ul>
    </div>
  );
}
