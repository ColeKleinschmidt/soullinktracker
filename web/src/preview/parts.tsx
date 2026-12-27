// Pieces used on more than one screen.
import { createContext, useContext, useLayoutEffect, useRef, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import type { Pokemon } from "../types";
import type { Settings } from "./settings";
import { bondFor, type Action, type BondMood, type State } from "./store";

/** What to show on a Pokémon's page besides the species itself: the set a trainer uses, or one you own. */
export interface SpeciesFocus {
  species: number;
  /** A trainer's Pokémon of this species: its level, moves, item and ability (numbers from the game). */
  set?: { level: number; moves: number[]; item: number; ability: number; nature?: number };
  /** One of your or your partner's Pokémon of this species. */
  mon?: Pokemon;
}

export interface Preview {
  state: State;
  dispatch: (action: Action) => void;
  /** Whether Pokémon may move. */
  motion: boolean;
  settings: Settings;
  openBond: (id: string) => void;
  /** Shows a place on the encounter map, picking out a pair if given. */
  openArea: (place: string, bond?: string) => void;
  /** Opens the Trainers screen on one trainer. */
  openTrainer: (number: number) => void;
  /** Shows the map searching for an item, so every place it lies, is given or is held by a wild Pokémon is picked out. */
  openItem: (name: string) => void;
  /** Opens a Pokémon's page: its stats, moves, evolutions and where it is found, in this game. */
  openSpecies: (focus: SpeciesFocus) => void;
  /** Opens the Moves tab showing only these moves (the one-hit KO moves, the draining moves), under a title that says why. */
  openMoves: (title: string, moves: number[]) => void;
  /** Opens one move's page as a window over whatever screen is showing, so a run of moves can be looked at without leaving it. */
  openMove: (move: number) => void;
  /** The same for an item's page: what it does and costs, where it is sold and found, who holds it, what evolves with it. */
  openItemPage: (item: number) => void;
  /** A shop's stock (by its number in the pack's `shops`), as a window over the screen. */
  openShop: (shop: number) => void;
  /** Opens the Items tab showing only these items (the one a Pokémon holds), under a title that says why. */
  openItems: (title: string, items: number[]) => void;
  /** Opens free linking, optionally with one Pokémon already chosen. */
  openLinker: (key?: string) => void;
}

export const PreviewContext = createContext<Preview | null>(null);
export const usePreview = () => useContext(PreviewContext)!;

/** The square arrow button the games use to turn between boxes. */
export function PixelArrow({ direction, label, onClick }: {
  direction: "left" | "right";
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="pixel-arrow">
      <svg viewBox="0 0 6 11" shapeRendering="crispEdges" aria-hidden
        className={`h-[22px] w-3 ${direction === "left" ? "-scale-x-100" : ""}`}>
        <path d="M0 0h1v1h1v1h1v1h1v1h1v1h1v1H5v1H4v1H3v1H2v1H1v1H0Z" fill="currentColor" />
      </svg>
    </button>
  );
}

export function Pokeball({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={`shrink-0 ${className}`}>
      <circle cx="16" cy="16" r="14" fill="#fff" />
      <path d="M2 16a14 14 0 0 1 28 0Z" fill="#e8453c" />
      <circle cx="16" cy="16" r="14" fill="none" stroke="#1c2947" strokeWidth="3" />
      <path d="M2 16h28" stroke="#1c2947" strokeWidth="3" />
      <circle cx="16" cy="16" r="4.500" fill="#fff" stroke="#1c2947" strokeWidth="3" />
    </svg>
  );
}

const BUTTONS = {
  primary: "border-2 border-ink bg-accent text-white shadow-[0_3px_0_#1c2947] hover:brightness-110 active:translate-y-0.5 active:shadow-none",
  soft: "border-2 border-ink bg-white text-ink shadow-[0_3px_0_#1c2947] hover:bg-raised active:translate-y-0.5 active:shadow-none",
  quiet: "border-2 border-transparent text-muted hover:bg-raised hover:text-ink",
};

export function Button({ variant = "soft", className = "", ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTONS }) {
  return (
    <button type="button" {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-1.5 transition disabled:cursor-default disabled:opacity-45 ${BUTTONS[variant]} ${className}`} />
  );
}

/** A row of choices where exactly one is on. */
export function Choices<Id extends string>({ label, value, options, onChange, icons, hints, full = false, tight = false, compact = false, disabled = [] }: {
  label: string;
  value: Id;
  options: readonly (readonly [Id, string])[];
  onChange: (id: Id) => void;
  /** A small picture for each choice. */
  icons?: Partial<Record<Id, ReactNode>>;
  /** What a choice is called when its text is only a number: shown when the pointer rests on it. */
  hints?: Partial<Record<Id, string>>;
  /** Stretch across the whole row, every choice the same width. */
  full?: boolean;
  /** Choices that don't apply right now: shown, but greyed out. */
  disabled?: readonly Id[];
  /** Snugger buttons, for a crowded bar. */
  tight?: boolean;
  /** Snugger still, for a long row of short choices. */
  compact?: boolean;
}) {
  // Left and right move to the next choice, the way a row of radio buttons does.
  function step(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const usable = options.filter(([id]) => !disabled.includes(id));
    const at = usable.findIndex(([id]) => id === value);
    const next = usable[Math.max(0, Math.min(usable.length - 1, at + (event.key === "ArrowRight" ? 1 : -1)))];
    if (!next || next[0] === value) return;
    event.preventDefault();
    onChange(next[0]);
    event.currentTarget.querySelectorAll("button")[options.findIndex(([id]) => id === next[0])]?.focus();
  }
  // A row stretched across its container must never run out of it (Route 210's seven kinds of item did, in the panel beside the map): if its choices are
  // wider than the row, it is made snugger a step at a time (`.choices[data-squeeze]` in preview.css: less padding, less room round the picture, a smaller
  // number, and as a last resort a second line), measured again whenever the row, or what is in it, changes size. The steps are set on the element itself and
  // measured at once, so there is no frame drawn with the row too wide.
  const row = useRef<HTMLDivElement>(null);
  const sign = options.map(([id, text]) => `${id}:${text}`).join("|");
  useLayoutEffect(() => {
    const box = row.current;
    if (!full || !box) return;
    const fit = () => {
      for (let step = 0; step <= 3; step++) {
        box.dataset.squeeze = String(step);
        if (box.scrollWidth <= box.clientWidth + 1) break;
      }
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(box);
    for (const child of Array.from(box.children)) watcher.observe(child);
    // The pixel font arrives after the first draw and changes every width.
    void document.fonts?.ready.then(fit);
    return () => watcher.disconnect();
  }, [full, sign]);
  return (
    <div ref={row} role="group" aria-label={label} onKeyDown={step}
      className={`flex max-w-full gap-1 rounded-lg border-2 border-ink bg-white p-0.5 ${full ? "choices w-full" : "w-fit flex-wrap"}`}>
      {options.map(([id, text]) => {
        const off = disabled.includes(id);
        return (
          <button key={id} type="button" aria-pressed={value === id} disabled={off} onClick={() => onChange(id)} title={hints?.[id]}
            className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md ${compact ? "px-0.5" : tight ? "px-1.5" : "px-2.5"} py-0.5 ${full ? "flex-1" : ""} ${
              off ? "cursor-not-allowed opacity-40" : value === id ? "bg-ink text-white" : "text-muted hover:bg-raised"}`}>
            {icons?.[id]}
            {text}
          </button>
        );
      })}
    </div>
  );
}

