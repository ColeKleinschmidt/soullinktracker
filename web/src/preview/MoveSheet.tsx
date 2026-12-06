// A move's page, as a window over whatever screen asked for it: its numbers, the TM or HM that teaches it, and every Pokémon that learns it.
// It opens from the Moves tab and from any Pokémon's moves (the PC, a hover pop-up, a Pokémon's page), so clicking several moves in a row
// never takes you away from where you were.
import { useMemo, useState } from "react";
import { Dialog } from "../components/ui";
import { ItemIcon } from "../components/PokemonVisuals";
import { spriteUrl } from "../lib/sprites";
import { Icon } from "./icons";
import { type Dex, type MapPack, useMapPack } from "./mapPack";
import { WhereBlocks, useWhere } from "./ItemWhere";
import { itemLook, itemWords } from "./mapItems";
import { Button, usePreview } from "./parts";
import { rootOf } from "./Pokedex";
import { CategoryIcon, Type } from "./summary";
import { TYPE_COLORS } from "./typeColors";
import { wildPicture } from "./wildMon";

/** A machine's label: TM01 to TM92, then HM01 to HM08. */
export const machineLabel = (machine: number) => machine <= 92 ? `TM${String(machine).padStart(2, "0")}` : `HM${String(machine - 92).padStart(2, "0")}`;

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

type LearnKey = "number" | "name" | "level" | "machine" | "egg";

/** Every Pokémon that learns a move, one row each: its level, whether a TM or HM teaches it, whether it is an egg move. A heading
    orders the rows by its column (up, then down, then back to the first order: by level, then TM or HM, then egg only). */
