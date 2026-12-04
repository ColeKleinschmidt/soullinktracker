// Pieces shown both on a Pokémon's card and in its details.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { TYPE_COLORS } from "../lib/pokemon";
import { animatedSize, animatedUrl, itemUrl, spriteUrl } from "../lib/sprites";
import type { Pokemon } from "../types";

/** The animation, drawn over the still sprite once it has fully arrived. */
function Animation({ url, onPlaying }: {
  url: string;
  /** Must not change between renders. */
  onPlaying: (url: string | null) => void;
}) {
  const [size, setSize] = useState<CSSProperties | null>(null);
  const ref = useRef<HTMLImageElement>(null);
  const start = useCallback((image: HTMLImageElement) => {
    setSize(animatedSize(image.naturalWidth, image.naturalHeight));
    onPlaying(url);
  }, [url, onPlaying]);
  useEffect(() => {
    // A cached animation can load before this runs, and React may run effects
    // twice, so check again here rather than relying on onLoad alone.
    const image = ref.current;
    if (image?.complete && image.naturalWidth) start(image);
    // Bring the still sprite back when the animation is taken away.
    return () => onPlaying(null);
  }, [start, onPlaying]);
  return (
    <img ref={ref} src={url} alt="" loading="lazy"
      className={`sprite absolute inset-0 m-auto ${size ? "" : "opacity-0"}`}
      style={size ?? undefined}
      onLoad={(event) => start(event.currentTarget)}
      // The still sprite stays if this can't be loaded.
      onError={() => onPlaying(null)} />
  );
}

export function Sprite({ mon, className = "size-20", animate = false }: {
  mon: Pokemon;
  className?: string;
  animate?: boolean;
}) {
  const still = spriteUrl(mon);
  const reducedMotion = useReducedMotion();
  const moving = animate && !reducedMotion ? animatedUrl(mon) : null;
  // Both remember which picture, so a new one (after evolving) is still tried.
  const [failed, setFailed] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const tint = mon.is_egg ? "#8f9174" : TYPE_COLORS[mon.types[0]];
  return (
    <span className={`relative grid shrink-0 place-items-center rounded-xl ${className}`}
      style={{ background: `radial-gradient(circle, ${tint}40, transparent 72%)` }}>
      {failed !== still && (
        <img src={still} alt="" loading="lazy"
          className={`sprite size-full ${moving && playing === moving ? "invisible" : ""}`}
          onError={() => setFailed(still)} />
      )}
      {moving && <Animation key={moving} url={moving} onPlaying={setPlaying} />}
    </span>
  );
}

/** A held item's picture. A plain dot stands in if there isn't one. */
/** An item's picture. `held` says it is a Pokémon's held item; anywhere else it is just the item. */
export function ItemIcon({ name, className = "size-6", held = false }: { name: string; className?: string; held?: boolean }) {
  const url = itemUrl(name);
  const [failed, setFailed] = useState<string | null>(null);
  const label = held ? `Holding ${name}` : name;
  return (
    <span title={label} className={`grid shrink-0 place-items-center ${className}`}>
      {failed === url
        ? <span role="img" aria-label={label} className="size-2.5 rounded-full bg-warn" />
        : <img src={url} alt={label} loading="lazy" className="sprite size-full object-contain"
            onError={() => setFailed(url)} />}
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