export function PetName({ mon, className = "" }: { mon: Pokemon; className?: string }) {
  return (
    <span className={`flex min-w-0 items-center gap-1 font-display ${className}`}>
      <span className="truncate">{mon.nickname}</span>
      {mon.is_shiny && <span title="Shiny" className="text-[#ffc93c] [text-shadow:0_1px_0_#1c2947]">★</span>}
    </span>
  );
}

export function Gender({ mon }: { mon: Pokemon }) {
  if (mon.is_egg || (mon.gender !== "male" && mon.gender !== "female")) return null;
  const male = mon.gender === "male";
  return (
    <span title={male ? "Male" : "Female"} aria-label={male ? "male" : "female"}
      className={`shrink-0 [text-shadow:1px_1px_0_#fff,-1px_-1px_0_#fff,1px_-1px_0_#fff,-1px_1px_0_#fff] ${male ? "text-[#1d5fd6]" : "text-[#d6347a]"}`}>
      {male ? "♂" : "♀"}
    </span>
  );
}

/** Where a linked Pokémon waits when it is not in the party, for its partner's slot: "Box 3", or "Traded" (given to the other player, back if it is traded back). */
export const waitingText = (mon: Pokemon) => (mon.location === "traded" ? "Traded" : `Box ${mon.box}`);

