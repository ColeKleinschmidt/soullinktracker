// The card that rises over the map when a place you can go inside is chosen: a picture of what is behind its door, what is in there, a button to
// go in, and a button for each place that is found only inside it (Spear Pillar, Old Chateau).
import { Icon } from "./icons";
import type { GroundItem } from "./mapItems";
import { pictureUrl, type MapArea, type MapPack } from "./mapPack";
import { Button } from "./parts";
import { entryOf, itemsIn, partsOf, roomById, roomsOf } from "./rooms";

/** A doorway in whole pixels: its frame, and the knob. */
function DoorGlyph() {
  return (
    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden className="size-5">
      <path fillRule="evenodd" fill="currentColor" d="M1 0h5v7H1ZM2 1v5h3V1Z" />
      <path fill="currentColor" d="M4 3h1v1H4Z" />
    </svg>
  );
}

export function EnterCard({ pack, items, area, onEnter, onPart, onClose }: {
  pack: MapPack;
  items: GroundItem[];
  area: MapArea;
  /** The way in: the room the place's door opens into. */
  onEnter: () => void;
  /** Another place inside this one is chosen, and its room opened. */
  onPart: (area: MapArea) => void;
  onClose: () => void;
}) {
  const way = entryOf(pack, items, area);
  const room = way && roomById(pack, way.map);
  const rooms = roomsOf(pack, area.id);
  const lying = rooms.reduce((all, one) => all + itemsIn(items, one.id).length, 0);
  const parts = partsOf(pack, area.id).filter((one) => roomsOf(pack, one.id).length > 0);
  if (!room) return null;
  const facts = [`${rooms.length} room${rooms.length === 1 ? "" : "s"}`, ...(lying ? [`${lying} item${lying === 1 ? "" : "s"}`] : []),
    ...(area.tables.length ? ["wild Pokémon"] : [])];
  return (
    <aside aria-label={`Inside ${area.name}`}
      className="enter-card absolute bottom-3 left-3 z-30 flex w-[26rem] max-w-[calc(100%-5.5rem)] flex-col gap-2 rounded-xl border-[3px] border-ink bg-raised p-2.5 shadow-[0_4px_0_#10182c66]">
      <div className="flex items-stretch gap-3">
        <button type="button" onClick={onEnter} title={`Go inside ${area.name}`} aria-label={`Go inside ${area.name}`}
          className="enter-card-picture relative size-[4.5rem] shrink-0 overflow-hidden rounded-lg border-2 border-ink bg-[#181c2c]">
          <img src={pictureUrl(pack, `sub_${room.matrix}.png`)} alt="" draggable={false}
            className="size-full max-w-none object-cover [image-rendering:pixelated]" />
        </button>
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <div className="min-w-0">
            <p className="eyebrow">You can go inside</p>
            <p className="truncate text-xl leading-tight">{area.name}</p>
            <p className="text-muted">{facts.join(" · ")}</p>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Dismiss" title="Dismiss" className="-mr-1 -mt-1 self-start rounded-md px-1.5 text-muted hover:bg-white hover:text-ink">×</button>
      </div>
      <Button variant="primary" onClick={onEnter} className="enter-card-go"><DoorGlyph />Go inside</Button>
      {parts.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted"><Icon name="map" /> Also inside</span>
          {parts.map((one) => <Button key={one.id} className="h-7 py-0!" onClick={() => onPart(one)}>{one.name}</Button>)}
        </div>
      )}
    </aside>
  );
}
