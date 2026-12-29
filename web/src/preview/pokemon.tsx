// A Pokémon with its held item, and the summary shown when you point at one.
import {
  useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ItemIcon } from "../components/PokemonVisuals";
import { animatedUrl, ownPicture, pictureName, spriteUrl } from "../lib/sprites";
import { FittedArt } from "./art";
import { appWidth } from "./emu";
import { gameProfile } from "./games";
import { STATS } from "../lib/pokemon";
import { TYPE_COLORS } from "./typeColors";
import type { Pokemon } from "../types";
import { PARTNER, ownerOf } from "./data";
import { Gender, Health, PetName, placeText, usePreview } from "./parts";
import { bondFor, isSolo } from "./store";
import { Moves, StatTable, Traits, Type } from "./summary";

/** How much of the box the drawing may reach from the middle: inside the ring. */
const REACH_IN_DISC = 0.42;
const SPRITE_SITE = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/";

export function PetSprite({ mon, className, animate, itemClass = "size-6", bare = false }: {
  mon: Pokemon;
  /** Sets the size. It must come out square. */
  className: string;
  animate?: boolean;
  itemClass?: string;
  /** Leaves the held item off. */
  bare?: boolean;
}) {
  const { settings } = usePreview();
  const [first, second = first] = mon.types;
  const { sprites: ownSprites } = gameProfile(usePreview().state.game);
  const still = settings.sprites === "platinum" && ownSprites && !mon.is_egg && !ownPicture(mon.species_id)
    ? `${SPRITE_SITE}${ownSprites}${mon.is_shiny ? "shiny/" : ""}${pictureName(mon.species_id, mon.form)}.png` : spriteUrl(mon);
  const moving = animate && settings.sprites === "animated" ? animatedUrl(mon) : null;
  return (
    <span className={`pet relative inline-grid shrink-0 ${className}`}
      style={{ "--tint": TYPE_COLORS[first], "--tint2": TYPE_COLORS[second] } as CSSProperties}>
      <span className="pet-art relative block size-full">
        {/* The still picture stands in if the moving one can't load. */}
        <FittedArt urls={moving ? [moving, still] : [still]} reach={REACH_IN_DISC} identity={`${mon.species_id}:${mon.form ?? 0}:${mon.is_shiny ? 1 : 0}:${mon.is_egg ? 1 : 0}`} />
      </span>
      {mon.held_item && settings.showItems && !bare && (
        // Kept inside the picture's box, so it never spills over a neighbor.
        <ItemIcon name={mon.held_item} held
          className={`pet-item absolute bottom-0 right-0 ${itemClass}`} />
      )}
    </span>
  );
}

/** A Pokémon the tracker knows, as a button that opens its page (with the player's own facts about it). Whatever it sits in (a card
    that does something else when clicked) is left alone. */
export function PetLink({ mon, className = "", children }: { mon: Pokemon; className?: string; children: ReactNode }) {
  const { openSpecies } = usePreview();
  return (
    <button type="button" title={`${mon.nickname}: open ${mon.species}'s page`} aria-label={`${mon.nickname}, open ${mon.species}'s page`}
      onClick={(event) => { event.stopPropagation(); openSpecies({ species: mon.species_id, mon }); }}
      onKeyDown={(event) => event.stopPropagation()}
      className={`min-w-0 hover:brightness-110 ${className}`}>
      {children}
    </button>
  );
}

