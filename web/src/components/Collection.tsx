import { useCallback, useMemo, useState } from "react";
import { TYPE_COLORS, bySlot, matches } from "../lib/pokemon";
import type { Pokemon } from "../types";
import { PokemonCard } from "./PokemonCard";
import { PokemonDrawer } from "./PokemonDrawer";

const PARTY_SLOTS = 6;
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3";

type Tab = "party" | "box" | "missing";

function Empty({ children }: { children: string }) {
  return (
    <p className="rounded-2xl border border-dashed border-line py-12 text-center text-sm text-muted">
      {children}
    </p>
  );
}

function Grid({ mons, onSelect }: { mons: Pokemon[]; onSelect: (key: string) => void }) {
  return (
    <div className={GRID}>
      {mons.map((mon) => <PokemonCard key={mon.key} mon={mon} onSelect={onSelect} />)}
    </div>
  );
}

export function Collection({ pokemon }: { pokemon: Pokemon[] }) {
  const [tab, setTab] = useState<Tab>("party");
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [box, setBox] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const select = useCallback((key: string) => setSelected(key), []);

  const groups = useMemo(() => {
    const sorted = [...pokemon].sort(bySlot);
    return {
      party: sorted.filter((mon) => mon.location === "party"),
      box: sorted.filter((mon) => mon.location === "box"),
      missing: sorted.filter((mon) => mon.location === "missing"),
    };
  }, [pokemon]);

  const filtering = search.trim() !== "" || type !== "";
  // The tab disappears when nothing is missing any more.
  const active: Tab = tab === "missing" && !groups.missing.length ? "party" : tab;
  const shown = groups[active].filter((mon) => matches(mon, search, type));
  // Looked up each time, so open details stay up to date.
  const detail = pokemon.find((mon) => mon.key === selected);

  const tabs: [Tab, string, string | number][] = [
    ["party", "Party", `${groups.party.length}/${PARTY_SLOTS}`],
    ["box", "PC", groups.box.length],
    ...(groups.missing.length
      ? [["missing", "Not found", groups.missing.length] as [Tab, string, number]] : []),
  ];

  const boxes = [...new Set(groups.box.map((mon) => mon.box!))];
  const activeBox = box !== null && boxes.includes(box) ? box : null;

  function boxView() {
    // Searching looks through every box.
    const visible = filtering || activeBox === null
      ? shown : shown.filter((mon) => mon.box === activeBox);
    const numbers = [...new Set(visible.map((mon) => mon.box!))];
    return (
      <div className="space-y-4">
        {!filtering && boxes.length > 1 && (
          <div className="flex flex-wrap gap-1.5" aria-label="Choose a box">
            {[null, ...boxes].map((number) => (
              <button key={number ?? "all"} type="button" onClick={() => setBox(number)}
                aria-pressed={activeBox === number}
                className={`rounded-full border px-3 py-1 text-xs ${activeBox === number ? "border-accent bg-accent/20" : "border-line text-muted hover:text-slate-100"}`}>
                {number === null ? "All boxes" : `Box ${number}`}
              </button>
            ))}
          </div>
        )}
        {numbers.map((number) => (
          <section key={number}>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
              Box {number}
            </h4>
            <Grid mons={visible.filter((mon) => mon.box === number)} onSelect={select} />
          </section>
        ))}
      </div>
    );
  }

  let body;
  if (!shown.length) {
    body = <Empty>{filtering ? "No matches." : active === "box"
      ? "Your PC is empty." : "No party yet. Connect your game to see it here."}</Empty>;
  } else if (active === "box") {
    body = boxView();
  } else {
    body = (
      <div className="space-y-3">
        {active === "missing" && (
          <p className="text-sm text-muted">
            Seen earlier but not in your party or PC now. Details are the last ones read. This
            doesn't mean they fainted.
          </p>
        )}
        <Grid mons={shown} onSelect={select} />
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div role="tablist" aria-label="Your Pokémon" className="flex gap-1">
          {tabs.map(([id, label, count]) => (
            <button key={id} type="button" role="tab" aria-selected={active === id}
              onClick={() => setTab(id)}
              className={`rounded-lg px-3.5 py-2 text-sm font-medium ${active === id ? "bg-raised" : "text-muted hover:text-slate-100"}`}>
              {label} <span className="ml-1 text-xs tabular-nums text-muted">{count}</span>
            </button>
          ))}
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, species or area" aria-label="Search"
            className="min-w-0 flex-1 sm:w-64" />
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Filter by type">
            <option value="">All types</option>
            {Object.keys(TYPE_COLORS).map((name) => <option key={name}>{name}</option>)}
          </select>
        </div>
      </div>
      <div role="tabpanel">{body}</div>
      {detail && <PokemonDrawer mon={detail} onClose={() => setSelected(null)} />}
    </section>
  );
}
