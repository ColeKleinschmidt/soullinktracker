// The bar over the map while it shows a room instead of the overworld: the way out, the rooms of the place (the one shown glows), and the places
// that are parts of this one (Spear Pillar from Mt. Coronet) or that this is a part of.
import { useEffect, useRef } from "react";
import { Icon } from "./icons";
import type { GroundItem } from "./mapItems";
import type { MapPack } from "./mapPack";
import { Button } from "./parts";
import { itemsIn, partsOf, roomById, roomLabel, roomsOf } from "./rooms";

export function RoomBar({ pack, items, map, onRoom, onOut, onPlace }: {
  pack: MapPack;
  items: GroundItem[];
  /** The room shown. */
  map: number;
  onRoom: (map: number) => void;
  onOut: () => void;
  /** Another place is chosen: a part of this one, or the one this is a part of. */
  onPlace: (area: number) => void;
}) {
  const here = roomById(pack, map);
  const area = pack.areas.find((one) => one.id === here?.area);
  const rooms = roomsOf(pack, here?.area ?? null);
  const parts = partsOf(pack, area?.id ?? null);
  const parent = area?.parent === undefined ? undefined : pack.areas.find((one) => one.id === area.parent);
  // The room shown is kept in view when there are more chips than room for them.
  const chips = useRef<HTMLDivElement>(null);
  useEffect(() => {
    chips.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [map]);
  if (!here) return null;
  return (
    <div className="shrink-0 border-b-[3px] border-ink bg-raised px-2 py-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Button className="h-7 shrink-0 py-0!" onClick={onOut} title="Back to the overworld"><Icon name="map" />Overworld</Button>
        <span className="shrink-0 text-lg">Inside <b>{area?.name}</b></span>
        {(parent || parts.length > 0) && (
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {parent && <><span className="text-muted">Part of</span><Button className="h-7 py-0!" onClick={() => onPlace(parent.id)}>{parent.name}</Button></>}
            {parts.length > 0 && <span className="text-muted">Also inside</span>}
            {parts.map((one) => <Button key={one.id} className="h-7 py-0!" onClick={() => onPlace(one.id)}>{one.name}</Button>)}
          </div>
        )}
      </div>
      {/* The rooms, one line that scrolls when there are more than fit; the one shown glows. */}
      {rooms.length > 1 && (
        <div ref={chips} role="group" aria-label="Rooms" className="flex gap-2 overflow-x-auto px-1 py-2 [scrollbar-width:thin]">
          {rooms.map((room) => {
            const lying = itemsIn(items, room.id).length;
            return (
              <Button key={room.id} aria-pressed={room.id === map} onClick={() => onRoom(room.id)}
                title={`${roomLabel(pack, room)}${lying ? `, ${lying} item${lying === 1 ? "" : "s"}` : ""}`}
                className="room-chip h-7 shrink-0 px-2! py-0!">
                {roomLabel(pack, room)}{lying > 0 && <span className="rounded-full bg-[#ff9d2e] px-1.5 text-sm text-ink">{lying}</span>}
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
