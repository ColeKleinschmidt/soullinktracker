// The way between the floors of a building (or the rooms of a cave) while one is shown: a clean card on the map's left edge with one row for each floor, the
// top floor at the top like an elevator's panel, an arrow above to go up a floor and one below to go down. The up and down arrow keys (and Page Up / Page Down)
// do the same from the keyboard. The owner found the picker in the bar over the map "too inconvenient to use": it hid the floors behind a menu and went through
// them in the game's order. This is always in view, one click to any floor, in the order of the building; then "make the container look more professional and
// cleaner and give a teeny bit more space for the item indicator" and "floors should be navigatable with up and down arrow keys".
//
// Rooms whose names say a floor ("1F", "B2F", "Pokémon Center 1F", "4F Room 3") are put in order of height, highest first; a name shared by all of them
// ("Lost Tower ") is left off the row (its tooltip has the whole name). Rooms that are not floors (an elevator, a back room, "Room 2 Northeast Dead End")
// follow, set apart by a fine line, in the game's order; a building with no floors at all is listed in the game's order. Each row has a column of its own on
// the right for how many items lie there (an orange pill) and your partner's pip, so the numbers line up and never crowd the name. A column too tall for the map
// scrolls inside itself (with its own wheel), the floor shown kept in view.
import { useEffect, useMemo, useRef } from "react";
import type { GroundItem } from "./mapItems";
import { itemsIn, roomLabel } from "./rooms";
import type { MapPack, SubMap } from "./mapPack";

/** A small chevron made of whole pixels, pointing up or down. */
function Arrow({ direction }: { direction: "up" | "down" }) {
  return (
    <svg viewBox="0 0 9 5" shapeRendering="crispEdges" aria-hidden className="h-2.5 w-[1.125rem]">
      <path fill="currentColor" d={direction === "up" ? "M4 0h1v1H4zM3 1h1v1H3zM5 1h1v1H5zM2 2h1v1H2zM6 2h1v1H6zM1 3h1v1H1zM7 3h1v1H7zM0 4h1v1H0zM8 4h1v1H8z" : "M0 0h1v1H0zM8 0h1v1H8zM1 1h1v1H1zM7 1h1v1H7zM2 2h1v1H2zM6 2h1v1H6zM3 3h1v1H3zM5 3h1v1H5zM4 4h1v1H4z"} />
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

/** The rooms in the order the column shows them, each with the name for its row. `floors` is whether any of them is a floor, and `split` the index where the rooms that are not floors begin. */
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
  /** The room the partner is in: marked on its row. */
  partnerMap?: number;
  onPick: (map: number) => void;
}) {
  const { entries, floors, split } = useMemo(() => orderRooms(pack, rooms), [pack, rooms]);
  const list = useRef<HTMLDivElement>(null);
  const at = entries.findIndex((one) => one.room.id === map);
  const go = (to: number) => { const next = entries[to]; if (next) onPick(next.room.id); };
  // Up and down arrow (and Page Up and Page Down) go up and down a floor, unless someone is typing or a window is open over the map.
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const up = event.key === "ArrowUp" || event.key === "PageUp", down = event.key === "ArrowDown" || event.key === "PageDown";
      if ((!up && !down) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if ((event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      go(at + (up ? -1 : 1));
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
  // A column on the right for the item count and the partner's pip, only where some row has either.
  const marked = entries.some(({ room }) => itemsIn(items, room.id).length > 0 || room.id === partnerMap);
  return (
    // `data-rail`: the map under it does not zoom on this one's wheel or start a drag from it.
    <div data-rail role="group" aria-label={floors ? "Floors" : "Rooms"}
      className="floor-rail absolute left-2 top-2 z-30 flex max-h-[calc(100%-3rem)] flex-col overflow-hidden rounded-xl">
      <button type="button" disabled={at <= 0} onClick={() => go(at - 1)} title={`Up one ${kind} (Up arrow)`} aria-label={`Up one ${kind}`}
        className="floor-step flex h-6 shrink-0 items-center justify-center"><Arrow direction="up" /></button>
      <div ref={list} className="no-scrollbar relative flex min-h-0 flex-col gap-0.5 overflow-y-auto overscroll-contain px-1 py-1">
        {entries.map(({ room, full, label }, index) => {
          const lying = itemsIn(items, room.id).length;
          return (
            <div key={room.id} className="contents">
              {/* A fine line between the floors and the rooms that are not floors. */}
              {floors && index === split && split > 0 && <hr className="floor-divider" />}
              <button type="button" aria-pressed={room.id === map} onClick={() => onPick(room.id)}
                title={`${full}${lying ? `, ${lying} item${lying === 1 ? "" : "s"}` : ""}${room.id === partnerMap ? ", your partner is here" : ""}`}
                className="floor-pick grid h-8 shrink-0 items-center gap-2 rounded-lg pl-3 pr-2 text-left"
                style={{ gridTemplateColumns: marked ? "minmax(2rem, 1fr) 3rem" : "minmax(2rem, 1fr)" }}>
                <span className="min-w-0 truncate">{label}</span>
                {marked && (
                  <span className="flex items-center justify-end gap-1.5">
                    {room.id === partnerMap && <span aria-label="Your partner is here" className="size-2.5 shrink-0 rounded-full border border-white bg-[#ff5d8f]" />}
                    {lying > 0 && <span className="floor-count">{lying}</span>}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
      <button type="button" disabled={at < 0 || at >= entries.length - 1} onClick={() => go(at + 1)} title={`Down one ${kind} (Down arrow)`} aria-label={`Down one ${kind}`}
        className="floor-step flex h-6 shrink-0 items-center justify-center"><Arrow direction="down" /></button>
    </div>
  );
}
