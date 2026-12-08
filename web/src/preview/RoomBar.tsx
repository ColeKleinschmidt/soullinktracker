// The bar over the map while it shows an interior instead of the overworld: the way out, the rooms of the building or cave (the one shown glows),
// and the places that are parts of this one (Spear Pillar from Mt. Coronet) or that this is a part of.
//
// A few rooms are a row of chips, the one shown glowing. More than fit comfortably (Mt. Coronet has fourteen) are one picker instead of a row that scrolls
// sideways: the room shown with arrows to the one before and after it, and a list of every room to choose from.
import { useEffect, useRef, useState } from "react";
import { AreaPlate } from "./AreaPlate";
import { Icon } from "./icons";
import type { GroundItem } from "./mapItems";
import type { MapPack, SubMap } from "./mapPack";
import { Button } from "./parts";
import { buildingById, itemsIn, partsOf, roomById, roomLabel, siblingsOf } from "./rooms";

/** Up to this many rooms are chips in a row; more are a picker. */
const MOST_CHIPS = 6;

/** A small arrow made of whole pixels, pointing left or right. */
function Arrow({ direction }: { direction: "left" | "right" }) {
  return (
    <svg viewBox="0 0 4 7" shapeRendering="crispEdges" aria-hidden className="h-4 w-2.5">
      <path fill="currentColor" d={direction === "left" ? "M3 0h1v1H3zM2 1h1v1H2zM1 2h1v3H1zM2 5h1v1H2zM3 6h1v1H3z" : "M0 0h1v1H0zM1 1h1v1H1zM2 2h1v3H2zM1 5h1v1H1zM0 6h1v1H0z"} />
    </svg>
  );
}

export function RoomBar({ pack, items, map, partnerMap, onRoom, onOut, onPlace }: {
  pack: MapPack;
  items: GroundItem[];
  /** The room shown. */
  map: number;
  /** The room the partner is in, if it is one of this building's: marked on its chip. */
  partnerMap?: number;
  onRoom: (map: number) => void;
  onOut: () => void;
  /** Another place is chosen: a part of this one, or the one this is a part of. */
  onPlace: (area: number) => void;
}) {
  const here = roomById(pack, map);
  const area = pack.areas.find((one) => one.id === here?.area);
  const rooms = here ? siblingsOf(pack, here) : [];
  const building = buildingById(pack, here?.building);
  // The places inside this one are offered here only where the whole place is one interior: a place made of several buildings (Iron Island's cave and its
  // house) lists them in the panel beside the map, since a part belongs to one building and not to the others.
  const parts = (pack.buildings ?? []).filter((one) => one.area === area?.id).length > 1 ? [] : partsOf(pack, area?.id ?? null);
  const parent = area?.parent === undefined ? undefined : pack.areas.find((one) => one.id === area.parent);
  if (!here) return null;
  const number = (room: SubMap) => itemsIn(items, room.id).length;
  const chip = (room: SubMap) => {
    const lying = number(room);
    return (
      <Button key={room.id} aria-pressed={room.id === map} onClick={() => onRoom(room.id)}
        title={`${roomLabel(pack, room)}${lying ? `, ${lying} item${lying === 1 ? "" : "s"}` : ""}`}
        className="room-chip h-7 shrink-0 px-2! py-0!">
        {roomLabel(pack, room)}{lying > 0 && <span className="rounded-full bg-[#ff9d2e] px-1.5 text-sm text-ink">{lying}</span>}
        {room.id === partnerMap && <span aria-label="Your partner is here" title="Your partner is here" className="size-2.5 rounded-full border border-white bg-[#ff5d8f]" />}
      </Button>
    );
  };
  return (
    <div className="relative z-30 shrink-0 border-b-[3px] border-ink bg-raised px-2 py-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Button className="h-7 shrink-0 py-0!" onClick={onOut} title="Back to the overworld"><Icon name="map" />Overworld</Button>
        <span className="min-w-0 shrink text-lg">Interior · <b>{building?.name ?? area?.name}</b>{building && area && <span className="text-muted"> · {area.name}</span>}</span>
        {(parent || parts.length > 0) && (
          <div className="ml-auto flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {parent && <><span className="text-muted">Part of</span><AreaPlate name={parent.name} slim title={`${parent.name}: open it`} onOpen={() => onPlace(parent.id)} /></>}
            {parts.length > 0 && <span className="text-muted">Includes</span>}
            {parts.map((one) => <AreaPlate key={one.id} name={one.name} slim title={`${one.name}: open it`} onOpen={() => onPlace(one.id)} />)}
          </div>
        )}
      </div>
      {rooms.length > 1 && rooms.length <= MOST_CHIPS && (
        <div role="group" aria-label="Rooms" className="flex flex-wrap gap-2 px-1 py-2">{rooms.map(chip)}</div>
      )}
      {rooms.length > MOST_CHIPS && <RoomPicker rooms={rooms} map={map} label={(room) => roomLabel(pack, room)} count={number} partnerMap={partnerMap} onRoom={onRoom} />}
    </div>
  );
}

