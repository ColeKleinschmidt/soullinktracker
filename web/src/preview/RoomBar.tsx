// The bar over the map while it shows an interior instead of the overworld: the way out, what this place is called, and the places that are parts of
// this one (Spear Pillar from Mt. Coronet) or that this is a part of. The way between the floors and rooms is not here but on the map itself (`FloorRail`):
// the owner found the picker that used to sit in this bar "too inconvenient to use".
import { AreaPlate } from "./AreaPlate";
import { Icon } from "./icons";
import type { MapPack } from "./mapPack";
import { Button } from "./parts";
import { buildingById, partsOf, roomById } from "./rooms";

export function RoomBar({ pack, map, onOut, onPlace }: {
  pack: MapPack;
  /** The room shown. */
  map: number;
  onOut: () => void;
  /** Another place is chosen: a part of this one, or the one this is a part of. */
  onPlace: (area: number) => void;
}) {
  const here = roomById(pack, map);
  const area = pack.areas.find((one) => one.id === here?.area);
  const building = buildingById(pack, here?.building);
  // The places inside this one are offered here only where the whole place is one interior: a place made of several buildings (Iron Island's cave and its
  // house) lists them in the panel beside the map, since a part belongs to one building and not to the others.
  const parts = (pack.buildings ?? []).filter((one) => one.area === area?.id).length > 1 ? [] : partsOf(pack, area?.id ?? null);
  const parent = area?.parent === undefined ? undefined : pack.areas.find((one) => one.id === area.parent);
  if (!here) return null;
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
    </div>
  );
}
