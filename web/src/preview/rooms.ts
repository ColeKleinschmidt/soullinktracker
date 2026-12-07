// The rooms of a place: the caves, towers and buildings that are not on the overworld (see tools/map_rooms.py). What a place's rooms are, which one to
// open on, where a door puts you, and the state of being inside one. The map panel shows either the overworld or a room; this says which.
import { useCallback, useEffect, useRef, useState } from "react";
import type { GroundItem } from "./mapItems";
import type { MapArea, MapPack, SubMap } from "./mapPack";

/** Where a person is looking inside: the room, the tile to bring into the middle (where the door they took puts them), and the item they came for. */
export interface Inside {
  map: number;
  at: [number, number] | null;
  item: GroundItem | null;
}

/** The rooms that belong to an area, in the game's order. */
export const roomsOf = (pack: MapPack, area: number | null): SubMap[] =>
  (pack.submaps ?? []).filter((room) => room.area === area).sort((a, b) => a.id - b.id);

export const roomById = (pack: MapPack, map: number): SubMap | undefined => (pack.submaps ?? []).find((room) => room.id === map);

/** What a room is called: the game's own name for it, or its place among its area's rooms where a pack has none. */
export function roomLabel(pack: MapPack, room: SubMap): string {
  if (room.name) return room.name;
  const siblings = roomsOf(pack, room.area);
  return siblings.length > 1 ? `Room ${siblings.findIndex((one) => one.id === room.id) + 1}` : "Inside";
}

/** The places that are parts of this one (Spear Pillar of Mt. Coronet): found through its rooms, with no marker of their own. */
export const partsOf = (pack: MapPack, area: number | null): MapArea[] => pack.areas.filter((one) => one.parent === area);

/** How many of the world's items lie in a room. */
export const itemsIn = (items: GroundItem[], map: number): GroundItem[] => items.filter((one) => one.sub?.map === map);

/** Whether a place's marker can be taken inside: it has rooms, and either no ground of its own on the overworld (a cave, a tower), or parts that
    are only found inside it, or doors of its own. A town's houses are reached from its list of rooms, not offered every time it is chosen. */
export function canEnter(pack: MapPack, area: MapArea | undefined): boolean {
  return !!area && roomsOf(pack, area.id).length > 0 && (area.squares.length === 0 || !!area.entrances?.length || partsOf(pack, area.id).length > 0);
}

/** The room a place opens on when no door says: the one with the most items in it (what you came to see), then the one with the most of the room in
    its picture, then the first. */
export function firstRoom(pack: MapPack, items: GroundItem[], area: number | null): SubMap | undefined {
  const score = (room: SubMap) => [itemsIn(items, room.id).length, (room.ink ?? 0) * room.w * room.h];
  return roomsOf(pack, area).reduce<SubMap | undefined>((best, room) => {
    if (!best) return room;
    const [lying, size] = score(room), [bestLying, bestSize] = score(best);
    return lying > bestLying || (lying === bestLying && size > bestSize * 1.2) ? room : best;
  }, undefined);
}

/** Where a place's own marker takes you: the room its nearest door opens into, at the tile where you arrive; else the room to open on. */
export function entryOf(pack: MapPack, items: GroundItem[], area: MapArea): Inside | null {
  const [map, x, y] = area.enter ?? [];
  if (map !== undefined && roomById(pack, map)) return { map, at: x === undefined || y === undefined ? null : [x, y], item: null };
  const first = firstRoom(pack, items, area.id);
  return first ? { map: first.id, at: null, item: null } : null;
}

/** The state of being inside: which room the panel shows (null: the overworld), and the ways in and out. `select` chooses a place on the map. */
export function useInside(pack: MapPack, items: GroundItem[], selected: number | null, select: (id: number) => void, asked: GroundItem | undefined) {
  const [inside, setInside] = useState<Inside | null>(() => {
    if (asked?.sub) return { map: asked.sub.map, at: null, item: asked };
    return partEntry(pack, items, selected);
  });
  /** Choosing a place that is only a part of another (Old Chateau, Spear Pillar) shows its first room: there is nothing of it on the overworld. */
  const lastSelected = useRef(selected);
  useEffect(() => {
    if (lastSelected.current === selected) return;
    lastSelected.current = selected;
    setInside((now) => (now && roomById(pack, now.map)?.area === selected ? now : partEntry(pack, items, selected)));
  }, [selected, pack, items]);

  /** Shows a room: its place is chosen too, so the panel beside the map is that place's. */
  const open = useCallback((map: number, at: [number, number] | null = null, item: GroundItem | null = null) => {
    const room = roomById(pack, map);
    if (!room) return;
    lastSelected.current = room.area;
    select(room.area);
    setInside({ map, at, item });
  }, [pack, select]);
  /** Takes a place's own marker: the room its nearest door opens into. */
  const enter = useCallback((area: MapArea) => {
    const way = entryOf(pack, items, area);
    if (way) open(way.map, way.at);
  }, [pack, items, open]);
  const leave = useCallback(() => setInside(null), []);
  return { inside, open, enter, leave };
}

/** The room to show on choosing a part of another place, or null for anything with a place of its own on the overworld. */
function partEntry(pack: MapPack, items: GroundItem[], selected: number | null): Inside | null {
  const area = pack.areas.find((one) => one.id === selected);
  const first = area?.parent !== undefined ? firstRoom(pack, items, area.id) : undefined;
  return first ? { map: first.id, at: null, item: null } : null;
}