/** Many rooms as one control: the room shown, an arrow to each side to go to the one before and after, and a list of all of them to choose from. */
function RoomPicker({ rooms, map, label, count, partnerMap, onRoom }: {
  rooms: SubMap[];
  map: number;
  label: (room: SubMap) => string;
  count: (room: SubMap) => number;
  partnerMap?: number;
  onRoom: (map: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const at = Math.max(rooms.findIndex((room) => room.id === map), 0);
  const now = rooms[at];
  // Closed by a click anywhere else and by Escape.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!group.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", escape); };
  }, [open]);
  const go = (to: number) => onRoom(rooms[(to + rooms.length) % rooms.length].id);
  const lying = count(now);
  return (
    <div ref={group} role="group" aria-label="Rooms" className="relative flex items-center gap-1.5 px-1 py-2">
      <Button aria-label="The room before" title="The room before" className="h-8 w-9 p-0!" onClick={() => go(at - 1)}><Arrow direction="left" /></Button>
      <Button aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)} title="Choose a room"
        className="room-chip h-8 min-w-0 flex-1 justify-between px-3! py-0!" aria-pressed>
        <span className="min-w-0 truncate">{label(now)}</span>
        <span className="flex shrink-0 items-center gap-2">
          {lying > 0 && <span className="rounded-full bg-[#ff9d2e] px-1.5 text-sm text-ink">{lying}</span>}
          {now.id === partnerMap && <span aria-label="Your partner is here" className="size-2.5 rounded-full border border-white bg-[#ff5d8f]" />}
          <span className="text-sm opacity-70">{at + 1} of {rooms.length}</span>
          <span aria-hidden className={`size-0 border-x-[5px] border-x-transparent ${open ? "border-b-[6px] border-b-current" : "border-t-[6px] border-t-current"}`} />
        </span>
      </Button>
      <Button aria-label="The room after" title="The room after" className="h-8 w-9 p-0!" onClick={() => go(at + 1)}><Arrow direction="right" /></Button>
      {open && (
        <ul role="listbox" aria-label="Every room"
          className="room-list absolute inset-x-1 top-full z-40 mt-0.5 grid max-h-[min(60vh,24rem)] grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-1.5 overflow-y-auto rounded-xl border-[3px] border-ink bg-raised p-2 shadow-[0_6px_0_#10182c66]">
          {rooms.map((room) => {
            const here = room.id === map, items = count(room);
            return (
              <li key={room.id} role="option" aria-selected={here}>
                <button type="button" onClick={() => { setOpen(false); onRoom(room.id); }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border-2 px-2 py-1 text-left ${here ? "border-[#ff9f1c] bg-ink text-white" : "border-line bg-white hover:border-ink"}`}>
                  <span className="min-w-0 truncate">{label(room)}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {items > 0 && <span className="rounded-full bg-[#ff9d2e] px-1.5 text-sm text-ink">{items}</span>}
                    {room.id === partnerMap && <span aria-label="Your partner is here" className="size-2.5 rounded-full border border-white bg-[#ff5d8f]" />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
