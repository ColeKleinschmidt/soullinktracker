// The rooms of a place: the caves, towers and buildings that are not on the overworld (see tools/map_rooms.py). What a place's rooms are, which ones make
// a building, which one to open on, where a door puts you, and the state of being inside one. The map panel shows either the overworld or a room; this
// says which.
import { useCallback, useEffect, useRef, useState } from "react";
import type { GroundItem } from "./mapItems";
import type { Building, Door, MapArea, MapPack, Person, SubMap } from "./mapPack";

/** Where a person is looking inside: the room, the tile to bring into the middle (where the door they took puts them), and the item they came for. */
export interface Inside {
  map: number;
  at: [number, number] | null;
  item: GroundItem | null;
}

/** An interior the map points at without being in it: the room a door opens into and the tile you arrive at. */
export interface Target {
  area: number;
  map: number;
  at: [number, number] | null;
}

/** The rooms that belong to an area, in the game's order. */
export const roomsOf = (pack: MapPack, area: number | null): SubMap[] =>
  (pack.submaps ?? []).filter((room) => room.area === area).sort((a, b) => a.id - b.id);

export const roomById = (pack: MapPack, map: number): SubMap | undefined => (pack.submaps ?? []).find((room) => room.id === map);

export const buildingById = (pack: MapPack, id: number | undefined): Building | undefined =>
  id === undefined ? undefined : pack.buildings?.find((one) => one.id === id);

/** The rooms of one building, in the game's order. */
export const roomsOfBuilding = (pack: MapPack, building: number | undefined): SubMap[] =>
  building === undefined ? [] : (pack.submaps ?? []).filter((room) => room.building === building).sort((a, b) => a.id - b.id);

/** The rooms to offer while one is shown. A place with ground on the overworld (a town, a route, Iron Island) is made of buildings, so these are the rooms
    of this building (a house is not offered with the cave beside it); a place with none (Mt. Coronet, Spear Pillar) is one interior, so all its rooms. */
export function siblingsOf(pack: MapPack, room: SubMap): SubMap[] {
  const area = pack.areas.find((one) => one.id === room.area);
  return area?.squares.length && room.building !== undefined ? roomsOfBuilding(pack, room.building) : roomsOf(pack, room.area);
}

/** What a room is called: the game's own name for it, or its place among its area's rooms where a pack has none. */
export function roomLabel(pack: MapPack, room: SubMap): string {
  if (room.name) return room.name;
  const siblings = roomsOf(pack, room.area);
  return siblings.length > 1 ? `Room ${siblings.findIndex((one) => one.id === room.id) + 1}` : "Interior";
}

/** The tile a door puts you on in the room it opens into, if it says. */
export const landingOf = (door: Door): [number, number] | null => (door[3] === undefined || door[4] === undefined ? null : [door[3], door[4]]);

/** How many tiles up the picture of a room the ground at the tile (x, y) is drawn, so a player standing there is drawn on it. */
export function riseAt(room: SubMap, x: number, y: number): number {
  if (room.rise === undefined) return 0;
  if (typeof room.rise === "number") return room.rise;
  return room.rise[Math.floor(y / 4) * room.w * 8 + Math.floor(x / 4)] ?? 0;
}

/** The places that are parts of this one (Spear Pillar of Mt. Coronet): found through its rooms, with no marker of their own. */
export const partsOf = (pack: MapPack, area: number | null): MapArea[] => pack.areas.filter((one) => one.parent === area);

/** The people worth looking for (move tutors and the like) in an area, or in one room of it. */
export const peopleOf = (pack: MapPack, area: number | null, map?: number): Person[] =>
  (pack.people ?? []).filter((one) => one.area === area && (map === undefined || one.sub[0] === map));

/** The target that is a person's room, with the tile they stand on in the middle. */
export const targetOfPerson = (person: Person): Target => ({ area: person.area, map: person.sub[0], at: [person.sub[1], person.sub[2]] });

/** How many of the world's items lie in a room. */
export const itemsIn = (items: GroundItem[], map: number): GroundItem[] => items.filter((one) => one.sub?.map === map);

/** Whether a place's marker has an interior behind it: it has rooms, and either no ground of its own on the overworld (a cave, a tower, a gym), or parts
    that are only found inside it, or doors of its own. A town's houses are buildings with markers of their own, not offered every time it is chosen. */
export function hasInterior(pack: MapPack, area: MapArea | undefined): boolean {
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

/** Where a place's own marker leads: the room its nearest door opens into, at the tile where you arrive; else the room to open on. */
export function entryOf(pack: MapPack, items: GroundItem[], area: MapArea): Target | null {
  const [map, x, y] = area.enter ?? [];
  if (map !== undefined && roomById(pack, map)) return { area: area.id, map, at: x === undefined || y === undefined ? null : [x, y] };
  const first = firstRoom(pack, items, area.id);
  return first ? { area: area.id, map: first.id, at: null } : null;
}

/** The interior a door leads to, if it leads to a room this pack has. */
export function targetOfDoor(pack: MapPack, area: number, door: Door): Target | null {
  return roomById(pack, door[2]) ? { area, map: door[2], at: landingOf(door) } : null;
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
  /** Opens a place's own marker: the room its nearest door leads to. */
  const enter = useCallback((area: MapArea) => {
    const way = entryOf(pack, items, area);
    if (way) open(way.map, way.at);
  }, [pack, items, open]);
  const leave = useCallback(() => setInside(null), []);
  return { inside, open, enter, leave };
}

/** The room to show on choosing a part of another place, or null for anything with a place of its own on the overworld: the one its own entrance opens (the Old
    Chateau's front hall, not the back room with the most items in it). */
function partEntry(pack: MapPack, items: GroundItem[], selected: number | null): Inside | null {
  const area = pack.areas.find((one) => one.id === selected);
  const way = area?.parent !== undefined ? entryOf(pack, items, area) : null;
  return way ? { map: way.map, at: way.at, item: null } : null;
}
