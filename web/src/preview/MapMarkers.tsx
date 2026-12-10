// Everything drawn over the overworld's picture: each place's marker and name, the other doors of a place, items, buildings, shops and the people worth
// looking for. It is the part of the map that costs most to build (hundreds of buttons), so it is made to be built rarely:
//
//  * Positions are in pixels from the corner of a layer the page moves with one transform. Dragging the map changes only that transform, and the
//    markers are not built again.
//  * Only the markers near the screen are built (the screen and half a screen round it, in whole half-screen steps), so a drag builds them again once
//    for each half screen it travels, not for each pixel.
//  * The names that show while the pointer rests on a marker are the marker's own state, so the rest does not change when one shows.
//  * The two layers are memos: while their props are the same nothing here runs. The places' markers (`AreaPins`) are apart from the rest because they
//    follow the pointer over the map (the place under it shows its name), which the rest need not.
//  (Positions as a CSS variable times a tile, so that zooming would not build them again, were tried: the browser styled every marker again for each step
//  of the zoom, which cost more than building them did.)
import { memo, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { itemUrl } from "../lib/sprites";
import type { Pokemon } from "../types";
import { buildingArt } from "./AreaPlate";
import type { GroundItem } from "./mapItems";
import { noteLine } from "./ItemNote";
import type { Building, Door, MapArea, MapPack, Person, ShopMarker } from "./mapPack";
import { hasEncounters } from "./mapPack";
import { NavIcon } from "./NavIcon";
import { PersonSprite } from "./PersonSprite";
import { PetSprite } from "./pokemon";
import { ShopIcon } from "./ShopIcon";
import { shopName } from "./ShopSheet";

export type AreaStatus = "caught" | "open" | "missed" | "fallen" | "none";

/** The shops' badges show from this zoom up (the items' discs from 3). */
const SHOP_ZOOM = 3;
/** A place with an interior shows its pin from this zoom up even when it has no wild Pokémon (a gym, a Galactic building): it is something to open. */
const INTERIOR_ZOOM = 2.5;
/** The buildings of a town or a route show from this zoom up, or at any zoom while their place is chosen, searched for or pointed out. */
const BUILDING_ZOOM = 3;
/** The people worth looking for show from this zoom up, or at any zoom while they are searched for or their place is chosen. */
const FIGURE_ZOOM = 3;
/** A shop's badge and a building's door this close (in tiles) are the same door. */
const SAME_DOOR = 3;
/** The shop that is part of a place's marker: one on the same door as a place that can be entered (the Veilstone Store, the Game Corner, the Battle Frontier),
    from the zoom shops show at. Its badge is fixed to the corner of the place's marker, so the two are one marker and one cannot cover the other (a place's
    pin has a ring and grows under the pointer). Both layers use this to agree on who draws it: the place's marker only shows from INTERIOR_ZOOM, which is
    below SHOP_ZOOM, so whenever a shop is shown its place's marker is. */
export function shopOfPin(area: MapArea, shops: ShopMarker[] | undefined, zoom: number): ShopMarker | undefined {
  if (!area.enter || area.pin === false || !area.at || zoom < SHOP_ZOOM) return undefined;
  const [x, y] = area.at;
  return shops?.find((shop) => Math.hypot(shop.at[0] - x, shop.at[1] - y) < SAME_DOOR);
}

/** A place's other entrances show from this zoom up, or at any zoom while the place is chosen, searched for or pointed out. */
const DOOR_ZOOM = 2;
/** Where a tile is in the layer, in pixels: its middle. */
const place = (tile: number, zoom: number) => (tile + 0.5) * zoom;

/** The tiles to build markers for: left, top, right and bottom. */
interface Box { left: number; top: number; right: number; bottom: number }
const inside = (box: Box, x: number, y: number) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
/** A double click opens the interior and is not also the map's double click to zoom. */
const opensWith = (onOpen: ((id: number, door?: Door) => void) | undefined, id: number, door?: Door) => (event: { stopPropagation: () => void }) => { event.stopPropagation(); onOpen?.(id, door); };

interface AreaProps extends Box {
  pack: MapPack;
  zoom: number;
  selected: number | null;
  showSelected: boolean;
  found: Set<number>;
  matches: Set<number> | null;
  status: (id: number) => AreaStatus;
  catches: Map<number, Pokemon[]>;
  /** The place under the pointer on the map. */
  hovered: number | null;
  onHover: (id: number | null) => void;
  /** A marker was clicked: the place, and the door if it was one. */
  onChoose: (id: number, door?: Door) => void;
  onOpen?: (id: number, door?: Door) => void;
  /** The shops, and what a click on a badge fixed to a place's marker does (see shopOfPin). */
  shops?: ShopMarker[];
  onShop?: (id: number) => void;
}

interface RestProps extends Box {
  pack: MapPack;
  zoom: number;
  selected: number | null;
  showSelected: boolean;
  found: Set<number>;
  matches: Set<number> | null;
  status: (id: number) => AreaStatus;
  items: GroundItem[];
  focusItems: GroundItem[];
  shops: ShopMarker[];
  buildings: Building[];
  pickedMap?: number;
  figures: Person[];
  figureFocus?: Set<number>;
  onChoose: (id: number, door?: Door) => void;
  onOpen?: (id: number, door?: Door) => void;
  onShop?: (id: number) => void;
  onItem?: (id: number) => void;
  onFigure?: (person: Person) => void;
  onOpenFigure?: (person: Person) => void;
}

/** A marker that shows its name while the pointer is on it: the state is its own, so the others are not built again. */
function Named({ className, style, name, nameClass = "map-label", children }: { className: string; style: CSSProperties; name: string; nameClass?: string; children: (hover: { enter: () => void; leave: () => void }) => ReactNode }) {
  const [hover, setHover] = useState(false);
  return (
    <div className={className} style={style}>
      {children({ enter: () => setHover(true), leave: () => setHover(false) })}
      {hover && <span className={nameClass}>{name}</span>}
    </div>
  );
}

/** The places' own markers and names, which also follow the pointer over the map. */
export const AreaPins = memo(function AreaPins(props: AreaProps) {
  const { pack, zoom, selected, showSelected, found, status, catches, hovered, onHover, onChoose, onOpen, shops, onShop } = props;
  // The parts of a place (Spear Pillar in Mt. Coronet, the Battle Frontier's facilities...) have no marker of their own or an outlying one: their top
  // place's marker answers for them, so it shows when one of them is chosen, searched for or pointed out.
  const parts = useMemo(() => {
    const byId = new Map(pack.areas.map((area) => [area.id, area]));
    const found = new Map<number, number[]>();
    for (const area of pack.areas) {
      let top = area, hops = 0;
      while (top.parent !== undefined && byId.has(top.parent) && hops++ < 10) top = byId.get(top.parent)!;
      if (top !== area) found.set(top.id, [...(found.get(top.id) ?? []), area.id]);
    }
    return found;
  }, [pack]);

  const out: ReactNode[] = [];
  for (const area of pack.areas) {
    if (!area.at || !inside(props, area.at[0], area.at[1])) continue;
    const { label, marker } = shows(area, props, parts);
    if (!label && !marker) continue;
    const state = status(area.id);
    const mine = catches.get(area.id) ?? [];
    const chosen = showSelected && area.id === selected;
    out.push(
      <div key={area.id} className={`map-spot ${chosen || area.id === hovered ? "z-20" : mine.length ? "z-10" : ""}`} style={{ left: place(area.at[0], zoom), top: place(area.at[1], zoom) }}>
        {marker && (
          <button type="button" aria-label={area.name} onClick={() => onChoose(area.id)} onDoubleClick={area.enter ? opensWith(onOpen, area.id) : undefined}
            title={area.enter ? `${area.name}: double-click to open its interior` : undefined}
            onPointerEnter={() => onHover(area.id)}
            className={`map-pin map-pin-${state} ${area.inside ? "map-pin-inside" : ""} ${area.enter ? "map-pin-enter" : ""} ${found.has(area.id) ? "area-found" : ""} ${chosen ? "map-pin-chosen" : ""}`}>
            {mine.length > 0 && zoom >= 1.6
              ? <PetSprite mon={mine[0]} className="size-full" bare />
              : state === "missed" ? "×" : null}
          </button>
        )}
        {/* A shop on this door: its badge is the pin's corner, a button of its own (a button cannot hold one). */}
        {marker && onShop && (() => {
          const shop = shopOfPin(area, shops, zoom);
          if (!shop) return null;
          const name = shopName(pack, shop);
          return (
            <button type="button" className="map-pin-shop" onClick={() => onShop(shop.id)} onDoubleClick={area.enter ? opensWith(onOpen, area.id) : undefined}
              onPointerEnter={() => onHover(area.id)} title={`${name}: click for what it sells`} aria-label={`${name}, see what it sells`}>
              <ShopIcon className={zoom >= 5 ? "size-[15px]" : "size-3"} />
            </button>
          );
        })()}
        {/* More than one from here (a wild one and a gift, say): the others sit beside the first in small discs. */}
        {marker && zoom >= 1.6 && mine.slice(1, 3).map((extra, i) => (
          <span key={extra.key} aria-hidden className="map-extra" style={{ left: `${1.25 + i * 1.15}rem` }}>
            <PetSprite mon={extra} className="size-full" bare />
          </span>
        ))}
        {label && <span className={`map-label ${chosen ? "map-label-chosen" : ""}`}>{area.name}</span>}
      </div>,
    );
  }
  return <>{out}</>;
});

/** What gets a marker or a name at this zoom, so the map never gets crowded. */
function shows(area: MapArea, props: Pick<AreaProps, "zoom" | "selected" | "showSelected" | "found" | "matches" | "status" | "hovered">, parts: Map<number, number[]>) {
  const { zoom, selected, showSelected, found, matches, status, hovered } = props;
  // A part that is only a room of a building that has its marker has none of its own.
  if (area.pin === false) return { label: false, marker: false };
  const state = status(area.id);
  const partOf = (id: number) => (showSelected && id === selected) || found.has(id) || !!matches?.has(id);
  const chosen = partOf(area.id) || area.id === hovered || !!parts.get(area.id)?.some(partOf);
  const town = /City|Town|League/.test(area.name);
  const route = /^(Sea )?Route \d+$/.test(area.name);
  const interesting = state !== "none" && (state !== "open" || hasEncounters(area));
  // Big places entered by door are landmarks, named even from far away.
  const landmark = area.inside && /^(Mt\. Coronet|Great Marsh|Victory Road|Lake \w+|Spear Pillar|Wayward Cave)$/.test(area.name);
  return {
    label: chosen || landmark || (town && zoom >= 0.9) || (route && zoom >= 1.7) || (!area.inside && zoom >= 3.2) || (area.inside && zoom >= 5),
    marker: chosen || landmark || (!!area.enter && zoom >= INTERIOR_ZOOM) || (interesting && (!area.inside || zoom >= 1.8 || state !== "open")),
  };
}

/** The rest: other doors of places, items, buildings, shops and people. */
export const MapMarkers = memo(function MapMarkers(props: RestProps) {
  const { pack, zoom, selected, showSelected, found, matches, status, items, focusItems, shops, buildings, pickedMap, figures, figureFocus, onChoose, onOpen,
    onShop, onItem, onFigure, onOpenFigure } = props;
  const out: ReactNode[] = [];
  const names = useMemo(() => new Map(pack.areas.map((area) => [area.id, area.name])), [pack]);

  // A place with several doors: its other entrances, small dots in the place's own colour that select it. They show while the place is chosen,
  // searched for or pointed out, and from DOOR_ZOOM up wherever its marker is shown.
  for (const area of pack.areas) {
    if (!area.entrances?.length) continue;
    const focused = (showSelected && area.id === selected) || found.has(area.id) || !!matches?.has(area.id);
    // Whether its marker is shown at this zoom (the zoom only matters at a few steps, and a place's parts do not matter here).
    if (!focused && !(zoom >= DOOR_ZOOM && shows(area, { zoom, selected, showSelected, found, matches, status, hovered: null }, NO_PARTS).marker)) continue;
    const state = status(area.id);
    const chosen = showSelected && area.id === selected;
    area.entrances.forEach((door, n) => {
      if (!inside(props, door[0], door[1])) return;
      const key = `${area.id}:${n}`;
      // A door that opens into a room can be double-clicked to open it, to where that door puts you.
      const goes = !!onOpen && !!pack.submaps?.some((room) => room.id === door[2]);
      out.push(
        <Named key={key} className={`map-spot ${focused ? "z-20" : "z-10"}`} style={{ left: place(door[0], zoom), top: place(door[1], zoom) }} name={`${area.name} entrance`} nameClass={`map-label ${chosen ? "map-label-chosen" : ""}`}>
          {({ enter, leave }) => (
            <button type="button" onClick={() => onChoose(area.id, door)} onDoubleClick={goes ? opensWith(onOpen, area.id, door) : undefined} onPointerEnter={enter} onPointerLeave={leave}
              title={`${area.name}: entrance ${n + 1} of ${area.entrances!.length}${goes ? ", double-click to open its interior" : ""}`} aria-label={`${area.name}, entrance ${n + 1} of ${area.entrances!.length}`}
              className={`map-pin map-pin-${state} map-pin-inside map-door ${found.has(area.id) ? "area-found" : ""} ${chosen ? "map-pin-chosen" : ""}`} />
          )}
        </Named>,
      );
    });
  }

  // The chosen area's items show at any zoom; every other item waits until the map is close.
  const focus = new Set(focusItems);
  const shown = [...focusItems.filter((one) => one.at), ...(zoom >= 3 ? items.filter((one) => !focus.has(one)) : [])];
  shown.forEach((one, index) => {
    if (!one.at || !inside(props, one.at[0], one.at[1])) return;
    const text = `${one.name}${one.count > 1 ? ` x${one.count}` : ""}${one.note ? `: ${noteLine(one.note)}` : ""}`;
    out.push(
      // A button, so a click on the disc shows what it is (its page, over the map); the map's own dragging leaves buttons alone.
      <button key={`item-${index}`} type="button" disabled={!one.id || !onItem} onClick={() => onItem?.(one.id)} title={one.id && onItem ? `${text} (click for its page)` : text} aria-label={one.name}
        className="absolute z-[5] -translate-x-1/2 -translate-y-1/2 rounded-full enabled:hover:scale-110 disabled:cursor-default" style={{ left: place(one.at[0], zoom), top: place(one.at[1], zoom) }}>
        <img src={itemUrl(one.picture)} alt="" decoding="async"
          className={`sprite max-w-none ${zoom >= 3 ? "size-7" : "size-5"} rounded-full border-2 bg-[#ff9d2e]/45 p-px ${one.source === "hidden" ? "border-dashed border-white/90" : "border-white/55"}`} />
      </button>,
    );
  });

  // The buildings of a town or a route: a marker on each door that opens its interior (a shop's badge, below, stands for its building).
  for (const building of buildings) {
    const focused = (showSelected && building.area === selected) || found.has(building.area) || !!matches?.has(building.area);
    if (!focused && zoom < BUILDING_ZOOM) continue;
    building.doors.forEach((door, n) => {
      if (!inside(props, door[0], door[1])) return;
      if (shops.some((shop) => Math.hypot(shop.at[0] - door[0], shop.at[1] - door[1]) < SAME_DOOR)) return;
      out.push(
        <Named key={`building-${building.id}:${n}`} className={`map-spot ${focused ? "z-[7]" : "z-[5]"}`} style={{ left: place(door[0], zoom), top: place(door[1], zoom) }} name={building.name}>
          {({ enter, leave }) => (
            <button type="button" onClick={() => onChoose(building.area, door)} onDoubleClick={opensWith(onOpen, building.area, door)} onPointerEnter={enter} onPointerLeave={leave}
              title={`${building.name}: double-click to open its interior`} aria-label={`${building.name}, interior`}
              className={`map-building ${showSelected && pickedMap === door[2] && building.area === selected ? "map-building-chosen" : ""}`}>
              <NavIcon name={buildingArt(building.name)} className="size-3.5" />
            </button>
          )}
        </Named>,
      );
    });
  }

  // Shops, only once the map is close: from far away the markers would crowd it (the area's list opens the shop too).
  if (onShop && zoom >= SHOP_ZOOM) {
    // The shops that are the corner of a place's marker are drawn with it (AreaPins).
    const joined = new Set(pack.areas.flatMap((area) => { const shop = shopOfPin(area, shops, zoom); return shop ? [shop.id] : []; }));
    for (const shop of shops) {
      if (joined.has(shop.id) || !inside(props, shop.at[0], shop.at[1])) continue;
      const name = shopName(pack, shop);
      out.push(
        <button key={`shop-${shop.id}`} type="button" onClick={() => onShop(shop.id)} title={`${name}: click for what it sells, double-click for its interior`} aria-label={`${name}, see what it sells`}
          onDoubleClick={(event) => {
            const door = buildings.flatMap((building) => building.doors.map((one) => [building, one] as const)).find(([, one]) => Math.hypot(one[0] - shop.at[0], one[1] - shop.at[1]) < SAME_DOOR);
            if (door) opensWith(onOpen, door[0].area, door[1])(event);
          }}
          className="absolute z-[6] -translate-x-1/2 -translate-y-1/2 rounded-full hover:scale-110"
          style={{ left: place(shop.at[0], zoom), top: place(shop.at[1], zoom) }}>
          <ShopIcon className={zoom >= 5 ? "size-[15px]" : "size-2.5"} />
        </button>,
      );
    }
  }

  // The people worth looking for: a figure standing over the door of their building, named while the pointer is on them.
  if (onFigure) {
    for (const one of figures) {
      const focused = !!figureFocus?.has(one.id) || (showSelected && one.area === selected);
      if (!one.at || (!focused && zoom < FIGURE_ZOOM) || !inside(props, one.at[0], one.at[1])) continue;
      out.push(
        <Named key={`person-${one.id}`} className={`map-spot ${focused ? "z-[8]" : "z-[6]"}`} style={{ left: place(one.at[0], zoom), top: place(one.at[1], zoom) }} name={one.name} nameClass="map-label map-label-person">
          {({ enter, leave }) => (
            <button type="button" onClick={() => onFigure(one)} onDoubleClick={(event) => { event.stopPropagation(); onOpenFigure?.(one); }} onPointerEnter={enter} onPointerLeave={leave}
              title={`${one.name}: ${one.note} Double-click to see where they stand.`} aria-label={`${one.name}, ${names.get(one.area) ?? ""}`}
              className={`map-person map-person-door ${focused ? "map-person-focused" : ""}`}>
              <PersonSprite pack={pack} person={one} className="size-full" />
            </button>
          )}
        </Named>,
      );
    }
  }

  return <>{out}</>;
});

/** A place's parts do not matter to whether its entrances show: it is the place's own marker that decides. */
const NO_PARTS = new Map<number, number[]>();
