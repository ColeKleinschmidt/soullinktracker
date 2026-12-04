// A Pokémon's page, from the game's own data: stats, types, abilities, moves, TMs, evolutions and where it is found.
// It replaces looking a Pokémon up in a wiki, and it is right for ROM hacks, because it reads the game, not vanilla.
import { useMemo, useState, type ReactNode } from "react";
import { Dialog } from "../components/ui";
import { ItemIcon } from "../components/PokemonVisuals";
import { spriteUrl } from "../lib/sprites";
import { Icon } from "./icons";
import { type AreaTable, type Dex, type DexSpecies, type LoadedMap, type MapPack, useMapPack } from "./mapPack";
import { Button, Chip, type SpeciesFocus, usePreview } from "./parts";
import { CategoryIcon, Type } from "./summary";
import { TYPE_COLORS } from "./typeColors";
import { wildPicture } from "./wildMon";

const STAT_NAMES = ["HP", "Attack", "Defense", "Speed", "Sp. Atk", "Sp. Def"];
/** The order wikis and the games' summary screens list them in. */
const STAT_ORDER = [0, 1, 2, 4, 5, 3];

const barColor = (value: number) => value >= 130 ? "#2fb8a6" : value >= 100 ? "#5fc04a" : value >= 80 ? "#e0c320" : value >= 50 ? "#f09a30" : "#e2584f";

function genderText(gender: number) {
  if (gender === 255) return "No gender";
  if (gender === 0) return "Always male";
  if (gender === 254) return "Always female";
  const female = ((gender + 1) / 256) * 100;
  return `${(100 - female).toFixed(1)}% male, ${female.toFixed(1)}% female`;
}

/** What an evolution takes, in words. */
export function evolutionText(dex: Dex, method: number, param: number): string {
  const item = dex.items[String(param)] ?? `item ${param}`;
  const level = `Level ${param}`;
  const texts: Record<number, string> = {
    1: "High friendship", 2: "High friendship, in the day", 3: "High friendship, at night", 4: level,
    5: "Trade", 6: `Trade holding ${item}`, 7: `Use ${item}`, 8: `${level}, Attack higher than Defense`,
    9: `${level}, Attack equal to Defense`, 10: `${level}, Defense higher than Attack`, 11: `${level} (one of two, by personality)`,
    12: `${level} (the other, by personality)`, 13: `${level} (with a spare Poké Ball a Shedinja appears)`, 14: `${level}, with a spare Poké Ball and room`,
    15: "High beauty", 16: `Use ${item} on a male`, 17: `Use ${item} on a female`, 18: `Level up holding ${item}, in the day`,
    19: `Level up holding ${item}, at night`, 20: `Level up knowing ${dex.moves[String(param)]?.[0] ?? `move ${param}`}`,
    21: `Level up with ${dex.species[String(param)]?.name ?? `#${param}`} in the party`, 22: `${level}, male`, 23: `${level}, female`,
    24: "Level up near a magnetic field", 25: "Level up near the Moss Rock", 26: "Level up near the Ice Rock",
  };
  return texts[method] ?? `Method ${method}`;
}

interface Place { area: number; name: string; method: string; low: number; high: number; chance: number }

/** Every place a species can be met in the wild, by area and way, from the map pack. */
export function wherePokemon(pack: MapPack, species: number): Place[] {
  const found: Place[] = [];
  const add = (area: { id: number; name: string }, method: string, rows: [number, number, number, number][]) => {
    const mine = rows.filter((row) => row[0] === species);
    if (!mine.length) return;
    const low = Math.min(...mine.map((row) => row[1]));
    const high = Math.max(...mine.map((row) => row[2]));
    const chance = Math.max(...mine.map((row) => row[3]));
    const same = found.find((one) => one.area === area.id && one.method === method);
    if (same) {
      same.low = Math.min(same.low, low); same.high = Math.max(same.high, high); same.chance = Math.max(same.chance, chance);
    } else found.push({ area: area.id, name: area.name, method, low, high, chance });
  };
  for (const area of pack.areas) {
    for (const table of area.tables as AreaTable[]) {
      if (table.grass) {
        const times = (["morning", "day", "night"] as const).filter((time) => table.grass![time].some((row) => row[0] === species));
        const rows = times.flatMap((time) => table.grass![time]);
        add(area, times.length === 3 || times.length === 0 ? "Grass" : `Grass (${times.join(", ")})`, rows);
        add(area, "Swarm", table.grass.swarm);
        add(area, "Poké Radar", table.grass.radar);
      }
      add(area, "Surfing", table.surf?.rows ?? []);
      add(area, "Old Rod", table.oldRod?.rows ?? []);
      add(area, "Good Rod", table.goodRod?.rows ?? []);
      add(area, "Super Rod", table.superRod?.rows ?? []);
    }
    for (const one of area.special ?? []) {
      if (one.species === species) {
        found.push({ area: area.id, name: area.name, method: one.kind === "Honey tree" ? "Honey tree" : one.kind, low: one.low, high: one.high, chance: 0 });
      }
    }
  }
  return found;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="section-bar">{title}</h3>
      {children}
    </section>
  );
}

