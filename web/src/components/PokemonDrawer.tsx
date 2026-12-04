import type { ReactNode } from "react";
import { STATS, natureText } from "../lib/pokemon";
import type { Pokemon } from "../types";
import { HpBar, ItemIcon, Name, Sprite } from "./PokemonVisuals";
import { TypeBadge } from "./TypeBadge";
import { Button, Dialog } from "./ui";

const MAX_IV = 31;
const MAX_STAT_EV = 252;
const MAX_TOTAL_EV = 510;

function Value({ value, max, color }: { value: number; max: number; color: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-7 text-right tabular-nums">{value}</span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
        <span className={`block h-full rounded-full ${color}`}
          style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
      </span>
    </div>
  );
}

function Stats({ mon }: { mon: Pokemon }) {
  if (!mon.ivs || !mon.evs) return null;
  const total = Object.values(mon.evs).reduce((sum, value) => sum + value, 0);
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-muted">
        <tr>
          <th className="w-24 pb-2 font-normal">Stat</th>
          <th className="pb-2 pr-4 font-normal">IV</th>
          <th className="pb-2 font-normal">EV</th>
        </tr>
      </thead>
      <tbody>
        {STATS.map(([key, label]) => {
          const raised = key === mon.nature_raises;
          const lowered = key === mon.nature_lowers;
          return (
            <tr key={key}>
              <th className={`py-1 text-left font-normal ${raised ? "text-red-300" : lowered ? "text-sky-300" : ""}`}>
                {label}{raised ? " ▲" : lowered ? " ▼" : ""}
              </th>
              <td className="py-1 pr-4"><Value value={mon.ivs![key]} max={MAX_IV} color="bg-accent" /></td>
              <td className="py-1"><Value value={mon.evs![key]} max={MAX_STAT_EV} color="bg-good" /></td>
            </tr>
          );
        })}
      </tbody>
      <tfoot className="text-xs text-muted">
        <tr>
          <td className="pt-2">EV total</td>
          <td />
          <td className="pt-2 tabular-nums">{total}/{MAX_TOTAL_EV}</td>
        </tr>
      </tfoot>
    </table>
  );
}

const whereabouts = (mon: Pokemon) =>
  mon.location === "party" ? `Party, slot ${mon.slot}`
    : mon.location === "box" ? `Box ${mon.box}, slot ${mon.slot}`
      : "Not found. These are the last details read.";

export function PokemonDrawer({ mon, onClose, children }: {
  mon: Pokemon;
  onClose: () => void;
  children?: ReactNode;
}) {
  const rows: [string, ReactNode][] = mon.is_egg
    ? [["Location", whereabouts(mon)], ["Received", mon.met_location]]
    : [
      ["Location", whereabouts(mon)],
      ["Nature", natureText(mon)],
      ["Ability", mon.ability],
      ["Held item", mon.held_item
        ? (
          <span className="flex items-center gap-1.5">
            <ItemIcon name={mon.held_item} held />
            {mon.held_item}
          </span>
        )
        : "None"],
      ["Met", `${mon.met_location}, Lv. ${mon.met_level}`],
      ...(mon.egg_location ? [["Egg from", mon.egg_location] as [string, ReactNode]] : []),
      ["Trainer", mon.original_trainer],
    ];

  return (
    <Dialog label={`${mon.nickname} details`} onClose={onClose} className="drawer overflow-y-auto">
      <div className="space-y-6 p-5">
        <div className="flex items-start gap-3">
          <Sprite mon={mon} className="size-24" animate />
          <div className="min-w-0 flex-1 space-y-1.5 pt-2">
            <h3 className="flex items-center gap-1.5 text-lg font-semibold"><Name mon={mon} /></h3>
            <p className="text-sm text-muted">
              {mon.is_egg ? "Not hatched yet" : `${mon.species} · Lv. ${mon.level}`}
            </p>
            {!mon.is_egg && (
              <p className="flex gap-1">{mon.types.map((t) => <TypeBadge key={t} type={t} />)}</p>
            )}
          </div>
          <Button variant="ghost" aria-label="Close" onClick={onClose}>✕</Button>
        </div>

        {mon.location === "party" && !mon.is_egg && mon.hp !== null && (
          <HpBar hp={mon.hp} max={mon.max_hp ?? 0} />
        )}

        {children}

        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        {!mon.is_egg && (
          <>
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Moves</h4>
              {mon.moves.length
                ? (
                  <ul className="grid grid-cols-2 gap-2 text-sm">
                    {mon.moves.map((move, index) => (
                      <li key={index} className="rounded-lg bg-raised px-3 py-2">{move}</li>
                    ))}
                  </ul>
                )
                : <p className="text-sm text-muted">None</p>}
            </section>
            <Stats mon={mon} />
          </>
        )}
      </div>
    </Dialog>
  );
}