/** The same in words, for a screen reader: "waiting in Box 3", or "traded to you" / "traded to your partner". */
export const waitingWords = (mon: Pokemon) =>
  mon.location === "traded" ? (mon.key.startsWith("theirs:") ? "traded to you" : "traded to your partner") : `waiting in Box ${mon.box}`;

export const placeText = (mon: Pokemon) =>
  mon.location === "party" ? "In party"
    : mon.location === "box" ? `PC · Box ${mon.box}` : mon.location === "traded" ? (mon.key.startsWith("theirs:") ? "Traded to you" : "Traded to your partner") : "Not in the party or PC";

/** The HP bar of the games: a square dark frame, an orange "HP" and a two-tone
    fill that turns yellow, then red. Every HP bar in the preview is this one. */
export function HpMeter({ ratio, className = "" }: { ratio: number; className?: string }) {
  const level = ratio > 0.5 ? "hp-high" : ratio > 0.2 ? "hp-middle" : "hp-low";
  return (
    <span aria-hidden className={`hp-frame ${className}`}>
      <span className="hp-tag">HP</span>
      <span className="hp-track">
        <span className={`hp-fill ${level}`} style={{ width: `${Math.round(ratio * 100)}%` }} />
      </span>
    </span>
  );
}

function HpBar({ hp, max }: { hp: number; max: number }) {
  return (
    <div className="flex items-center gap-2">
      <HpMeter ratio={max ? hp / max : 0} className="flex-1" />
      <span className="tabular-nums text-muted">{hp}/{max} HP</span>
    </div>
  );
}

/** A party Pokémon's HP. One in the PC is shown full: the game doesn't store HP
    there, and a Pokémon comes out at full health. */
export function Health({ mon }: { mon: Pokemon }) {
  const { state } = usePreview();
  if (bondFor(state, mon.key)?.fallen) {
    return <span className="on-color block rounded bg-bad text-center">KO</span>;
  }
  if (mon.hp !== null) return <HpBar hp={mon.hp} max={mon.max_hp ?? 0} />;
  return mon.full_hp ? <HpBar hp={mon.full_hp} max={mon.full_hp} /> : null;
}

export const MOODS: Record<BondMood, { label: string; chip: string }> = {
  together: { label: "Both in party", chip: "bg-soul-soft text-soul" },
  apart: { label: "Split", chip: "bg-warn-soft text-warn" },
  resting: { label: "In PC", chip: "bg-raised text-muted" },
  fallen: { label: "Fallen", chip: "bg-bad-soft text-bad" },
};

export function Chip({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 ${className}`}>
      {children}
    </span>
  );
}

/** A screen's title. It sits on the backdrop, outside any window. */
export function Heading({ title, hint, children }: {
  title: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1">
        <h2 className="plate text-xl!">{title}</h2>
        {hint && <p className="on-color">{hint}</p>}
      </div>
      {children}
    </div>
  );
}