function MoveRow({ dex, move, lead }: { dex: Dex; move: number; lead?: ReactNode }) {
  const one = dex.moves[String(move)];
  if (!one) return null;
  const [name, type, category, power, accuracy, pp] = one;
  return (
    <li className="flex items-center gap-2 rounded-lg border-2 border-line bg-white px-1.5 py-0.5">
      {lead !== undefined && <span className="w-12 shrink-0 text-center text-muted">{lead}</span>}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <Type type={type} className="h-4 w-12 shrink-0" />
      <CategoryIcon category={category} className="h-4 w-6 shrink-0" />
      <span className="w-10 shrink-0 text-right tabular-nums" title="Power">{power ?? "—"}</span>
      <span className="w-10 shrink-0 text-right tabular-nums text-muted" title="Accuracy">{accuracy ?? "—"}</span>
      <span className="w-8 shrink-0 text-right tabular-nums text-muted" title="PP">{pp}</span>
    </li>
  );
}

const MOVE_HEAD = (
  <p className="flex items-center gap-2 px-1.5 text-muted">
    <span className="w-12 shrink-0 text-center">Lv</span><span className="flex-1">Move</span>
    <span className="w-12 text-center">Type</span><span className="w-6" />
    <span className="w-10 text-right">Pow</span><span className="w-10 text-right">Acc</span><span className="w-8 text-right">PP</span>
  </p>
);

