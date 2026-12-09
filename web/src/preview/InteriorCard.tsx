// The card over the map for a place or building that has an interior: a picture of the room behind its door, what is in there, a button to open it,
// and a button for each place that is found only inside it (Spear Pillar, Old Chateau). It follows the marker that was chosen: a cave's pin, one of
// its entrance dots, a building's door.
import type { CSSProperties } from "react";
import { AreaPlate } from "./AreaPlate";
import type { GroundItem } from "./mapItems";
import { pictureUrl, type MapArea, type MapPack, type SubMap } from "./mapPack";
import { Button } from "./parts";
import { itemsIn } from "./rooms";

/** A doorway in whole pixels: its frame, and the knob. */
function DoorGlyph() {
  return (
    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden className="size-5">
      <path fillRule="evenodd" fill="currentColor" d="M1 0h5v7H1ZM2 1v5h3V1Z" />
      <path fill="currentColor" d="M4 3h1v1H4Z" />
    </svg>
  );
}

/** Where a room's picture sits in a square thumbnail so the room (its occupied tiles, plus a tile round them) fills it and is in the middle. */
function thumbnail(pack: MapPack, room: SubMap): CSSProperties {
  const [left, top, right, bottom] = room.box ?? [0, 0, room.w * pack.square, room.h * pack.square];
  const side = Math.max(right - left, bottom - top) + 2;
  const percent = (tiles: number) => `${(tiles / side) * 100}%`;
  return {
    width: percent(room.w * pack.square), height: percent(room.h * pack.square),
    left: percent(side / 2 - (left + right) / 2), top: percent(side / 2 - (top + bottom) / 2),
  };
}

export function InteriorCard({ pack, items, title, place, rooms, shown, parts, onOpen, onPart, onClose }: {
  pack: MapPack;
  items: GroundItem[];
  /** What it is: the place's name, or a building's ("Pokémon Center"). */
  title: string;
  /** The place it stands in, written over the title when that is a building of it. */
  place?: string;
  /** Every room of it. */
  rooms: SubMap[];
  /** The room a door opens into: its picture is the card's. */
  shown: SubMap;
  /** The places that are found only inside it. */
  parts: MapArea[];
  onOpen: () => void;
  /** Another place inside this one is chosen (its marker and its own card come up). */
  onPart: (area: MapArea) => void;
  onClose: () => void;
}) {
  const lying = rooms.reduce((all, one) => all + itemsIn(items, one.id).length, 0);
  const facts = [`${rooms.length} room${rooms.length === 1 ? "" : "s"}`, ...(lying ? [`${lying} item${lying === 1 ? "" : "s"}`] : []),
    ...(rooms.some((one) => one.table !== undefined) ? ["wild Pokémon"] : [])];
  return (
    <aside aria-label={`Interior of ${title}`}
      className="interior-card absolute bottom-3 left-3 z-30 flex w-[26rem] max-w-[calc(100%-5.5rem)] flex-col gap-2 rounded-xl border-[3px] border-ink bg-raised p-2.5 shadow-[0_4px_0_#10182c66]">
      <div className="flex items-stretch gap-3">
        <button type="button" onClick={onOpen} title={`View the interior of ${title} (or double-click its marker)`} aria-label={`View the interior of ${title}`}
          className="interior-card-picture relative size-[4.5rem] shrink-0 overflow-hidden rounded-lg border-2 border-ink bg-[#181c2c]">
          {/* The room itself, centred and as big as the thumbnail takes (the rest of its square is dark ground). */}
          <img src={pictureUrl(pack, `sub_${shown.matrix}.png`)} alt="" draggable={false} className="absolute max-w-none [image-rendering:pixelated]" style={thumbnail(pack, shown)} />
        </button>
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <div className="min-w-0">
            <p className="eyebrow truncate">Interior map{place ? ` · ${place}` : ""}</p>
            <p className="truncate text-xl leading-tight">{title}</p>
            <p className="text-muted">{facts.join(" · ")}</p>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Dismiss" title="Dismiss" className="-mr-1 -mt-1 self-start rounded-md px-1.5 text-muted hover:bg-white hover:text-ink">×</button>
      </div>
      <Button variant="primary" onClick={onOpen} className="interior-card-go"><DoorGlyph />View interior</Button>
      {/* The places inside it, each a plate like the place's own (its scenery and name), side by side on one line; more than fit wrap to the next. */}
      {parts.length > 0 && (
        <div className="space-y-1">
          <p className="text-muted">Includes</p>
          <ul className="flex flex-wrap gap-1.5">
            {parts.map((one) => (
              <li key={one.id} className="min-w-[9rem] flex-1"><AreaPlate name={one.name} slim fill title={`${one.name}: show it on the map`} onOpen={() => onPart(one)} /></li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}
