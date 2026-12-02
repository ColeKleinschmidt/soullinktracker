// The pieces of the Trainers screen: a trainer's Pokémon laid out as a team sheet.
import { Sprite } from "../components/PokemonVisuals";
import { itemUrl } from "../lib/sprites";
import { type LoadedMap, type TrainerMon } from "./mapPack";
import { CategoryIcon, Squeeze, Type } from "./summary";
import { TYPE_COLORS, typeFill } from "./typeColors";
import { wildPicture } from "./wildMon";

type Pack = LoadedMap["pack"];

/** A soft wash of the Pokémon's type colours, for the top of its card. */
function wash(types: string[]) {
  const first = TYPE_COLORS[types[0]] ?? "#8da2c8";
  const second = TYPE_COLORS[types[1] ?? types[0]] ?? first;
  return `linear-gradient(160deg, color-mix(in srgb, ${first} 55%, white), color-mix(in srgb, ${second} 40%, white))`;
}

/** One of a trainer's Pokémon: picture, name, types and level, what it holds, and what it knows. */
function MonCard({ mon, pack, shown, large, animate }: { mon: TrainerMon; pack: Pack; shown: boolean; large: boolean; animate: boolean }) {
  const names = pack.trainers!.names;
  const [species, level, moves, item, ability] = mon;
  const frame = "flex min-w-0 flex-col overflow-hidden rounded-xl border-2";
  if (!shown) {
    return (
      <div className={`${frame} border-line bg-raised`}>
        <div className="grid h-28 place-items-center text-5xl text-muted">?</div>
        <p className="border-t-2 border-line px-2 py-1 text-center text-muted">Hidden</p>
      </div>
    );
  }
  const [name, , types = []] = pack.species[String(species)] ?? [`#${species}`, -1];
  const itemName = item ? names?.items[String(item)] : undefined;
  const abilityName = ability ? names?.abilities[String(ability)] : undefined;
  const known = moves.filter(Boolean).slice(0, 4);
  return (
    <div className={`${frame} border-ink bg-white shadow-[0_3px_0_#1c294733]`}>
      <div className="relative grid place-items-center px-2 pb-1 pt-4" style={{ background: wash(types) }}>
        <span className="absolute left-2 top-1.5 rounded-md border-2 border-ink bg-white px-1.5 leading-5">Lv {level}</span>
        <span aria-hidden className={`absolute bottom-2 rounded-full bg-white/45 ${large ? "size-20" : "size-16"}`} />
        <Sprite mon={wildPicture(species)} animate={animate} className={`drop-shadow-[0_3px_0_rgba(16,24,44,0.25)] ${large ? "size-24" : "size-20"}`} />
      </div>
      <div className="space-y-1 border-y-2 border-ink bg-white px-2 py-1 text-center">
        <p className={`truncate ${large ? "text-xl" : "text-lg"} leading-tight`}>{name}</p>
        <p className="flex h-4 justify-center gap-1">{types.map((type) => <Type key={type} type={type} className="h-4 w-12" />)}</p>
      </div>
      <dl className="space-y-0.5 border-b-2 border-line px-2 py-1">
        <div className="flex h-5 items-center gap-1.5">
          <dt className="sr-only">Holds</dt>
          <dd className="flex min-w-0 items-center gap-1">
            {itemName
              ? <><img src={itemUrl(itemName)} alt="" className="sprite size-5 shrink-0" /><span className="truncate">{itemName}</span></>
              : <span className="text-muted/60">No item</span>}
          </dd>
        </div>
        {abilityName && (
          <div className="flex items-center gap-1.5">
            <dt className="shrink-0 text-muted">Ability</dt>
            <dd className="truncate">{abilityName}</dd>
          </div>
        )}
      </dl>
      <ul aria-label="Moves" className="mt-auto space-y-1 p-1.5">
        {[0, 1, 2, 3].map((index) => {
          const move = known[index] ? names?.moves[String(known[index])] : undefined;
          if (!move) return <li key={index} aria-hidden className="rounded-md border-2 border-dashed border-line text-center leading-7 text-muted">—</li>;
          return (
            <li key={index} title={`${move[0]}: ${move[1]}, ${move[2]}${move[3] ? `, power ${move[3]}` : ""}`}
              className="move-card on-color flex min-w-0 items-center gap-1 rounded-md border-2 border-ink/70 px-1 leading-7 shadow-[inset_0_2px_0_#ffffff55]"
              style={{ background: typeFill(move[1]) }}>
              <CategoryIcon category={move[2]} />
              <Squeeze>{move[0]}</Squeeze>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A trainer's whole team: always six places on one line, blank where they have fewer. */
export function Team({ mons, pack, shown, large = false, animate = false }: {
  mons: TrainerMon[]; pack: Pack; shown: boolean; large?: boolean; animate?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[52rem] grid-cols-6 gap-2">
        {Array.from({ length: 6 }, (_, index) => mons[index]
          ? <MonCard key={index} mon={mons[index]} pack={pack} shown={shown} large={large} animate={animate} />
          : <div key={index} aria-hidden className="min-h-40 rounded-xl border-[3px] border-dashed border-line" />)}
      </div>
    </div>
  );
}
