// Every trainer in the game with the Pokémon they carry, ticked off as you beat them.
// Who has been beaten comes from the game's own flags, read by the tracker.
import { useMemo, useState } from "react";
import { spriteUrl } from "../lib/sprites";
import { PARTNER } from "./data";
import { Icon } from "./icons";
import { type LoadedMap, type TrainerPack, useMapPack } from "./mapPack";
import { NavIcon } from "./NavIcon";
import { Chip, Choices, Heading, usePreview } from "./parts";
import { wildPicture } from "./wildMon";

type Row = TrainerPack["list"][number];
const FILTERS = [["all", "All"], ["open", "Remaining"], ["done", "Beaten"]] as const;
type Filter = (typeof FILTERS)[number][0];

const highest = (row: Row) => Math.max(...row[4].map((mon) => mon[1]));

function Loaded({ map }: { map: LoadedMap }) {
  const { state } = usePreview();
  const { pack } = map;
  const trainers = pack.trainers!;
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const readMine = state.players.mine.defeated;
  const mine = useMemo(() => new Set(readMine ?? []), [readMine]);
  const theirs = useMemo(() => new Set(state.players.theirs.defeated ?? []), [state.players.theirs.defeated]);
  const byNumber = useMemo(() => new Map(trainers.list.map((row) => [row[0], row])), [trainers]);
  const speciesName = (id: number) => pack.species[String(id)]?.[0] ?? `#${id}`;

  // Places run in the order the game's trainers get tougher, which is roughly how you'd meet them.
  const places = useMemo(() => {
    const groups = new Map<number, Row[]>();
    for (const row of trainers.list) groups.set(row[3], [...(groups.get(row[3]) ?? []), row]);
    return [...groups.entries()]
      .map(([place, rows]) => ({
        name: trainers.places[place],
        rows: rows.sort((a, b) => highest(a) - highest(b) || a[0] - b[0]),
        toughness: rows.reduce((sum, row) => sum + highest(row), 0) / rows.length,
      }))
      .sort((a, b) => a.toughness - b.toughness);
  }, [trainers]);

  const query = search.trim().toLowerCase();
  const matches = (row: Row) => {
    if (filter === "open" && mine.has(row[0])) return false;
    if (filter === "done" && !mine.has(row[0])) return false;
    if (!query) return true;
    return [row[2], trainers.classes[row[1]], trainers.places[row[3]], ...row[4].map((mon) => speciesName(mon[0]))]
      .some((text) => text.toLowerCase().includes(query));
  };

  const next = trainers.milestones.map((number) => byNumber.get(number)).find((row) => row && !mine.has(row[0]));
  const done = trainers.list.filter((row) => mine.has(row[0])).length;

  return (
    <div className="space-y-4">
      <Heading title="Trainers">
        <span className="on-color">{readMine ? `${done} of ${trainers.list.length} beaten` : ""}</span>
      </Heading>

      {!readMine && (
        <p role="status" className="panel p-3">
          Your game isn't sending trainer data yet. Replace the reader script in your tracker folder with the
          newest one from the setup page, run it again in DeSmuME, and the ticks will appear.
        </p>
      )}

      {next && (
        <section aria-label="Next key trainer" className="panel flex flex-wrap items-center gap-3 p-3">
          <NavIcon name="flag" className="size-8 shrink-0" />
          <p className="min-w-0 flex-1">
            <span className="block text-muted">Next key trainer</span>
            <span className="block">{trainers.classes[next[1]]} {next[2]} · {trainers.places[next[3]]}</span>
          </p>
          <p className="rounded-lg bg-warn-soft px-3 py-1 text-center">
            <span className="block text-muted">Level cap</span>
            <span className="block text-2xl">{highest(next)}</span>
          </p>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder="Find a trainer, place or Pokémon" aria-label="Search trainers"
          className="min-w-40 flex-1 rounded-md border-2 border-ink bg-white px-2 py-0.5 text-ink" />
        <Choices label="Show trainers" value={filter} onChange={setFilter} options={FILTERS} />
      </div>

      {places.map((place) => {
        const shown = place.rows.filter(matches);
        if (!shown.length) return null;
        const beaten = place.rows.filter((row) => mine.has(row[0])).length;
        return (
          <section key={place.name} className="panel overflow-hidden">
            <div className="nav-title flex items-center justify-between gap-2 px-3 py-1.5">
              <span>{place.name}</span>
              <span>{readMine ? `${beaten}/${place.rows.length}` : place.rows.length}</span>
            </div>
            <ul className="divide-y-2 divide-line">
              {shown.map((row) => {
                const beatenByMe = mine.has(row[0]);
                const big = trainers.milestones.includes(row[0]);
                return (
                  <li key={row[0]} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 ${big ? "bg-warn-soft" : ""} ${beatenByMe ? "opacity-70" : ""}`}>
                    <span aria-label={beatenByMe ? "Beaten" : "Not beaten"}
                      className={`grid size-6 shrink-0 place-items-center rounded-md border-2 border-ink ${beatenByMe ? "bg-soul text-white" : "bg-white"}`}>
                      {beatenByMe && <NavIcon name="tick" className="size-[18px]" />}
                    </span>
                    <span className="min-w-40 flex-1">
                      <span className="block truncate">{trainers.classes[row[1]]} {row[2]}</span>
                      {theirs.has(row[0]) && <span className="block text-muted">{PARTNER} beat them too</span>}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      {row[4].map((mon, index) => (
                        <span key={index} title={`${speciesName(mon[0])}, level ${mon[1]}`} className="flex items-center gap-0.5">
                          <img src={spriteUrl(wildPicture(mon[0]))} alt="" loading="lazy" className="sprite size-10" />
                          <span className="text-muted">Lv {mon[1]}</span>
                        </span>
                      ))}
                    </span>
                    {trainers.review?.[row[0]] && (
                      <Chip className="bg-warn-soft text-ink"><span title={trainers.review[row[0]]}>Check place</span></Chip>
                    )}
                    {big && <Chip className="bg-white text-ink"><Icon name="badge" className="size-4" />Key trainer</Chip>}
                  </li>
                );
              })}
            </ul>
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
    return <p role="status" className="panel mx-auto max-w-xl p-6 text-center">{problem ?? "Loading the trainers…"}</p>;
  }
  if (!map.pack.trainers?.list.length) {
    return <p role="status" className="panel mx-auto max-w-xl p-6 text-center">This game's map pack has no trainer data yet.</p>;
  }
  return <Loaded map={map} />;
}