function Summary({ mon }: { mon: Pokemon }) {
  const { state, motion } = usePreview();
  const solo = isSolo(state);
  const bond = bondFor(state, mon.key);
  const partner = bond && !solo ? state.mons[bond.mine === mon.key ? bond.theirs : bond.mine] : null;
  const color = TYPE_COLORS[mon.types[0]];
  return (
    <div className="panel overflow-hidden text-ink">
      <div className="flex items-center gap-3 border-b-[3px] border-ink px-3 py-2"
        style={{ background: `linear-gradient(115deg, ${color}, ${color}b0)` }}>
        <PetSprite mon={mon} className="size-24" itemClass="size-7" animate={motion} />
        <div className="on-color min-w-0 flex-1 space-y-1">
          <p className="flex items-center gap-2 text-3xl"><PetName mon={mon} /><Gender mon={mon} /></p>
          <p>{mon.species} · Lv {mon.level}</p>
          <p className="flex gap-1">{mon.types.map((type) => <Type key={type} type={type} />)}</p>
        </div>
        <div className="w-44 shrink-0 space-y-1.5 self-start">
          <p className="rounded-md bg-ink px-2 py-0.5 text-center text-white">
            {solo || ownerOf(mon.key) === "mine" ? "Yours" : `${PARTNER}'s`} · {mon.location === "party" ? "Party" : mon.location === "traded" ? placeText(mon) : `Box ${mon.box}`}
          </p>
          <div className="rounded-md bg-white px-2 py-1"><Health mon={mon} /></div>
        </div>
      </div>
      <div className="space-y-2 p-3">
        <div className="grid grid-cols-2 items-start gap-2">
          <Traits mon={mon} />
          <StatTable mon={mon} />
        </div>
        <Moves mon={mon} />
        <div className="grid grid-cols-2 gap-2">
          <p className="rounded-md bg-raised px-2 py-1">
            <span className="block text-muted">Met at Lv {mon.met_level}</span>
            {mon.met_location}
          </p>
          {partner ? (
            <div className="flex items-center gap-2 rounded-md bg-soul-soft px-2 py-1">
              <PetSprite mon={partner} className="size-11" itemClass="size-5" />
              <p className="min-w-0">
                <span className="block text-soul">{bond!.fallen ? "Fell with" : "Linked with"}</span>
                {partner.nickname} · {placeText(partner)}
              </p>
            </div>
          ) : solo ? (
            <p className={`flex items-center rounded-md px-2 ${bond?.fallen ? "bg-bad-soft text-bad" : "bg-raised text-muted"}`}>
              {bond?.fallen ? "Fallen" : "Still alive"}
            </p>
          ) : <p className="flex items-center rounded-md bg-raised px-2 text-muted">Not linked yet</p>}
        </div>
      </div>
    </div>
  );
}

const SHORT_STATS = ["HP", "Atk", "Def", "SpA", "SpD", "Spe"];

