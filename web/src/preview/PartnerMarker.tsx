// The partner on the map: where their game says they are, gliding between the few samples a second the server has.
import { useEffect, useRef, useState } from "react";
import { partnerFeed, pictureUrl, usePartnerSpot, type GameLocation, type MapPack } from "./mapPack";
import { Playback, SAMPLE_MS, type Spot } from "./partnerPlayback";

/** The spot to draw, in tiles (so panning and zooming stay exact: they only change how tiles are drawn), or null when the partner is not in this view: the positions the game
 *  wrote, taken from the feed as they come, played back a little late and smoothed (partnerPlayback.ts has the reasons and the arithmetic). It draws only while it has
 *  something left to play, so a partner standing still costs nothing, and only this small component re-renders. */
function useGlide(locate: (spot: GameLocation) => Spot | null): Spot | null {
  const latest = usePartnerSpot();
  const [shown, setShown] = useState<Spot | null>(null);
  const playback = useRef<Playback | null>(null);
  const seen = useRef(0);
  const drawn = useRef<Spot | null>(null);
  const frame = useRef(0);
  const last = useRef(0);
  const settling = useRef(0);
  const play = useRef<() => void>(() => {});
  // Whatever `locate` is when it is called (it changes with every drawing of the view).
  const where = useRef(locate);
  where.current = locate;
  useEffect(() => {
    const step = () => {
      frame.current = 0;
      const now = performance.now();
      const list = playback.current;
      if (!list) return;
      list.tick(now - last.current);
      last.current = now;
      const moment = now - list.delay;
      const pos = list.at(moment);
      if (!drawn.current || pos[0] !== drawn.current[0] || pos[1] !== drawn.current[1]) { drawn.current = pos; setShown(pos); }
      list.prune(moment);
      if (moment < list.ends) frame.current = requestAnimationFrame(step);
    };
    play.current = () => {
      if (frame.current) return;
      last.current = performance.now();
      frame.current = requestAnimationFrame(step);
    };
    return () => { cancelAnimationFrame(frame.current); frame.current = 0; window.clearTimeout(settling.current); };
  }, []);
  useEffect(() => {
    window.clearTimeout(settling.current);
    const here = latest ? where.current(latest) : null;
    if (!latest || !here) {
      // Gone, or in another room: nothing to draw, and the next position that is here starts the line again.
      playback.current = null;
      drawn.current = null;
      setShown(null);
      return;
    }
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!playback.current || reduced) {
      // The first position (or a view that does not move things): where they are now, at once.
      playback.current = new Playback(here, latest.sampledAt);
      seen.current = latest.sampledAt;
      drawn.current = here;
      setShown(here);
      return;
    }
    for (const one of partnerFeed.since(seen.current)) {
      seen.current = one.sampledAt;
      const spot = where.current(one);
      if (spot) playback.current.push(spot, one.sampledAt, one.heardAt);
    }
    play.current();
    // When no new position comes the partner has stopped: the average is brought up to where they stand, a step at a time.
    const settle = () => {
      const more = playback.current?.settle();
      play.current();
      if (more) settling.current = window.setTimeout(settle, SAMPLE_MS);
    };
    settling.current = window.setTimeout(settle, SAMPLE_MS + 200);
  }, [latest]);
  return shown;
}

/** What marks the partner, the same on the map, in the button that finds them and in the panel: the game's own head icon of the player they are (Lucas for a boy, Dawn
    for a girl, the pictures the pack already holds for every trainer class: classes 0 and 1), 36 pixels across, drawn at that size so its pixels stay whole (the owner:
    "their icon on the map should be the player head icon"). With `ring` it sits in a pink ring, as on the map. A pack with no such picture, or a partner whose gender is
    not known, falls back to their Discord picture or their initial. */
export function PartnerFace({ pack, name, avatar, gender, ring = false, className = "" }: {
  pack?: MapPack;
  name: string;
  avatar: string | null;
  /** 0 for a boy, 1 for a girl, as the game keeps it; anything else is taken as a boy. */
  gender?: number | null;
  ring?: boolean;
  className?: string;
}) {
  const [missing, setMissing] = useState(false);
  const ringed = ring ? "rounded-full border-2 border-[#ff5d8f] bg-white" : "";
  if (pack && !missing) {
    return (
      <img src={pictureUrl(pack, `trainers/${gender === 1 ? 1 : 0}-icon.png`)} alt={name} draggable={false} onError={() => setMissing(true)}
        className={`sprite ${ring ? "size-10" : "size-9"} shrink-0 object-contain ${ringed} ${className}`} />
    );
  }
  return avatar
    ? <img src={avatar} alt={name} className={`size-9 shrink-0 rounded-full border-2 border-[#ff5d8f] bg-white ${className}`} />
    : <span className={`grid size-9 shrink-0 place-items-center rounded-full border-2 border-[#ff5d8f] bg-white font-bold ${className}`}>{name.slice(0, 1)}</span>;
}

export function PartnerMarker({ pack, name, avatar, gender, place, locate, view, size }: {
  pack?: MapPack;
  name: string;
  avatar: string | null;
  gender?: number | null;
  place: string;
  /** Where they are in this view's own tiles, from the game's position: null if they are not in this view (this is not their room). */
  locate: (spot: GameLocation) => Spot | null;
  view: { zoom: number; x: number; y: number };
  size: { width: number; height: number };
}) {
  // The positions come straight from the feed, so a step redraws this marker and nothing around it.
  const at = useGlide(locate);
  if (!at) return null;
  const x = view.x + (at[0] + 0.5) * view.zoom;
  const y = view.y + (at[1] + 0.5) * view.zoom;
  if (x < -20 || y < -20 || x > size.width + 20 || y > size.height + 20) return null;
  return (
    // Moved by `transform`, not `left` and `top`: a step then costs the browser no layout, only a move of the picture.
    <div title={`${name} is at ${place}`} className="pointer-events-none absolute left-0 top-0 z-[8] -translate-x-1/2 -translate-y-1/2 will-change-transform" style={{ transform: `translate(${x}px, ${y}px)` }}>
      <span className="absolute -inset-1.5 animate-ping rounded-full bg-[#ff5d8f]/50" />
      <PartnerFace pack={pack} name={name} avatar={avatar} gender={gender} ring className="relative shadow-[0_2px_0_#10182c80]" />
    </div>
  );
}
