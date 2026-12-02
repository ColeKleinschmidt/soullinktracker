// The pieces of the Trainers screen: a trainer's Pokémon laid out as a team sheet.
import { Sprite } from "../components/PokemonVisuals";
import { itemUrl } from "../lib/sprites";
import { type LoadedMap, type TrainerMon } from "./mapPack";
import { Type } from "./summary";
import { TYPE_COLORS } from "./typeColors";
import { wildPicture } from "./wildMon";

type Pack = LoadedMap["pack"];

const CATEGORY: Record<string, string> = { physical: "Phys", special: "Spec", status: "Stat" };

/** A soft wash of the Pokémon's type colours, for the top of its card. */
function wash(types: string[]) {
  const first = TYPE_COLORS[types[0]] ?? "#8da2c8";
  const second = TYPE_COLORS[types[1] ?? types[0]] ?? first;
  return `linear-gradient(160deg, color-mix(in srgb, ${first} 55%, white), color-mix(in srgb, ${second} 40%, white))`;
}

/** One of a trainer's Pokémon: picture, name, types and level, what it holds, and what it knows. */
export function MonCard({ mon, pack, shown, large = false, animate = false }: { mon: TrainerMon; pack: Pack; shown: boolean; large?: boolean; animate?: boolean }) {
  const names = pack.trainers!.names;
  const [species, level, moves, item, ability] = mon;
  const width = large ? "min-w-48" : "min-w-44";
  if (!shown) {
    return (
      <div className={`${width} flex flex-1 flex-col overflow-hidden rounded-xl border-2 border-line bg-raised`}>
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
    <div className={`${width} flex flex-1 flex-col overflow-hidden rounded-xl border-2 border-ink bg-white shadow-[0_3px_0_#1c294733]`}>
      <div className="relative grid place-items-center px-2 pb-1 pt-4" style={{ background: wash(types) }}>
        <span className="absolute left-2 top-1.5 rounded-md border-2 border-ink bg-white px-1.5 leading-5">Lv {level}</span>
        <Sprite mon={wildPicture(species)} animate={animate} className={`drop-shadow-[0_3px_0_rgba(16,24,44,0.25)] ${large ? "size-24" : "size-20"}`} />
      </div>
      <div className="space-y-1 border-y-2 border-ink bg-white px-2 py-1 text-center">
        <p className={`truncate ${large ? "text-xl" : "text-lg"} leading-tight`}>{name}</p>
        <p className="flex justify-center gap-1">{types.map((type) => <Type key={type} type={type} className="h-4 w-12" />)}</p>
      </div>
      {(itemName || abilityName) && (
        <dl className="space-y-0.5 border-b-2 border-line px-2 py-1">
          {itemName && (
            <div className="flex items-center gap-1.5">
              <dt className="sr-only">Holds</dt>
              <dd className="flex min-w-0 items-center gap-1">
                <img src={itemUrl(itemName)} alt="" className="sprite size-5 shrink-0" /><span className="truncate">{itemName}</span>
              </dd>
            </div>
          )}
          {abilityName && (
            <div className="flex items-center gap-1.5">
              <dt className="shrink-0 text-muted">Ability</dt>
              <dd className="truncate">{abilityName}</dd>
            </div>
          )}
        </dl>
      )}
      <ul aria-label="Moves" className="mt-auto">
        {[0, 1, 2, 3].map((index) => {
          const move = known[index] ? names?.moves[String(known[index])] : undefined;
          return (
            <li key={index} title={move ? `${move[0]}: ${move[1]}, ${move[2]}${move[3] ? `, power ${move[3]}` : ""}` : undefined}
              className="flex items-center gap-1.5 overflow-hidden border-t border-line px-2 py-0.5 first:border-t-0"
              style={{ borderLeft: `5px solid ${move ? TYPE_COLORS[move[1]] ?? "#5b6f93" : "transparent"}` }}>
              {move ? (
                <>
                  <span className="min-w-0 flex-1 truncate">{move[0]}</span>
                  <span className="shrink-0 whitespace-nowrap rounded bg-raised px-1 text-xs leading-4 text-muted">{CATEGORY[move[2]] ?? ""}{move[3] ? ` ${move[3]}` : ""}</span>
                </>
              ) : <span className="flex-1 text-center text-xs text-muted/50">no move</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
