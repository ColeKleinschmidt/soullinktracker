// Every trainer in the game with the Pokémon they carry, ticked off as you beat them.
// Who has been beaten comes from the game's own flags, read by the tracker.
import { useMemo, useState } from "react";
import { itemUrl, spriteUrl } from "../lib/sprites";
import { PARTNER } from "./data";
import { Icon } from "./icons";
import { type LoadedMap, type TrainerMon, type TrainerPack, pictureUrl, useMapPack } from "./mapPack";
import { NavIcon } from "./NavIcon";
import { Chip, Choices, Heading, usePreview } from "./parts";
import { wildPicture } from "./wildMon";

type Row = TrainerPack["list"][number];
const FILTERS = [["all", "All"], ["open", "Remaining"], ["done", "Beaten"]] as const;
type Filter = (typeof FILTERS)[number][0];

const highest = (row: Row) => Math.max(...row[4].map((mon) => mon[1]));

/** One of a trainer's Pokémon, laid out like a team sheet: picture, name and level, then what it holds and knows. */
function MonCard({ mon, pack, shown }: { mon: TrainerMon; pack: LoadedMap["pack"]; shown: boolean }) {
  const names = pack.trainers!.names;
  const [species, level, moves, item, ability] = mon;
  if (!shown) {
    return (
      <div className="grid min-w-24 flex-1 place-items-center gap-1 rounded-lg border-2 border-line bg-raised p-2 text-center">
        <span className="grid size-16 place-items-center text-3xl text-muted">?</span>
      </div>
    );
  }
  const itemName = item ? names?.items[String(item)] : undefined;
  const abilityName = ability ? names?.abilities[String(ability)] : undefined;
  const known = moves.filter(Boolean);
  return (
    <div className="flex min-w-36 flex-1 flex-col overflow-hidden rounded-lg border-2 border-line bg-white">
      <div className="grid place-items-center bg-raised py-1">
        <img src={spriteUrl(wildPicture(species))} alt="" loading="lazy" className="sprite size-16" />
      </div>
      <p className="flex items-center justify-between gap-2 border-y-2 border-line bg-raised px-2 py-0.5">
        <span className="truncate">{pack.species[String(species)]?.[0] ?? `#${species}`}</span>
        <span className="shrink-0 text-muted">Lv {level}</span>
      </p>
      <dl className="space-y-0.5 px-2 py-1">
        <div className="flex items-center gap-1.5">
          <dt className="w-12 shrink-0 text-muted">Item</dt>
          <dd className="flex min-w-0 items-center gap-1">
            {itemName ? <><img src={itemUrl(itemName)} alt="" className="sprite size-5 shrink-0" /><span className="truncate">{itemName}</span></> : <span className="text-muted">None</span>}
          </dd>
        </div>
        {abilityName && (
          <div className="flex items-center gap-1.5">
            <dt className="w-12 shrink-0 text-muted">Ability</dt>
            <dd className="truncate">{abilityName}</dd>
          </div>
        )}
      </dl>
      <ul aria-label="Moves" className="mt-auto divide-y divide-line border-t-2 border-line">
        {[0, 1, 2, 3].map((index) => {
          const name = known[index] ? names?.moves[String(known[index])] : undefined;
          return <li key={index} className="truncate px-2 py-0.5 text-center">{name ?? <span className="text-muted">·</span>}</li>;
        })}
      </ul>
    </div>
  );
}

function Loaded({ map }: { map: LoadedMap }) {
  const { state, settings } = usePreview();
  const { pack } = map;
  const trainers = pack.trainers!;
  const teams = settings.showTrainerTeams;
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
    // With the teams hidden, searching must not give them away.
    return [row[2], trainers.classes[row[1]], trainers.places[row[3]], ...(teams ? row[4].map((mon) => speciesName(mon[0])) : [])]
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
          placeholder={teams ? "Find a trainer, place or Pokémon" : "Find a trainer or place"} aria-label="Search trainers"
          className="min-w-40 flex-1 rounded-md border-2 border-ink bg-white px-2 py-0.5 text-ink" />
        <Choices label="Show trainers" value={filter} onChange={setFilter} options={FILTERS} />
      </div>

      {places.map((place) => {
        const shown = place.rows.filter(matches);
        if (!shown.length) return null;
        const beaten = place.rows.filter((row) => mine.has(row[0])).length;
        return (
          <section key={place.name} className="space-y-2">
            <div className="nav-title flex items-center justify-between gap-2 rounded-xl px-3 py-1.5">
              <span>{place.name}</span>
              <span>{readMine ? `${beaten}/${place.rows.length}` : place.rows.length}</span>
            </div>
            {shown.map((row) => {
              const beatenByMe = mine.has(row[0]);
              const big = trainers.milestones.includes(row[0]);
              const classId = trainers.classIds?.[row[1]];
              return (
                <article key={row[0]} className={`overflow-hidden rounded-xl border-2 ${big ? "border-ink" : "border-line"} bg-white ${beatenByMe ? "opacity-75" : ""}`}>
                  <header className={`flex flex-wrap items-center gap-2 border-b-2 px-3 py-1.5 ${big ? "border-ink bg-warn-soft" : "border-line bg-raised"}`}>
                    <span aria-label={beatenByMe ? "Beaten" : "Not beaten"}
                      className={`grid size-6 shrink-0 place-items-center rounded-md border-2 border-ink ${beatenByMe ? "bg-soul text-white" : "bg-white"}`}>
                      {beatenByMe && <NavIcon name="tick" className="size-[18px]" />}
                    </span>
                    <h3 className="min-w-0 flex-1 truncate text-lg">{trainers.classes[row[1]]} {row[2]}</h3>
                    {theirs.has(row[0]) && <span className="text-muted">{PARTNER} beat them too</span>}
                    {trainers.review?.[row[0]] && <Chip className="bg-warn-soft text-ink"><span title={trainers.review[row[0]]}>Check place</span></Chip>}
                    {big && <Chip className="bg-white text-ink"><Icon name="badge" className="size-4" />Key trainer</Chip>}
                  </header>
                  <div className="flex gap-3 p-2 max-sm:flex-col">
                    <div className="grid w-28 shrink-0 place-items-center rounded-lg bg-raised p-2 max-sm:w-full">
                      {classId !== undefined
                        ? <img src={pictureUrl(pack, `trainers/${classId}.png`)} alt="" loading="lazy" className="sprite max-h-28 w-auto" />
                        : <span className="text-3xl text-muted">?</span>}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap gap-2">
                        {row[4].map((mon, index) => <MonCard key={index} mon={mon} pack={pack} shown={teams} />)}
                      </div>
                      {!teams && <p className="text-muted">{row[4].length} Pokémon · highest level {highest(row)}</p>}
                    </div>
                  </div>
                </article>
              );
            })}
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
