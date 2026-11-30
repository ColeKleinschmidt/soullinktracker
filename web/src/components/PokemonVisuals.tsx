// Pieces shown both on a Pokémon's card and in its details.
import { useState } from "react";
import { TYPE_COLORS, spriteUrl } from "../lib/pokemon";
import type { Pokemon } from "../types";

export function Sprite({ mon, className = "size-20" }: { mon: Pokemon; className?: string }) {
  const url = spriteUrl(mon);
  // Remembers which picture failed, so a new one (after evolving) is still tried.
  const [failed, setFailed] = useState<string | null>(null);
  const tint = mon.is_egg ? "#8f9174" : TYPE_COLORS[mon.types[0]];
  return (
    <span className={`grid shrink-0 place-items-center rounded-xl ${className}`}
      style={{ background: `radial-gradient(circle, ${tint}40, transparent 72%)` }}>
      {failed !== url && (
        <img src={url} alt="" loading="lazy" className="sprite size-full"
          onError={() => setFailed(url)} />
      )}
    </span>
  );
}

export function Name({ mon }: { mon: Pokemon }) {
  const symbol = mon.gender === "male" ? "♂" : mon.gender === "female" ? "♀" : null;
  return (
    <>
      <span className="truncate">{mon.nickname}</span>
      {symbol && !mon.is_egg && (
        <span title={mon.gender === "male" ? "Male" : "Female"}
          className={mon.gender === "male" ? "text-sky-400" : "text-pink-400"}>
          {symbol}
        </span>
      )}
      {mon.is_shiny && !mon.is_egg && <span title="Shiny" className="text-amber-300">★</span>}
    </>
  );
}

export function HpBar({ hp, max }: { hp: number; max: number }) {
  const ratio = max ? hp / max : 0;
  const color = ratio > 0.5 ? "bg-good" : ratio > 0.2 ? "bg-warn" : "bg-bad";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
        <div className={`h-full rounded-full transition-[width] ${color}`}
          style={{ width: `${Math.round(ratio * 100)}%` }} />
      </div>
      <span className="text-xs tabular-nums text-muted">{hp}/{max} HP</span>
    </div>
  );
}
