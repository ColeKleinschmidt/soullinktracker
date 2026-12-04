import { memo, useState } from "react";
import { isFainted } from "../lib/pokemon";
import type { Pokemon } from "../types";
import { HpBar, ItemIcon, Name, Sprite } from "./PokemonVisuals";
import { TypeBadge } from "./TypeBadge";

interface Props {
  mon: Pokemon;
  onSelect: (key: string) => void;
  /** Who this one is linked to, if anyone. */
  linked?: string;
}

// Memoized: a PC can hold hundreds of these.
export const PokemonCard = memo(function PokemonCard({ mon, onSelect, linked }: Props) {
  const fainted = isFainted(mon);
  const flag = fainted ? "Fainted" : mon.status;
  const [pointedAt, setPointedAt] = useState(false);
  return (
    <button type="button" onClick={() => onSelect(mon.key)}
      onPointerEnter={() => setPointedAt(true)} onPointerLeave={() => setPointedAt(false)}
      onFocus={() => setPointedAt(true)} onBlur={() => setPointedAt(false)}
      className={`flex w-full flex-col gap-2 rounded-2xl border bg-surface p-3 text-left transition hover:-translate-y-0.5 hover:border-accent/60 hover:bg-raised [content-visibility:auto] [contain-intrinsic-size:auto_8.5rem] ${fainted ? "border-bad/60" : "border-line"}`}>
      <span className="flex items-center gap-3">
        <span className="relative">
          <span className={`block ${fainted ? "grayscale" : ""}`}>
            <Sprite mon={mon} animate={!fainted && (mon.location === "party" || pointedAt)} />
          </span>
          {mon.held_item && !mon.is_egg && (
            <span className="absolute -bottom-1 -right-1 rounded-full border border-line bg-surface p-0.5">
              <ItemIcon name={mon.held_item} held />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1 space-y-1">
          <span className="flex items-center gap-1.5 font-semibold"><Name mon={mon} /></span>
          <span className="block truncate text-xs text-muted">
            {mon.is_egg ? "Not hatched yet" : `${mon.species} · Lv. ${mon.level}`}
          </span>
          {!mon.is_egg && (
            <span className="flex flex-wrap gap-1">
              {mon.types.map((type) => <TypeBadge key={type} type={type} />)}
            </span>
          )}
          <span className="block truncate text-xs text-muted">{mon.met_location}</span>
        </span>
      </span>
      {mon.location === "party" && !mon.is_egg && mon.hp !== null && (
        <HpBar hp={mon.hp} max={mon.max_hp ?? 0} />
      )}
      {flag && <span className="text-xs font-semibold text-bad">{flag}</span>}
      {linked && (
        <span className="block w-full truncate rounded-lg bg-accent/15 px-2 py-1 text-xs">
          <span className="text-muted">Linked with</span> {linked}
        </span>
      )}
    </button>
  );
});