export function SpeciesSheet({ focus, onClose }: { focus: SpeciesFocus; onClose: () => void }) {
  const { state, openArea, openSpecies } = usePreview();
  const { map } = useMapPack(state.game);
  const pack = map?.pack;
  const dex = pack?.dex;
  const one: DexSpecies | undefined = dex?.species[String(focus.species)];
  const places = useMemo(() => (pack ? wherePokemon(pack, focus.species) : []), [pack, focus.species]);
  const evolvesFrom = useMemo(() => dex ? Object.entries(dex.species).flatMap(([number, other]) =>
    other.evolves.filter((step) => step[2] === focus.species).map((step) => ({ from: Number(number), step }))) : [], [dex, focus.species]);
  const [tab, setTab] = useState<"level" | "machines">("level");

  const body = !pack ? <p className="p-6 text-center">Loading…</p>
    : !dex || !one ? <p className="p-6 text-center">This game's data doesn't have the Pokémon pages yet. Rebuild its map pack.</p>
    : (
      <div className="space-y-4 p-4">
        <div className="flex items-start gap-4 max-sm:flex-col">
          <div className="flex shrink-0 flex-col items-center gap-1 self-center rounded-2xl bg-[radial-gradient(circle_at_50%_40%,#ffffff,#dfe7f2)] p-3">
            <img src={spriteUrl(wildPicture(focus.species))} alt="" className="sprite size-32" />
            <p className="text-muted">#{String(focus.species).padStart(3, "0")}</p>
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-4xl">{one.name}</h2>
              <span className="flex gap-1">{one.types.map((type) => <Type key={type} type={type} />)}</span>
            </div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
              <dt className="text-muted">Abilities</dt>
              <dd>{one.abilities.map((number) => dex.abilities[String(number)] ?? `#${number}`).join(" · ") || "—"}</dd>
              <dt className="text-muted">Gender</dt><dd>{genderText(one.gender)}</dd>
              <dt className="text-muted">Growth</dt><dd>{one.growth}</dd>
              <dt className="text-muted">Egg groups</dt><dd>{one.eggs.join(" · ") || "—"}</dd>
              <dt className="text-muted">Catch rate</dt><dd>{one.catch}</dd>
              <dt className="text-muted">Base exp</dt><dd>{one.exp}</dd>
              <dt className="text-muted">Friendship</dt><dd>{one.friendship}</dd>
              <dt className="text-muted">Gives</dt>
              <dd>{one.yield.map((amount, index) => amount ? `+${amount} ${STAT_NAMES[index]}` : "").filter(Boolean).join(", ") || "—"}</dd>
              <dt className="text-muted">Holds</dt>
              <dd className="flex flex-wrap items-center gap-2">
                {one.items.filter(Boolean).length
                  ? [...new Set(one.items.filter(Boolean))].map((item) => (
                    <span key={item} className="flex items-center gap-1"><ItemIcon name={dex.items[String(item)] ?? ""} className="size-5" held />{dex.items[String(item)]}</span>))
                  : "—"}
              </dd>
            </dl>
          </div>
        </div>

        {focus.set && (
          <Section title="Used here">
            <p className="rounded-xl border-2 border-[#e0a800] bg-warn-soft p-2">
              Level {focus.set.level}
              {focus.set.item ? ` · holding ${dex.items[String(focus.set.item)] ?? "an item"}` : ""}
              {focus.set.ability ? ` · ${dex.abilities[String(focus.set.ability)] ?? ""}` : ""}
            </p>
            {focus.set.moves.filter(Boolean).length > 0 && (
              <ul className="space-y-1">{focus.set.moves.filter(Boolean).map((move) => <MoveRow key={move} dex={dex} move={move} />)}</ul>
            )}
          </Section>
        )}

        {focus.mon && (
          <Section title="Yours">
            <p className="rounded-xl border-2 border-soul bg-soul-soft p-2">
              {focus.mon.nickname} · Lv {focus.mon.level} · {focus.mon.nature} · {focus.mon.ability}
              {focus.mon.held_item ? ` · holding ${focus.mon.held_item}` : ""}
            </p>
          </Section>
        )}

        <Section title="Base stats">
          <ul className="space-y-1">
            {STAT_ORDER.map((index) => (
              <li key={index} className="grid grid-cols-[5.5rem_2.5rem_minmax(0,1fr)] items-center gap-2">
                <span className="text-muted">{STAT_NAMES[index]}</span>
                <span className="text-right tabular-nums">{one.stats[index]}</span>
                <span className="h-3 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, (one.stats[index] / 200) * 100)}%`, background: barColor(one.stats[index]) }} /></span>
              </li>
            ))}
            <li className="grid grid-cols-[5.5rem_2.5rem_minmax(0,1fr)] items-center gap-2">
              <span>Total</span><span className="text-right tabular-nums">{one.stats.reduce((sum, value) => sum + value, 0)}</span><span />
            </li>
          </ul>
        </Section>

        <Section title="Evolution">
          <ul className="space-y-1">
            {evolvesFrom.map(({ from, step }) => (
              <li key={`from-${from}`}><button type="button" className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-2 py-1 text-left hover:border-ink"
                onClick={() => openSpecies({ species: from })}>
                <img src={spriteUrl(wildPicture(from))} alt="" className="sprite size-10" />
                <span>Evolves from <b>{dex.species[String(from)]?.name}</b></span><span className="text-muted">{evolutionText(dex, step[0], step[1])}</span>
              </button></li>
            ))}
            {one.evolves.map(([method, param, target]) => (
              <li key={`to-${target}-${method}`}><button type="button" className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-2 py-1 text-left hover:border-ink"
                onClick={() => openSpecies({ species: target })}>
                <img src={spriteUrl(wildPicture(target))} alt="" className="sprite size-10" />
                <span>Evolves into <b>{dex.species[String(target)]?.name}</b></span><span className="text-muted">{evolutionText(dex, method, param)}</span>
              </button></li>
            ))}
            {!evolvesFrom.length && !one.evolves.length && <li className="text-muted">Does not evolve.</li>}
          </ul>
        </Section>

        <Section title="Moves">
          <div role="group" aria-label="Kind of move" className="flex w-fit gap-1 rounded-lg border-2 border-ink bg-white p-0.5">
            {([["level", "Level up"], ["machines", "TMs and HMs"]] as const).map(([id, text]) => (
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
                className={`rounded-md px-2.5 py-0.5 ${tab === id ? "bg-ink text-white" : "text-muted hover:bg-raised"}`}>{text}</button>
            ))}
          </div>
          {MOVE_HEAD}
          <ul className="space-y-1">
            {tab === "level"
              ? one.learns.map(([level, move], index) => <MoveRow key={`${level}-${move}-${index}`} dex={dex} move={move} lead={level} />)
              : one.machines.map((machine) => (
                <MoveRow key={machine} dex={dex} move={dex.machines[machine - 1]} lead={machine <= 92 ? `TM${String(machine).padStart(2, "0")}` : `HM${String(machine - 92).padStart(2, "0")}`} />))}
            {tab === "machines" && !one.machines.length && <li className="text-muted">Learns no TMs or HMs.</li>}
          </ul>
        </Section>

        <Section title="Where to find it">
          {places.length ? (
            <ul className="space-y-1">
              {places.map((place, index) => (
                <li key={`${place.area}-${place.method}-${index}`}>
                  <button type="button" onClick={() => { onClose(); openArea(place.name); }}
                    className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-2 py-1 text-left hover:border-ink">
                    <span className="min-w-0 flex-1 truncate">{place.name}</span>
                    <Chip className="bg-raised text-muted">{place.method}</Chip>
                    <span className="w-20 shrink-0 text-right tabular-nums text-muted">Lv {place.low === place.high ? place.low : `${place.low}–${place.high}`}</span>
                    <span className="w-12 shrink-0 text-right tabular-nums">{place.chance ? `${place.chance}%` : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted">Not found in the wild in this game: it comes from evolving, a gift, a trade or an event.</p>}
        </Section>
      </div>
    );

  return (
    <Dialog label={one?.name ?? "Pokémon"} onClose={onClose}
      className="w-[min(58rem,calc(100vw-1.5rem))] max-w-none rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="max-h-[calc(100vh-2rem)] overflow-y-auto">
        <div className="sticky top-0 z-10 flex justify-end bg-surface/95 px-3 pt-2">
          <Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button>
        </div>
        {body}
      </div>
    </Dialog>
  );
}

/** The Pokémon tab: every Pokémon of the game, found by name, number, type, ability, move or place. */
export function PokemonTab({ map }: { map: LoadedMap }) {
  const { openSpecies } = usePreview();
  const dex = map.pack.dex;
  const [search, setSearch] = useState("");
  const [type, setType] = useState<string | null>(null);

  // Where each one is found, so a place name finds them too.
  const found = useMemo(() => {
    const by = new Map<string, string>();
    if (!dex) return by;
    for (const number of Object.keys(dex.species)) by.set(number, wherePokemon(map.pack, Number(number)).map((place) => place.name).join("\n").toLowerCase());
    return by;
  }, [map.pack, dex]);
  const words = useMemo(() => {
    const by = new Map<string, string>();
    if (!dex) return by;
    for (const [number, one] of Object.entries(dex.species)) {
      by.set(number, [
        one.name, `#${number}`, number, ...one.types, ...one.abilities.map((a) => dex.abilities[String(a)] ?? ""),
        ...one.learns.map(([, move]) => dex.moves[String(move)]?.[0] ?? ""), ...one.machines.map((m) => dex.moves[String(dex.machines[m - 1])]?.[0] ?? ""),
      ].join("\n").toLowerCase());
    }
    return by;
  }, [dex]);

  if (!dex) return <p role="status" className="panel mx-auto max-w-xl p-6 text-center">This game's data doesn't have the Pokémon pages yet. Rebuild its map pack.</p>;
  const query = search.trim().toLowerCase();
  const shown = Object.entries(dex.species).filter(([number, one]) =>
    (!type || one.types.includes(type)) && (!query || words.get(number)!.includes(query) || found.get(number)!.includes(query)));
  const types = Object.keys(TYPE_COLORS);

  return (
    <div className="space-y-3">
      <div className="panel flex flex-wrap items-center gap-2 p-2">
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search Pokémon"
          placeholder="Name, number, type, ability, move or place" className="min-w-52 flex-1 rounded-md border-2 border-ink bg-white px-2 py-0.5 text-ink" />
        <div role="group" aria-label="Type" className="flex flex-wrap gap-1">
          {types.map((one) => (
            <button key={one} type="button" aria-pressed={type === one} onClick={() => setType(type === one ? null : one)}
              className={`rounded-md border-2 p-0.5 ${type === one ? "border-ink bg-ink" : "border-transparent hover:border-line"}`}>
              <Type type={one} className="h-5 w-12" />
            </button>
          ))}
        </div>
        <span className="text-muted">{shown.length} of {Object.keys(dex.species).length}</span>
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
        {shown.map(([number, one]) => (
          <li key={number} style={{ contentVisibility: "auto", containIntrinsicSize: "auto 9rem" }}>
            <button type="button" onClick={() => openSpecies({ species: Number(number) })}
              className="panel flex w-full flex-col items-center gap-0.5 p-2 text-center hover:border-ink">
              <img src={spriteUrl(wildPicture(Number(number)))} alt="" loading="lazy" className="sprite size-20" />
              <span className="text-muted">#{number.padStart(3, "0")}</span>
              <span className="w-full truncate text-lg leading-tight">{one.name}</span>
              <span className="flex gap-1">{one.types.map((kind) => <Type key={kind} type={kind} className="h-4 w-12" />)}</span>
              <span className="text-muted">{one.stats.reduce((sum, value) => sum + value, 0)} total</span>
            </button>
          </li>
        ))}
        {!shown.length && <li className="col-span-full text-muted">Nothing matches.</li>}
      </ul>
    </div>
  );
}

/** The tab, once the map pack has loaded. */
export function Pokemon() {
  const { state } = usePreview();
  const { map, problem } = useMapPack(state.game);
  if (!map) return <p role="status" className="panel mx-auto max-w-xl p-6 text-center">{problem ?? "Loading the Pokémon…"}</p>;
  return <PokemonTab map={map} />;
}
