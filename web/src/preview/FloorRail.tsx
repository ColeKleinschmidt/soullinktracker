// The way between the floors of a building (or the rooms of a cave) while one is shown: a column of buttons on the map's left edge, one for each floor, the
// top floor at the top like an elevator's panel, with a button above to go up a floor and one below to go down (and Page Up / Page Down on the keyboard). The
// owner found the picker in the bar over the map "too inconvenient to use": it hid the floors behind a menu and went through them in the game's order. This is
// always in view, one click to any floor, in the order of the building.
//
// Rooms whose names say a floor ("1F", "B2F", "Pokémon Center 1F", "4F Room 3") are put in order of height, highest first; a name shared by all of them
// ("Lost Tower ") is left off the button (its tooltip has the whole name). Rooms that are not floors (an elevator, a back room, "Room 2 Northeast Dead End")
// follow, set apart, in the game's order; a building with no floors at all is listed in the game's order. Each button shows how many items lie there
// (orange) and your partner's pip, as the bar's chips did. A column too tall for the map scrolls inside itself (with its own wheel), the floor shown kept in view.
import { useEffect, useMemo, useRef } from "react";
import type { GroundItem } from "./mapItems";
import { itemsIn, roomLabel } from "./rooms";
import type { MapPack, SubMap } from "./mapPack";

/** A small arrow made of whole pixels, pointing up or down. */
function Arrow({ direction }: { direction: "up" | "down" }) {
  return (
    <svg viewBox="0 0 7 4" shapeRendering="crispEdges" aria-hidden className="h-2.5 w-4">
      <path fill="currentColor" d={direction === "up" ? "M3 0h1v1H3zM2 1h3v1H2zM1 2h5v1H1zM0 3h7v1H0z" : "M0 0h7v1H0zM1 1h5v1H1zM2 2h3v1H2zM3 3h1v1H3z"} />
    </svg>
  );
}

/** The height a room's name gives it: "1F" is 1, "B2F" is -2; null when the name says no floor. */
const FLOOR = /(?:^|\s)(B)?(\d{1,2})F(?=\s|$)/;
export const floorOf = (name: string): number | null => {
  const found = FLOOR.exec(name);
  return found ? (found[1] ? -1 : 1) * Number(found[2]) : null;
};

interface Entry { room: SubMap; full: string; label: string; level: number | null }

/** The rooms in the order the column shows them, each with the name for its button. `floors` is whether any of them is a floor, and `split` the index where the rooms that are not floors begin. */
export function orderRooms(pack: MapPack, rooms: SubMap[]): { entries: Entry[]; floors: boolean; split: number } {
  const all = rooms.map((room) => { const full = roomLabel(pack, room); return { room, full, label: full, level: floorOf(full) }; });
  const floors = all.filter((one) => one.level !== null);
  // What every floor's name begins with ("Lost Tower ", "Pokémon Center ") is the building's, not the floor's.
  const prefixes = floors.map((one) => one.full.slice(0, FLOOR.exec(one.full)!.index).trim());
  if (floors.length > 1 && prefixes[0] && prefixes.every((one) => one === prefixes[0])) {
    for (const one of floors) one.label = one.full.slice(prefixes[0].length).trim();
  }
  const byHeight = [...floors].sort((a, b) => b.level! - a.level! || a.room.id - b.room.id);
  const others = all.filter((one) => one.level === null);
  return { entries: [...byHeight, ...others], floors: floors.length > 0, split: floors.length };
}

export function FloorRail({ pack, rooms, map, items, partnerMap, onPick }: {
  pack: MapPack;
  /** Every room of the building, in the game's order. */
  rooms: SubMap[];
  /** The room shown. */
  map: number;
  /** Every item of the world, of which the ones in a room are counted. */
  items: GroundItem[];
  /** The room the partner is in: marked on its button. */
  partnerMap?: number;
  onPick: (map: number) => void;
}) {
  const { entries, floors, split } = useMemo(() => orderRooms(pack, rooms), [pack, rooms]);
  const list = useRef<HTMLDivElement>(null);
  const at = entries.findIndex((one) => one.room.id === map);
  const go = (to: number) => { const next = entries[to]; if (next) onPick(next.room.id); };
  // Page Up goes up a floor and Page Down down, unless someone is typing or a window is open over the map.
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if ((event.key !== "PageUp" && event.key !== "PageDown") || event.altKey || event.ctrlKey || event.metaKey) return;
      if ((event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      go(at + (event.key === "PageUp" ? -1 : 1));
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });
  // The floor shown stays in view when the column scrolls (by hand, not `scrollIntoView`, which moves the whole page).
  useEffect(() => {
    const box = list.current, here = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !here) return;
    if (here.offsetTop < box.scrollTop) box.scrollTop = here.offsetTop - 4;
    else if (here.offsetTop + here.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = here.offsetTop + here.offsetHeight - box.clientHeight + 4;
  }, [map, entries]);
  if (entries.length < 2) return null;
  const kind = floors ? "floor" : "room";
  return (
    // `data-rail`: the map under it does not zoom on this one's wheel or start a drag from it.
    <div data-rail role="group" aria-label={floors ? "Floors" : "Rooms"}
      className="absolute left-2 top-2 z-30 flex max-h-[calc(100%-3rem)] flex-col overflow-hidden rounded-xl border-[3px] border-ink bg-raised/95 shadow-[0_4px_0_#10182c55]">
      <button type="button" disabled={at <= 0} onClick={() => go(at - 1)} title={`Up one ${kind} (Page Up)`} aria-label={`Up one ${kind}`}
        className="floor-step flex h-6 shrink-0 items-center justify-center border-b-2 border-line"><Arrow direction="up" /></button>
      <div ref={list} className="no-scrollbar relative flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain p-1">
        {entries.map(({ room, full, label }, index) => {
          const lying = itemsIn(items, room.id).length;
          return (
            <div key={room.id} className="contents">
              {/* A line between the floors and the rooms that are not floors. */}
              {floors && index === split && split > 0 && <hr className="my-0.5 border-t-2 border-dashed border-line" />}
              <button type="button" aria-pressed={room.id === map} onClick={() => onPick(room.id)}
                title={`${full}${lying ? `, ${lying} item${lying === 1 ? "" : "s"}` : ""}${room.id === partnerMap ? ", your partner is here" : ""}`}
                className="floor-pick flex h-7 min-w-[2.75rem] max-w-[14rem] shrink-0 items-center justify-between gap-1.5 rounded-lg border-2 border-line bg-white px-2 text-left">
                <span className="min-w-0 truncate">{label}</span>
                {(lying > 0 || room.id === partnerMap) && (
                  <span className="flex shrink-0 items-center gap-1">
                    {lying > 0 && <span className="rounded-full bg-[#ff9d2e] px-1.5 text-sm leading-tight text-ink">{lying}</span>}
                    {room.id === partnerMap && <span aria-label="Your partner is here" className="size-2.5 rounded-full border border-white bg-[#ff5d8f]" />}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
      <button type="button" disabled={at < 0 || at >= entries.length - 1} onClick={() => go(at + 1)} title={`Down one ${kind} (Page Down)`} aria-label={`Down one ${kind}`}
        className="floor-step flex h-6 shrink-0 items-center justify-center border-t-2 border-line"><Arrow direction="down" /></button>
    </div>
  );
}