/** The essentials only, for the PC screen. */
function CompactSummary({ mon }: { mon: Pokemon }) {
  const { settings: { showIvs, showEvs, showFriendship } } = usePreview();
  const color = TYPE_COLORS[mon.types[0]];
  const tone = (key: string) =>
    key === mon.nature_raises ? "stat-up" : key === mon.nature_lowers ? "stat-down" : "";
  return (
    <div className="panel overflow-hidden text-ink">
      <div className="flex items-center gap-2 border-b-[3px] border-ink px-3 py-1.5"
        style={{ background: `linear-gradient(115deg, ${color}, ${color}b0)` }}>
        <PetSprite mon={mon} className="size-16" itemClass="size-5" />
        <div className="on-color min-w-0 flex-1">
          <p className="flex items-center gap-2"><PetName mon={mon} /><Gender mon={mon} /></p>
          <p className="truncate">{mon.species} · Lv {mon.level}</p>
          <p className="flex gap-1">{mon.types.map((type) => <Type key={type} type={type} />)}</p>
        </div>
      </div>
      <div className="space-y-1.5 p-2">
        <Health mon={mon} />
        <p className="flex flex-wrap justify-between gap-x-2"><span>{mon.ability}</span><span className="ml-auto text-right leading-tight">{mon.held_item ?? "No item"}</span></p>
        <p className="flex justify-between gap-2">
          <span>{mon.nature}</span>
          {mon.friendship != null && showFriendship && <span className="text-muted">Friendship {mon.friendship}</span>}
        </p>
        {mon.ivs && mon.evs && (showIvs || showEvs) && (
          <table className="w-full table-fixed overflow-hidden rounded-md border-2 border-line bg-white text-center">
            <thead>
              <tr className="bg-raised">
                <th><span className="sr-only">Value</span></th>
                {STATS.map(([key], i) => <th key={key} className={tone(key)}>{SHORT_STATS[i]}</th>)}
              </tr>
            </thead>
            <tbody>
              {([["IV", mon.ivs, showIvs], ["EV", mon.evs, showEvs]] as const).filter((row) => row[2]).map(([label, values]) => (
                <tr key={label}>
                  <th className="text-muted">{label}</th>
                  {STATS.map(([key]) => <td key={key} className="tabular-nums">{values[key]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Moves mon={mon} />
        <p className="truncate text-muted">{mon.met_location}, Lv {mon.met_level}</p>
      </div>
    </div>
  );
}

const WIDTH = 560;
const HOLD_AFTER_MS = 110;
const RING = 22;
// A circle nine pixels across, listed clockwise from the top.
const RING_PIXELS = [
  [4, 0], [5, 0], [6, 0], [7, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 6], [7, 7], [6, 8], [5, 8],
  [4, 8], [3, 8], [2, 8], [1, 7], [0, 6], [0, 5], [0, 4], [0, 3], [0, 2], [1, 1], [2, 0], [3, 0],
];
const COMPACT_WIDTH = 330;
const GAP = 8;
/** How far a pop-up sits from what it describes, leaving room for its pointer. */
const REACH = 16;
/** The pointer stays this far from a pop-up's corners. */
const CORNER = 28;

/**
 * Goes beside, below or above what's being pointed at, so it never covers it.
 * On a small screen it shrinks to fit whichever side has the most room.
 */
function Floating({ anchor, bounds, align, width, children }: {
  anchor: DOMRect;
  /** A frame the pop-up should stay outside of, beside it, if there's room. */
  bounds: DOMRect | null;
  align: "start" | "end";
  width: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });
  const [pointer, setPointer] = useState<{ side: string; at: number } | null>(null);
  useLayoutEffect(() => {
    const height = ref.current!.offsetHeight;
    const screen = { width: appWidth(), height: window.innerHeight };
    // Anything marked to stay visible, such as the PC screen's link bar, is
    // treated like the top of the screen.
    const clear = document.querySelector("[data-keep-clear]")?.getBoundingClientRect();
    const ceiling = clear && anchor.top >= clear.bottom ? Math.max(GAP, clear.bottom + GAP) : GAP;
    const full = { width: screen.width - 2 * GAP, height: screen.height - ceiling - GAP };
    const room = {
      right: { width: screen.width - anchor.right - REACH - GAP, height: full.height },
      left: { width: anchor.left - REACH - GAP, height: full.height },
      below: { width: full.width, height: screen.height - anchor.bottom - REACH - GAP },
      above: { width: full.width, height: anchor.top - REACH - ceiling },
    };
    if (bounds) {
      const outward = align === "start" ? "left" : "right";
      const margin = (outward === "left" ? bounds.left : screen.width - bounds.right) - REACH - GAP;
      const fitted = Math.min(1, margin / width, full.height / height);
      // Narrower than this it would be hard to read, so it takes the usual place.
      if (fitted >= 0.72) {
        const left = outward === "left" ? bounds.left - REACH - width * fitted : bounds.right + REACH;
        const middle = anchor.top + anchor.height / 2;
        const top = Math.max(GAP, Math.min(middle - (height * fitted) / 2, screen.height - height * fitted - GAP));
        setStyle({ left, top, transform: `scale(${fitted})` });
        setPointer({ side: outward, at: Math.max(CORNER, Math.min((middle - top) / fitted, height - CORNER)) });
        return;
      }
    }
    // Prefer pointing away from the middle of the screen.
    const order = align === "start"
      ? ["right", "left", "below", "above"] as const
      : ["left", "right", "below", "above"] as const;
    const scaleIn = (side: keyof typeof room) =>
      Math.max(0, Math.min(1, room[side].width / width, room[side].height / height));
    const side = order.reduce((best, next) => scaleIn(next) > scaleIn(best) ? next : best);
    const scale = scaleIn(side);
    const size = { width: width * scale, height: height * scale };
    const within = (value: number, length: number, limit: number, least = GAP) =>
      Math.max(least, Math.min(value, limit - length - GAP));
    const centred = anchor.top + anchor.height / 2 - size.height / 2;
    const lined = align === "start" ? anchor.left : anchor.right - size.width;
    const left = side === "right" ? anchor.right + REACH
      : side === "left" ? anchor.left - REACH - size.width
      : within(lined, size.width, screen.width);
    const top = side === "below" ? anchor.bottom + REACH
      : side === "above" ? anchor.top - REACH - size.height
      : within(centred, size.height, screen.height, ceiling);
    setStyle({ left, top, transform: `scale(${scale})` });
    // The pointer aims at the middle of the Pokémon, from whichever edge faces it.
    const sideways = side === "left" || side === "right";
    const aim = sideways ? (anchor.top + anchor.height / 2 - top) / scale
      : (anchor.left + anchor.width / 2 - left) / scale;
    setPointer({ side, at: Math.max(CORNER, Math.min(aim, (sideways ? height : width) - CORNER)) });
  }, [anchor, bounds, align, width]);
  return createPortal(
    // The pop-up can be pointed at (its moves open on the Moves tab), and its clicks stay inside it.
    <div ref={ref} role="group" aria-label="Pokémon summary" data-peek-popup className="fixed z-50 origin-top-left" style={{ width, ...style }}
      onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
      <div className="rise relative">
        {children}
        {pointer && (
          <span aria-hidden className={`pointer pointer-${pointer.side}`}
            style={pointer.side === "left" || pointer.side === "right" ? { top: pointer.at } : { left: pointer.at }} />
        )}
      </div>
    </div>,
    document.body,
  );
}

/** How long the pop-up waits after the mouse leaves before it closes, so the mouse can cross to it (and onto its moves). */
const LEAVE_MS = 220;
/** Closes the pop-up that is open, so a new one never shows beside it. */
let closeOpenPeek: (() => void) | null = null;

/** Shows a Pokémon's summary while the mouse or keyboard is on its children, or on the summary itself. */
export function Peek({ mon, align = "start", className = "", small, off = false, outside = false, children }: {
  mon: Pokemon;
  /** Forces the small pop-up. Otherwise the player's setting decides. */
  small?: boolean;
  off?: boolean;
  /** Opens beside the surrounding frame instead of over it. */
  outside?: boolean;
  align?: "start" | "end";
  className?: string;
  children: ReactNode;
}) {
  const { settings } = usePreview();
  const compact = small ?? settings.hoverSize === "small";
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  // Where to draw the ring that fills while the pop-up waits.
  const [holding, setHolding] = useState<DOMRect | null>(null);
  const ringTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const frame = useRef<DOMRect | null>(null);
  // Only refs and state setters, so it is the same function every time (the open pop-up is remembered by it).
  const hide: () => void = useCallback(() => {
    clearTimeout(timer.current);
    clearTimeout(ringTimer.current);
    clearTimeout(leaveTimer.current);
    setHolding(null);
    setAnchor(null);
    if (closeOpenPeek === hide) closeOpenPeek = null;
  }, []);
  // Leaving a Pokémon whose pop-up is open waits a moment (the mouse may be on its way to the pop-up); otherwise it goes at once.
  const leave = () => {
    if (!anchor) return hide();
    clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(hide, LEAVE_MS);
  };
  const show = (element: Element) => {
    clearTimeout(timer.current);
    if (off || !settings.popupMs) return;
    clearTimeout(ringTimer.current);
    // Not at once, so sweeping across Pokémon doesn't flash rings.
    ringTimer.current = setTimeout(() => setHolding(
      (element.querySelector(".pet-art") ?? element).getBoundingClientRect()), HOLD_AFTER_MS);
    timer.current = setTimeout(() => {
      setHolding(null);
      frame.current = element.closest("[data-popup-bounds]")?.getBoundingClientRect() ?? null;
      closeOpenPeek?.();
      closeOpenPeek = hide;
      setAnchor(element.getBoundingClientRect());
    }, settings.popupMs);
  };
  useEffect(() => () => {
    clearTimeout(timer.current); clearTimeout(ringTimer.current); clearTimeout(leaveTimer.current);
    if (closeOpenPeek === hide) closeOpenPeek = null;
  }, [hide]);
  useEffect(() => {
    if (!anchor) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setAnchor(null);
    const onScroll = () => setAnchor(null);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [anchor]);
  return (
    <span className={`block min-w-0 ${className}`}
      // Touch screens have no hover; tapping opens the full details instead.
      // The pop-up is inside this one as far as the events go, so the mouse moving onto it counts as still being here.
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        if (anchor) clearTimeout(leaveTimer.current); else show(event.currentTarget);
      }}
      onPointerLeave={leave}
      onPointerDown={hide}
      onFocus={(event) => !anchor && event.target.matches(":focus-visible") && show(event.currentTarget)}
      onBlur={(event) => !(event.relatedTarget as Element | null)?.closest?.("[data-peek-popup]") && hide()}>
      {children}
      {holding && !off && !anchor && createPortal(
        <svg aria-hidden viewBox="-1 -1 11 11" shapeRendering="crispEdges" className="hold-ring pointer-events-none fixed z-50"
          style={{
            // Just inside the picture's top right corner.
            left: holding.right - RING - 2, top: holding.top + 5, width: RING, height: RING,
          }}>
          {RING_PIXELS.map(([x, y]) => <rect key={`back-${x}-${y}`} className="hold-back" x={x - 0.5} y={y - 0.5} width="2" height="2" />)}
          {RING_PIXELS.map(([x, y], i) => (
            // Each pixel lights in turn, clockwise from the top.
            <rect key={`${x}-${y}`} className="hold-pixel" x={x} y={y} width="1" height="1"
              style={{ animationDelay: `${(i / RING_PIXELS.length) * Math.max(0, settings.popupMs - HOLD_AFTER_MS)}ms` }} />
          ))}
        </svg>, document.body)}
      {anchor && !off && settings.popupMs > 0 && (
        <Floating anchor={anchor} align={align} width={compact ? COMPACT_WIDTH : WIDTH}
          bounds={outside ? frame.current : null}>
          {compact ? <CompactSummary mon={mon} /> : <Summary mon={mon} />}
        </Floating>
      )}
    </span>
  );
}