function LearnerTable({ dex, found, type, onPick }: { dex: Dex; found: ReturnType<typeof learners>; type: string; onPick: (id: number) => void }) {
  const [sort, setSort] = useState<{ key: LearnKey; direction: 1 | -1 } | null>(null);
  const rows = useMemo(() => {
    const by = new Map<number, { id: number; name: string; level: number | null; machine: boolean; egg: boolean }>();
    const row = (id: number) => {
      let one = by.get(id);
      if (!one) { one = { id, name: dex.species[String(id)]?.name ?? `#${id}`, level: null, machine: false, egg: false }; by.set(id, one); }
      return one;
    };
    for (const [id, level] of found.level) row(id).level = level;
    for (const id of found.machine) row(id).machine = true;
    for (const id of found.egg) row(id).egg = true;
    return [...by.values()];
  }, [dex, found]);
  const shown = useMemo(() => {
    const first = (one: (typeof rows)[number]) => one.level !== null ? 0 : one.machine ? 1 : 2;
    if (!sort) return [...rows].sort((a, b) => first(a) - first(b) || (a.level ?? 0) - (b.level ?? 0) || a.id - b.id);
    const value = (one: (typeof rows)[number]): string | number | null =>
      sort.key === "number" ? one.id : sort.key === "name" ? one.name : sort.key === "level" ? one.level : sort.key === "machine" ? (one.machine ? 0 : null) : one.egg ? 0 : null;
    // Pokémon with nothing in the column go last, whichever way it is ordered.
    return [...rows].sort((a, b) => {
      const [x, y] = [value(a), value(b)];
      if (x === null || y === null) return x === y ? a.id - b.id : x === null ? 1 : -1;
      return (x < y ? -1 : x > y ? 1 : a.id - b.id) * (x === y ? 1 : sort.direction);
    });
  }, [rows, sort]);
  const cycle = (key: LearnKey) => setSort(sort?.key !== key ? { key, direction: 1 } : sort.direction === 1 ? { key, direction: -1 } : null);
  const disc = `${found.machines.some((machine) => machine > 92) ? "hm" : "tm"}-${type.toLowerCase()}`;
  const machines = found.machines.map(machineLabel).join(", ");
  const columns = [["name", "Pokémon", "text-left"], ["level", "Level up", "text-right"], ["machine", "TM or HM", "text-left"], ["egg", "Egg move", "text-left"]] as const;
  return (
    <section className="space-y-1.5">
      <h3 className="section-bar">Learned by <span className="text-muted">{rows.length}</span></h3>
      <div className="overflow-hidden rounded-xl border-2 border-line bg-white">
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="bg-ink text-sm text-white">
              {columns.map(([key, label, align]) => (
                <th key={key} scope="col" aria-sort={sort?.key === key ? (sort.direction === 1 ? "ascending" : "descending") : "none"}
                  className={`${key === "name" ? "w-[45%]" : key === "level" ? "w-[18%]" : "w-[20%]"} ${align} px-0 py-0.5 font-normal`}>
                  <button type="button" onClick={() => cycle(key)} title={`Order by ${label.toLowerCase()}`}
                    className={`flex w-full items-center gap-1 px-2 hover:bg-white/15 ${align === "text-right" ? "justify-end" : "justify-start"} ${sort?.key === key ? "bg-white/20" : ""}`}>
                    <span className="truncate">{label}</span>
                    {sort?.key === key && <span aria-hidden className="text-[0.6rem] leading-none text-[#ffd23f]">{sort.direction === 1 ? "▲" : "▼"}</span>}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((one) => (
              <tr key={one.id} onClick={() => onPick(one.id)} className="cursor-pointer border-t border-line odd:bg-white even:bg-raised/60 hover:bg-[#fff4cc]">
                <td className="py-0.5 pl-1 pr-2">
                  <button type="button" onClick={(event) => { event.stopPropagation(); onPick(one.id); }} title={`${one.name}: open its page`} className="flex w-full min-w-0 items-center gap-1 text-left">
                    <img src={spriteUrl(wildPicture(one.id))} alt="" loading="lazy" className="sprite size-8 shrink-0" />
                    <span className="min-w-0 truncate">{one.name}</span>
                  </button>
                </td>
                <td className="px-2 text-right tabular-nums">{one.level !== null ? `Lv ${one.level}` : <span className="text-muted">—</span>}</td>
                <td className="px-2">{one.machine
                  ? <span className="flex items-center gap-1"><ItemIcon name={disc} className="size-5 shrink-0" /><span className="truncate">{machines}</span></span>
                  : <span className="text-muted">—</span>}</td>
                <td className="px-2">{one.egg ? "Egg move" : <span className="text-muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {found.egg.length > 0 && <p className="text-sm text-muted">Egg moves are listed for the first Pokémon of a family; the ones it evolves into get them too.</p>}
    </section>
  );
}

/** A machine's item number: TM1 to TM92 are items 328 to 419, HM1 to HM8 are items 420 to 427. */
const machineItem = (machine: number) => machine <= 92 ? 327 + machine : 420 + (machine - 93);

/** At the top of a TM or HM's move: a button to the map, if the machine is sold or lies anywhere on it. */
function MachineLink({ pack, machine, onClose }: { pack: MapPack; machine: number; onClose: () => void }) {
  const { openItem } = usePreview();
  const item = machineItem(machine);
  const where = useWhere(pack, item);
  if (!where.lying.length && !where.shops.length) return null;
  const search = pack.dex!.items[String(item)] ?? machineLabel(machine);
  return <Button variant="primary" className="py-0!" onClick={() => { onClose(); openItem(itemWords(search)); }}><Icon name="map" />Show {machineLabel(machine)} on the map</Button>;
}

/** Where to get the machine: its shops and places, as on the item's own page. */
function MachineWhere({ pack, machine, onClose }: { pack: MapPack; machine: number; onClose: () => void }) {
  const item = machineItem(machine);
  const where = useWhere(pack, item);
  return where.lying.length || where.shops.length
    ? <div className="space-y-4"><WhereBlocks search={pack.dex!.items[String(item)] ?? itemLook(pack, item).name} where={where} onClose={onClose} /></div>
    : <p className="text-muted">{machineLabel(machine)} is not sold in a shop or lying on the map: it is a gift or a prize.</p>;
}

export function MoveSheet({ move, dex, pack, onClose }: { move: number; dex: Dex; pack: MapPack; onClose: () => void }) {
  const { openSpecies } = usePreview();
  const one = dex.moves[String(move)];
  const info = dex.moveInfo?.[String(move)];
  const found = useMemo(() => learners(dex, move), [dex, move]);
  if (!one) return null;
  const [name, type, category, power, accuracy, pp] = one;
  const open = (id: number) => { onClose(); openSpecies({ species: id }); };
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
          {found.machines.length > 0 && (
            <div className="flex flex-wrap gap-2">{found.machines.map((machine) => <MachineLink key={machine} pack={pack} machine={machine} onClose={onClose} />)}</div>
          )}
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
          {found.machines.map((machine) => <MachineWhere key={machine} pack={pack} machine={machine} onClose={onClose} />)}
          {found.level.length || found.machine.length || found.egg.length
            ? <LearnerTable dex={dex} found={found} type={type} onPick={open} />
            : <p className="text-muted">No Pokémon learns this move in this game.</p>}
        </div>
      </div>
    </Dialog>
  );
}

/** The open move's window: waits for the game's data, then shows the move. */
export function MoveModal({ move, onClose }: { move: number; onClose: () => void }) {
  const { state } = usePreview();
  const { map } = useMapPack(state.game);
  const dex = map?.pack.dex;
  return dex && map ? <MoveSheet move={move} dex={dex} pack={map.pack} onClose={onClose} /> : null;
}
