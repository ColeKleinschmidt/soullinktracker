// The encounter map: the game's own overworld, with what each player has caught,
// what's still open, and every area's wild Pokémon.
import { Loading } from "./Loading";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react";
import type { Pokemon } from "../types";
import { AreaPlate } from "./AreaPlate";
import { ownerOf } from "./data";
import { Icon } from "./icons";
import { hasEncounters, isSpecialCatch, speciesList, speciesName, useMapPack, partnerFeed, usePartnerPosition, type Door, type LoadedMap, type MapArea, type MapPack, type Person } from "./mapPack";
import { InteriorCard } from "./InteriorCard";
import { RoomBar } from "./RoomBar";
import { buildingById, entryOf, hasInterior, itemsIn, partsOf, peopleOf, roomById, roomLabel, roomsOf, roomsOfBuilding, targetOfDoor, targetOfPerson, useInside, type Target } from "./rooms";
import { MapView, type AreaStatus } from "./MapView";
import { Button, Chip, Choices, usePreview } from "./parts";
import { apiKind } from "./api";
import { PartnerFace } from "./PartnerMarker";
import { useTaken } from "./taken";
import { ItemIcon } from "../components/PokemonVisuals";
import { fuzzyIncludes } from "./fuzzy";
import { ShopIcon } from "./ShopIcon";
import { SubMapView } from "./SubMapView";
import { shopName } from "./ShopSheet";
import { groundItems, heldOf, ITEM_KINDS, itemWords, squash } from "./mapItems";
import { NavIcon } from "./NavIcon";
import { PersonSprite } from "./PersonSprite";
import { buildingArt } from "./AreaPlate";
import { bondFor, isSolo } from "./store";

import { allRows, fitsChoice, Fold, ITEM_PICTURES, type ItemChoice, ItemsHere, JumpBar, type MapFocus, monsByArea, RunHere, type Scope, Searching, Special, specialHolds, STATUS, Swarms, Wild, wildHolds } from "./Encounters";

const FILTERS = [["none", "None"], ["all", "All"], ["open", "Uncaught"], ["caught", "Caught"], ["missed", "Missed"]] as const;
type Filter = (typeof FILTERS)[number][0];

const KINDS = [["none", "None"], ["any", "All"], ["Wild", "Wild"], ["Gift", "Gift"], ["Egg", "Egg"], ["Static", "Static"],
  ["Trade", "Trade"], ["Honey tree", "Honey Tree"]] as const;
type Kind = (typeof KINDS)[number][0];

/** The game's own pictures for each kind: its items, and the pixel scenes drawn for the rest. */
const picture = (name: string) => <ItemIcon name={name} className="size-5" />;
const KIND_ICONS: Partial<Record<Kind, ReactNode>> = {
  Wild: <NavIcon name="grass" className="size-5 shrink-0" />,
  Gift: picture("Premier Ball"),
  Egg: picture("Mystery Egg"),
  Static: picture("Sprayduck"),
  Trade: picture("Pal Pad"),
  "Honey tree": picture("Honey"),
};
const STATUS_ICONS: Partial<Record<Filter, ReactNode>> = {
  open: picture("Poké Ball"),
  caught: <Icon name="check" className="size-4 text-good" />,
  missed: <Icon name="close" className="size-4 shrink-0" />,
};

/** The places a search found: one line of them, then how many more, which opens the rest in place (the same block growing,
    so every line is spaced alike). It floats over the map, so opening it never moves anything. */
function PlaceList({ pack, places, people = [], placeOf, selected, onSelect, onPerson }: {
  pack: LoadedMap["pack"]; places: MapArea[]; people?: Person[]; placeOf?: (id: number) => string; selected: number | null; onSelect: (id: number) => void; onPerson?: (person: Person) => void;
}) {
  const row = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState(places.length);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const list = row.current;
    if (!list) return;
    const measure = () => {
      const chips = [...list.children] as HTMLElement[];
      if (chips.length) setFit(chips.filter((chip) => chip.offsetTop === chips[0].offsetTop).length);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(list);
    return () => watch.disconnect();
  }, [places, people]);
  const more = people.length + places.length - fit;
  return (
    <div className={`relative flex items-start gap-2 border-b-[3px] border-ink p-2 ${open ? "bg-raised shadow-[0_8px_0_#10182c55]" : "bg-raised/95"}`}>
      <ul ref={row} className={`flex min-w-0 flex-1 flex-wrap gap-1.5 ${open ? "max-h-60 overflow-y-auto pb-1" : "h-8 overflow-hidden"}`}>
        {/* A person the search found: their figure, what they are and where. */}
        {people.map((one) => (
          <li key={`person-${one.id}`}>
            <Button className="h-7 py-0!" onClick={() => onPerson?.(one)} title={`${one.name}: ${one.note}`}>
              <PersonSprite pack={pack} person={one} className="size-6 shrink-0" />{one.name}<span className="text-muted">{placeOf?.(one.area)}</span>
            </Button>
          </li>
        ))}
        {places.map((one) => (
          <li key={one.id}>
            <Button className="h-7 py-0!" aria-pressed={one.id === selected} onClick={() => onSelect(one.id)}>{one.name}</Button>
          </li>
        ))}
        {!places.length && !people.length && <li className="leading-7 text-muted">Nothing matches.</li>}
      </ul>
      {(more > 0 || open) && (
        <Button className="h-7 shrink-0 py-0!" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Less" : `+${more}`}</Button>
      )}
    </div>
  );
}

/** The Shards a Shard tutor asks for a move, in words: "2 red, 4 blue and 2 yellow". */
function shardText(costs: number[]): string {
  const parts = costs.map((count, index) => [count, ["red", "blue", "yellow", "green"][index]] as const).filter(([count]) => count > 0).map(([count, colour]) => `${count} ${colour}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] ?? "";
}

/** The people worth looking for in an area (or the room chosen): who they are, what they do, what a tutor teaches, and a button to see where they stand. */
function PeopleHere({ pack, people, onOpen }: { pack: LoadedMap["pack"]; people: Person[]; onOpen: (person: Person) => void }) {
  return (
    <ul className="space-y-1.5">
      {people.map((one) => {
        const room = roomById(pack, one.sub[0]);
        const where = buildingById(pack, room?.building)?.name ?? (room ? roomLabel(pack, room) : "");
        return (
          <li key={one.id} className="space-y-1 rounded-lg border-2 border-line bg-white p-1.5">
            <button type="button" onClick={() => onOpen(one)} title="See where they stand" className="flex w-full items-center gap-2 text-left">
              <PersonSprite pack={pack} person={one} className="size-9 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{one.name}</span>
                {where && <span className="block truncate text-sm text-muted">{where}</span>}
              </span>
            </button>
            <p className="text-muted">{one.note}</p>
            {one.moves && (
              <ul className="flex flex-wrap gap-1">
                {one.moves.map(([name, ...costs]) => (
                  <li key={name} title={costs.length ? `${name}: ${shardText(costs)} Shards` : name} className="rounded-md border-2 border-line bg-raised px-1.5 text-sm">{name}</li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** "Your partner is here" at the top of the panel of the place they are in, with a button that takes you to them: their room, or their spot on the map. */
function PartnerHere({ pack, name, avatar, gender, room, onShow }: { pack: MapPack; name: string; avatar: string | null; gender?: number | null; room?: string; onShow: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border-2 border-[#ff5d8f] bg-[#fff0f5] py-1 pl-1.5 pr-1">
      <PartnerFace pack={pack} name={name} avatar={avatar} gender={gender} />
      <span className="min-w-0 flex-1 leading-tight">{name} is here{room ? <span className="block text-muted">{room}</span> : null}</span>
      <Button className="h-7 shrink-0 py-0!" onClick={onShow} title={room ? `Open ${room}, where ${name} is` : `Centre the map on ${name}`}>{room ? "Go to them" : "Show on map"}</Button>
    </div>
  );
}

function Loaded({ map, focus }: { map: LoadedMap; focus: MapFocus | null }) {
  const { state, openShop, openItemPage } = usePreview();
  const { pack } = map;
  // The partner, where their game says they are (needs the newest reader script and a pack built with `maps`).
  const partner = state.players.theirs;
  // Which map they are in: this screen is built again when it changes (a door) and not for each step, which only their marker draws (see `partnerFeed`).
  const partnerMap = usePartnerPosition(!!partner.location, partner.location);
  const partnerRoom = partnerMap == null ? undefined : roomById(pack, partnerMap);
  // The place they are in (a room's own place, or the map's), for the line "your partner is here" in that place's panel and the overworld marker's name.
  const partnerArea = partnerMap == null ? undefined : pack.areas.find((one) => one.id === (partnerRoom?.area ?? pack.maps?.[partnerMap]?.[0]));
  const partnerOnMap = partnerArea && { name: partner.name, avatar: partner.avatar_url, gender: partner.gender, place: partnerArea.name };
  // In a room, which one: their tile in it is drawn on that room's picture, and their chip in the bar marked.
  const partnerInRoom = partnerRoom ? { name: partner.name, avatar: partner.avatar_url, gender: partner.gender, map: partnerRoom.id } : null;
  const partnerPlace = partnerArea?.id;
  // The counter the panel's button raises to have the map centre on them.
  const [findPartner, setFindPartner] = useState(0);
  // When there is no marker, say why (the owner could not tell): no partner yet, their game not connected, a reader that sends no position, a spot the map cannot place.
  const alone = state.runs.find((run) => run.id === state.runId)?.partner === "No partner yet";
  // (None in the preview or in the example run: there the partner is made up and has no game to be reading.)
  // A Nuzlocke has no partner to find, so there is nothing to explain.
  const partnerNote = isSolo(state) || apiKind() === "preview" || apiKind() === "example" || partnerArea ? null
    : alone ? "No partner has joined this run yet."
      : partner.status === "waiting" ? `${partner.name}'s game isn't connected yet.`
        : partner.status === "stale" ? `Lost contact with ${partner.name}'s game.`
          : partner.status === "error" ? `${partner.name}'s game can't be read.`
            : partnerMap == null ? `${partner.name}'s game is connected but sends no position: they need the newest reader script.`
              : `${partner.name} is somewhere this map can't place (map ${partnerMap}).`;
  // (Compared without capitals or marks: an older saved run may have a place's name as an older build wrote it, "ROTOM's Room" for "Rotom's Room".)
  const byName = (name: string) => pack.areas.find((area) => squash(area.name) === squash(name))?.id;
  const mons = Object.values(state.mons);
  // Games and the pack number areas the same way, even where they spell names differently.
  const idOfPlace = (place: string) => mons.find((mon) => mon.met_location === place)?.met_location_id ?? byName(place);
  const everyItem = useMemo(() => groundItems(pack), [pack]);
  // Every species that can be met somewhere: in the wild, in a honey tree, as a gift or a static.
  const catchable = useMemo(() => new Set<number>(pack.areas.flatMap((one) => [
    ...one.tables.flatMap((table) => allRows(table).map(([species]) => species)), ...(one.special ?? []).map((special) => special.species)])), [pack]);
  // Asked for an item (from an evolution that needs one), the map opens searching for it, on the first place that has it.
  const askedItem = focus?.item ? everyItem.find((one) => squash(one.name).includes(squash(focus.item!))) : undefined;
  const [selected, setSelected] = useState<number | null>(() => askedItem?.area ?? (focus?.place ? idOfPlace(focus.place) : undefined) ?? byName("Route 201") ?? pack.areas[0]?.id ?? null);
  const [search, setSearch] = useState(focus?.item ?? "");
  // What the map panel shows: the overworld, or a room of the place chosen (see rooms.ts), with the item it was opened for, if any.
  const { inside, open: openRoom, enter, leave } = useInside(pack, everyItem, selected, setSelected, askedItem);
  // The interior the map points at without being in it: the door that was clicked (an entrance dot, a building), which the card and the panel beside the
  // map are about. The card is shown for each choice until it is put away.
  const [picked, setPicked] = useState<Target | null>(null);
  const [offerClosed, setOfferClosed] = useState<string | null>(null);
  /** Chooses a place by any other way than a marker's door. */
  const choosePlace = (id: number) => { setSelected(id); setPicked(null); };
  /** A marker was clicked on the map: its place is chosen, and the interior of its door, if it is one. */
  const pickDoor = (id: number, door?: Door) => { setSelected(id); setPicked(door ? targetOfDoor(pack, id, door) : null); };
  /** A marker was double-clicked: its interior opens, by that door if it is one. */
  const openDoor = (id: number, door?: Door) => {
    const target = door ? targetOfDoor(pack, id, door) : null;
    const one = pack.areas.find((area) => area.id === id);
    if (target) openRoom(target.map, target.at);
    else if (one) enter(one);
  };
  /** A person was clicked on the map or in the results: their building is chosen and its card is up. A double click (or the button in the panel) opens their room, with the
      tile they stand on in the middle. */
  const pickPerson = (person: Person) => { setSelected(person.area); setPicked(targetOfPerson(person)); };
  const openPerson = (person: Person) => openRoom(person.sub[0], [person.sub[1], person.sub[2]]);
  /** Opens a place from the bar over a room or a list in the panel (a row that says "open it", like a building's): by the door its own marker stands for, the Old Chateau's
      front hall for the Old Chateau. A place with no room is only chosen. */
  const goTo = (id: number) => {
    const one = pack.areas.find((area) => area.id === id);
    if (one && roomsOf(pack, id).length) enter(one);
    else choosePlace(id);
  };
  const [filter, setFilter] = useState<Filter>("none");
  const [kind, setKind] = useState<Kind>("none");
  // Which kind of item to look for. None at first, so the map stays readable.
  const [itemKind, setItemKind] = useState<ItemChoice>("none");
  const itemOptions: readonly (readonly [ItemChoice, string])[] = [
    ["none", "None"],
    ["all", "All"],
    ...ITEM_KINDS.map(([id, text]) => [id, `${text} ${everyItem.filter((one) => one.kind === id).length}`] as const),
    ["hidden", `Hidden ${everyItem.filter((one) => one.source === "hidden").length}`],
  ];

  const mine = useMemo(() => monsByArea(Object.values(state.mons).filter((mon) => ownerOf(mon.key) === "mine" && !isSpecialCatch(pack, mon))), [state.mons, pack]);
  /** Every Pokémon of yours by where it came from, the wild one first: gifts and statics keep their spot on the map, though they don't count as the area's catch. */
  const everyCatch = useMemo(() => {
    const found = monsByArea(Object.values(state.mons).filter((mon) => ownerOf(mon.key) === "mine"));
    for (const [id, list] of found) found.set(id, [...list].sort((a, b) => Number(isSpecialCatch(pack, a)) - Number(isSpecialCatch(pack, b))));
    return found;
  }, [state.mons, pack]);
  const status = (id: number): AreaStatus => {
    const caught = mine.get(id);
    if (caught) return caught.every((mon) => bondFor(state, mon.key)?.fallen) ? "fallen" : "caught";
    if (state.missed.mine.includes(id)) return "missed";
    const here = pack.areas.find((area) => area.id === id);
    return here && hasEncounters(here) ? "open" : "none";
  };

  /** With a kind chosen, only caught Pokémon of that kind keep their picture on the map. */
  const shownCatches = useMemo(() => {
    if (kind === "none" || kind === "any") return everyCatch;
    const fits = new Map<number, Pokemon[]>();
    for (const [id, list] of everyCatch) {
      const here = pack.areas.find((one) => one.id === id);
      const keep = list.filter((mon) => kind === "Wild"
        ? here?.tables.some((table) => allRows(table).some(([species]) => species === mon.species_id))
        : here?.special?.some((one) => one.kind === kind && one.species === mon.species_id));
      if (keep.length) fits.set(id, keep);
    }
    return fits;
  }, [kind, everyCatch, pack]);

  const asked = state.bonds.find((bond) => bond.id === focus?.bond);
  const found = new Set<number>((asked ? [asked.mine, asked.theirs].map((key) => state.mons[key].met_location_id) : [])
    .filter((id): id is number => id !== undefined));

  const query = search.trim().toLowerCase();
  const squashed = squash(query);
  /** What the search finds, exactly or, if that finds nothing, allowing for a typing slip. Items are found by kind and by name, the same way Pokémon are. */
  const look = (loose: boolean) => {
    const said = (text: string) => loose ? fuzzyIncludes(text.toLowerCase(), query) : text.toLowerCase().includes(query);
    const saidItem = (text: string) => loose ? fuzzyIncludes(itemWords(text).toLowerCase(), query) : squash(text).includes(squashed);
    const species = query ? speciesList(pack).filter(([, name]) => said(name)) : [];
    // Searching an item also finds the Pokémon that may hold it, to Thief it from them (only those that can be met anywhere).
    const heldBy = squashed ? [...catchable].filter((id) => heldOf(pack, id).some(([item]) => saidItem(item))) : [];
    const wanted = new Set([...species.map(([id]) => id), ...heldBy]);
    const itemsWanted = everyItem.filter((one) => (itemKind !== "none" && fitsChoice(itemKind, one)) || (squashed !== "" && saidItem(one.name)));
    const itemAreas = new Set(itemsWanted.map((one) => one.area));
    // The people worth looking for are found by what they are called and what else they go by ("forgetter" for the Move Deleter).
    const folk = query ? (pack.people ?? []).filter((one) => said(one.name) || one.words.some(said)) : [];
    const folkAreas = new Set(folk.map((one) => one.area));
    const hasKind = (area: MapArea) => kind === "none" || (kind === "any" ? area.tables.length > 0 || !!area.special?.length
      : kind === "Wild" ? area.tables.length > 0 : !!area.special?.some((one) => one.kind === kind));
    const matching = pack.areas.filter((area) => (filter === "none" || (filter === "all" ? status(area.id) !== "none" : status(area.id) === filter)) && hasKind(area)
      && (itemKind === "none" || itemAreas.has(area.id))
      && (!query || said(area.name) || itemAreas.has(area.id) || folkAreas.has(area.id)
        || area.tables.some((table) => allRows(table).some(([one]) => wanted.has(one)))
        || area.special?.some((one) => wanted.has(one.species))));
    return { heldBy, itemsWanted, matching, saidItem, folk };
  };
  const exact = look(false);
  const { heldBy, itemsWanted, matching, saidItem, folk } = query && !exact.matching.length ? look(true) : exact;
  const folkFound = useMemo(() => new Set(folk.map((one) => one.id)), [folk]);
  const taken = useTaken();
  // Items you already have are left off the map (they stay in the lists, ticked and greyed).
  const onMap = itemsWanted.filter((one) => one.at && !taken.has(one));
  const heldSet = heldBy.length ? new Set(heldBy) : null;
  // An empty search says every item's name, so only a typed one marks the items it names yellow.
  const searching = { query, held: heldSet, match: (item: string) => squashed !== "" && saidItem(item) };
  const matches = query || filter !== "none" || kind !== "none" || itemKind !== "none" ? new Set(matching.map((area) => area.id)) : null;

  const area = pack.areas.find((one) => one.id === selected);
  // With an item filter on and no Pokémon filter, an area shows only its items (of that kind); with a Pokémon filter and
  // no item filter, only its Pokémon. With both, or neither, it shows everything.
  const itemFilterOn = itemKind !== "none";
  const pokemonFilterOn = kind !== "none" || filter !== "none";
  const itemsOnly = itemFilterOn && !pokemonFilterOn;
  const pokemonOnly = pokemonFilterOn && !itemFilterOn;
  // Searching an item some wild Pokémon here hold: the area shows just those Pokémon (and the item itself, if it lies here).
  const heldMode = !!area && (wildHolds(area, heldSet) || specialHolds(area, heldSet));
  // Searching an item that lies in this area: the area shows just that item, and nothing else.
  const itemMode = !!area && squashed !== "" && everyItem.some((one) => one.area === area.id && saidItem(one.name));
  const narrowed = heldMode || itemMode;
  const areaItems = area ? everyItem.filter((one) => one.area === area.id && (!itemsOnly || fitsChoice(itemKind, one))
    && (!narrowed || saidItem(one.name))) : [];
  // The shops in this area, each opening its stock.
  const shopsHere = area && pack.dex?.shops ? (pack.shops ?? []).filter((shop) => shop.area === area.id) : [];
  // The rooms of the area, the place it is a part of if it is one, the places that are parts of it, and the room shown now (the lists beside the map
  // are that room's while one is shown).
  const roomsHere = roomsOf(pack, area?.id ?? null);
  const parentArea = area?.parent !== undefined ? pack.areas.find((one) => one.id === area.parent) : undefined;
  const partsHere = partsOf(pack, area?.id ?? null);
  const roomNow = inside && area && roomById(pack, inside.map)?.area === area.id ? roomById(pack, inside.map) : undefined;
  // What the card offers (the door that was chosen, else where the chosen place's own marker leads) and what the panel is about: the room shown, or the
  // building that was chosen in a town (a cave, a tower or a gym is the place itself).
  const target: Target | null = inside || !area ? null : picked?.area === area.id ? picked : hasInterior(pack, area) ? entryOf(pack, everyItem, area) : null;
  const targetRoom = target ? roomById(pack, target.map) : undefined;
  const targetBuilding = buildingById(pack, targetRoom?.building);
  const pickedRoom = picked && area && picked.area === area.id && area.squares.length ? roomById(pack, picked.map) : undefined;
  const scope: Scope | undefined = roomNow ? { label: roomLabel(pack, roomNow), rooms: [roomNow] }
    : pickedRoom ? { label: buildingById(pack, pickedRoom.building)?.name ?? roomLabel(pack, pickedRoom), rooms: roomsOfBuilding(pack, pickedRoom.building) } : undefined;
  const listedItems = scope ? areaItems.filter((one) => scope.rooms.some((room) => room.id === one.sub?.map)) : areaItems;
  const buildingsHere = (pack.buildings ?? []).filter((one) => one.area === area?.id);
  // The people worth looking for here (in the room or building chosen, if one is).
  const folkListed = area ? peopleOf(pack, area.id).filter((one) => !scope || scope.rooms.some((room) => room.id === one.sub[0])) : [];
  // Rooms of a place whose door has a marker of its own (a cave, a tower, a gym), and a place's own rooms that no building lists.
  const looseRooms = roomsHere.filter((one) => !buildingsHere.some((building) => building.id === one.building));
  const insideFold = !pokemonOnly && !narrowed && !itemsOnly && (buildingsHere.length > 0 || looseRooms.length > 0 || !!parentArea || partsHere.length > 0);
  // The parts of the panel there are to jump to, in the order they are shown.
  const sections: readonly (readonly [string, string])[] = [
    ...(!itemsOnly ? [["pokemon", "Pokémon"] as const] : []),
    ...(!pokemonOnly && listedItems.length > 0 ? [["items", "Items"] as const] : []),
    ...(!pokemonOnly && !narrowed && shopsHere.length > 0 ? [["shops", "Shops"] as const] : []),
    ...(!pokemonOnly && !itemsOnly && folkListed.length > 0 ? [["people", "People"] as const] : []),
    ...(insideFold ? [["inside", buildingsHere.length ? "Buildings" : "Interior"] as const] : []),
  ];
  const panel = useRef<HTMLDivElement>(null);
  const [jumpActive, setJumpActive] = useState("pokemon");
  /** Which part of the panel is at its top: the last whose start has been scrolled to (or the last, at the bottom). */
  const scrolled = (event: UIEvent<HTMLDivElement>) => {
    const box = event.currentTarget;
    const at = box.scrollTop + 16, bottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    const visible = [...box.querySelectorAll<HTMLElement>("[data-section]")];
    const now = bottom && box.scrollTop > 0 ? visible[visible.length - 1] : [...visible].reverse().find((one) => one.offsetTop <= at) ?? visible[0];
    if (now && now.dataset.section !== jumpActive) setJumpActive(now.dataset.section!);
  };
  const jumpTo = (id: string) => {
    const box = panel.current, target = box?.querySelector<HTMLElement>(`[data-section=${id}]`);
    if (!box || !target) return;
    setJumpActive(id);
    box.scrollTo({ top: Math.max(target.offsetTop - 8, 0), behavior: "smooth" });
  };
  const counts = pack.areas.reduce((all, one) => {
    const kind = status(one.id);
    return { ...all, [kind]: (all[kind] ?? 0) + 1 };
  }, {} as Partial<Record<AreaStatus, number>>);

  const section = (title: string, children: ReactNode) => (
    <section className="space-y-2">
      <h3 className="section-bar">{title}</h3>
      {children}
    </section>
  );

  return (
    <Searching.Provider value={searching}>
    <div className="map-screen">
      <section aria-label="Map" className="panel isolate flex min-h-0 flex-col overflow-hidden">
        {/* The search stays at the end of the first line. When there is no room, the two filter groups wrap among themselves, never the search. */}
        <div className="nav-title flex items-start gap-2 px-3 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-ink [text-shadow:none]">
            <Choices tight label="Kind of encounter" value={kind} onChange={(id) => setKind(id === kind ? "none" : id)} options={KINDS} icons={KIND_ICONS} />
            <span aria-hidden className="hairline h-7 shrink-0" />
            <Choices tight label="Show areas" value={filter} onChange={(id) => setFilter(id === filter ? "none" : id)} options={FILTERS} icons={STATUS_ICONS} />
          </div>
          <span aria-hidden className="hairline h-8 shrink-0" />
          {/* As tall as one filter bar beside it, and stretching to the end of the row. */}
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
            placeholder="Search…" aria-label="Search the map"
            className="min-w-28 flex-1 rounded-lg border-2 border-ink bg-white px-2.5 py-1 text-ink [text-shadow:none] placeholder:text-muted/60" />
        </div>
        {inside && <RoomBar pack={pack} map={inside.map} onOut={leave} onPlace={goTo} />}
        <div className="relative min-h-0 flex-1">
          {matches && <div className="absolute inset-x-0 top-0 z-30"><PlaceList pack={pack} places={matching} people={folk} placeOf={(id) => pack.areas.find((one) => one.id === id)?.name ?? ""} selected={selected} onSelect={choosePlace} onPerson={pickPerson} /></div>}
          {partnerNote && <p className="pointer-events-none absolute bottom-2 left-1/2 z-20 max-w-[calc(100%-6rem)] -translate-x-1/2 rounded-lg border-2 border-[#ff5d8f] bg-[#fff0f5]/95 px-2 py-0.5 text-center leading-tight">{partnerNote}</p>}
          {inside && <SubMapView pack={pack} inside={inside} items={everyItem} partner={partnerInRoom} onRoom={(map, at) => openRoom(map, at)} onOut={leave} />}
          {area && target && targetRoom && offerClosed !== `${area.id}:${target.map}` && (
            <InteriorCard key={`${area.id}:${target.map}`} pack={pack} items={everyItem} title={targetBuilding?.name ?? area.name} place={targetBuilding ? area.name : undefined}
              rooms={area.squares.length ? roomsOfBuilding(pack, targetRoom.building) : roomsOf(pack, targetRoom.area)} shown={targetRoom}
              parts={targetBuilding ? [] : partsHere.filter((one) => roomsOf(pack, one.id).length > 0)}
              onOpen={() => openRoom(target.map, target.at)} onPart={(part) => choosePlace(part.id)} onClose={() => setOfferClosed(`${area.id}:${target.map}`)} />
          )}
          {/* Kept while a room is shown (hidden): coming back finds the map where it was, with its pictures loaded, instead of building it again each time. */}
          <div className={inside ? "hidden" : "size-full"}><MapView map={map} selected={selected} showSelected={!matches} found={found} matches={matches} status={status} catches={shownCatches} items={onMap} focusItems={pokemonOnly ? [] : areaItems.filter((one) => !taken.has(one))} shops={pack.dex?.shops ? pack.shops : undefined} buildings={pack.buildings} pickedMap={picked?.map} onShop={openShop} onItem={openItemPage} people={partnerOnMap ? [partnerOnMap] : undefined} findPartner={findPartner}
            figures={pack.people} figureFocus={folkFound} onFigure={pickPerson} onOpenFigure={openPerson}
            onSelect={pickDoor} onOpen={openDoor} /></div>
        </div>
        {everyItem.length > 0 && (
          <div className="nav-title flex shrink-0 flex-wrap items-center gap-2 border-t-[3px] border-ink px-3 py-2">
            <span className="text-ink [text-shadow:none]">
              <Choices label="Kind of item" value={itemKind} onChange={(id) => setItemKind(id === itemKind ? "none" : id)}
                options={itemOptions} icons={ITEM_PICTURES} disabled={itemOptions.filter(([id]) => id !== "none" && id !== "all" && !everyItem.some((one) => fitsChoice(id, one))).map(([id]) => id)} />
            </span>
          </div>
        )}
        {/* One line, never two: the counts keep their size and what the search found takes the room that is left, shortened if it must be. */}
        <ul className="flex items-center gap-x-4 whitespace-nowrap border-t-[3px] border-ink px-3 py-1.5">
          {(["caught", "open", "missed", "fallen"] as const).map((kind) => (
            <li key={kind} className="flex shrink-0 items-center gap-1.5">
              <span aria-hidden className={`map-pin map-pin-${kind} !static !size-4 !translate-none`} />
              {STATUS[kind].label} <span className="text-muted">{counts[kind] ?? 0}</span>
            </li>
          ))}
          {/* What the search found, on the right, with a little divider before it and a pale yellow wash so it is easy to see. */}
          {(heldBy.length > 0 || itemsWanted.length > 0) && (
            <li className="ml-auto flex min-w-0 items-center justify-end gap-x-3">
              <span aria-hidden className="hairline h-6 shrink-0" />
              {heldBy.length > 0 && (
                <span className="flex min-w-0 items-center gap-1.5 rounded-md border-2 border-[#e0a800] bg-[#fff4cc] px-2 text-[#6b4d00]"
                  title={`Held by ${heldBy.map((id) => speciesName(pack, id)).join(", ")}: Thief it from them.`}>
                  <ItemIcon name={heldOf(pack, heldBy[0]).find(([item]) => saidItem(item))?.[0] ?? ""} className="size-5 shrink-0" held />
                  <span className="truncate">Held by {heldBy.slice(0, 3).map((id) => speciesName(pack, id)).join(", ")}{heldBy.length > 3 ? ` +${heldBy.length - 3}` : ""}</span>
                </span>
              )}
              {itemsWanted.length > 0 && (
                <span className="flex shrink-0 items-center gap-1.5 rounded-md border-2 border-[#e0a800] bg-[#fff4cc] px-2 text-[#6b4d00]"
                  title={onMap.length ? "Zoom in on the map to see them." : "None of them are on the overworld."}>
                  <ItemIcon name="Itemfinder" className="size-5" />
                  {itemsWanted.length} item{itemsWanted.length === 1 ? "" : "s"}, {onMap.length} on the map
                </span>
              )}
            </li>
          )}
        </ul>
      </section>

      <section aria-label={area?.name ?? "Area"} className="panel isolate flex min-h-0 flex-col overflow-hidden">
        {area ? (
          <>
            <div className="nav-title flex items-center justify-between gap-2 px-3 py-2">
              <AreaPlate name={area.name} />
              {!itemsOnly && <Chip className={`${STATUS[status(area.id)].chip} [text-shadow:none]`}>{STATUS[status(area.id)].label}</Chip>}
            </div>
            {/* One button for each part of the panel that is there (Pokémon, items, shops...) to jump to it, the one in view on. */}
            {sections.length > 1 && <JumpBar key={`jump-${area.id}`} sections={sections} active={sections.some(([id]) => id === jumpActive) ? jumpActive : sections[0][0]} onJump={jumpTo} />}
            <div key={`panel-${area.id}`} ref={panel} onScroll={scrolled} className="relative min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
              {partnerPlace === area.id && (
                <PartnerHere pack={pack} name={partner.name} avatar={partner.avatar_url} gender={partner.gender} room={partnerInRoom ? roomLabel(pack, roomById(pack, partnerInRoom.map)!) : undefined}
                  onShow={() => { if (partnerInRoom) { const spot = partnerFeed.get(); openRoom(partnerInRoom.map, spot ? [spot.x, spot.z] : null); } else { if (inside) leave(); setFindPartner((count) => count + 1); } }} />
              )}
              {!itemsOnly && (
                <div data-section="pokemon" className="space-y-4">
                  {!narrowed && section("Your run here", <RunHere area={area} focus={focus} />)}
                  {(!narrowed || (heldMode && wildHolds(area, heldSet))) && section(scope ? `Wild Pokémon in ${scope.label}` : "Wild Pokémon", <Wild key={`${area.id}-${heldMode ? heldBy.join(",") : ""}-${scope?.rooms.map((one) => one.id).join(",") ?? ""}`} map={map} area={area} scope={scope} />)}
                  {(!narrowed || (heldMode && specialHolds(area, heldSet))) && (area.special?.length ? section("Special encounters", <Special map={map} area={area} />) : null)}
                  {(!narrowed || heldMode) && <Swarms map={map} area={area} />}
                </div>
              )}
              {!pokemonOnly && listedItems.length > 0 && (
                <div data-section="items">
                  <Fold key={`${area.id}-${scope?.rooms.map((one) => one.id).join(",") ?? ""}`} defaultOpen title={scope ? `Items in ${scope.label}` : "Items here"} count={listedItems.length} icon={<ItemIcon name="Itemfinder" className="size-5" />}>
                    <ItemsHere items={listedItems} onRoom={(one) => openRoom(one.sub!.map, null, one)} />
                  </Fold>
                </div>
              )}
              {!pokemonOnly && !narrowed && shopsHere.length > 0 && (
                <div data-section="shops">
                  <Fold key={`shops-${area.id}`} defaultOpen title="Shops here" count={shopsHere.length} icon={<ShopIcon className="size-5" />}>
                    <ul className="space-y-1">
                      {shopsHere.map((shop) => (
                        <li key={shop.id}>
                          <button type="button" onClick={() => openShop(shop.id)} title="See what it sells"
                            className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-1.5 py-1 text-left hover:border-ink">
                            <ShopIcon className="size-5" />
                            <span className="min-w-0 flex-1 truncate text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{shopName(pack, shop)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </Fold>
                </div>
              )}
              {!pokemonOnly && !itemsOnly && folkListed.length > 0 && (
                <div data-section="people">
                  <Fold key={`people-${area.id}-${scope?.rooms.map((one) => one.id).join(",") ?? ""}`} defaultOpen title="People" count={folkListed.length} icon={<PersonSprite pack={pack} person={folkListed[0]} className="size-6" />}>
                    <PeopleHere pack={pack} people={folkListed} onOpen={openPerson} />
                  </Fold>
                </div>
              )}
              {insideFold && (
                <div data-section="inside">
                  <Fold key={`inside-${area.id}`} defaultOpen title={buildingsHere.length ? "Buildings" : "Interior"} count={buildingsHere.length + looseRooms.length + partsHere.length} icon={<Icon name="map" className="size-5" />}>
                    <div className="space-y-2">
                      {parentArea && (
                        <div className="flex items-center gap-2"><span className="shrink-0 text-muted">Part of</span><AreaPlate name={parentArea.name} slim title={`${parentArea.name}: open it`} onOpen={() => choosePlace(parentArea.id)} /></div>
                      )}
                      {/* The buildings, one to a row: its kind's picture, its name, how many rooms and items it has. */}
                      {buildingsHere.length > 0 && (
                        <ul className="space-y-1">
                          {buildingsHere.map((one) => {
                            const rooms = roomsOfBuilding(pack, one.id);
                            const lying = rooms.reduce((all, room) => all + itemsIn(everyItem, room.id).length, 0);
                            return (
                              <li key={one.id}>
                                <button type="button" onClick={() => openDoor(area.id, one.doors[0])} title={`Open ${one.name}`}
                                  className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-1.5 py-1 text-left hover:border-ink">
                                  <NavIcon name={buildingArt(one.name)} className="size-5 shrink-0" />
                                  <span className="min-w-0 flex-1 truncate">{one.name}</span>
                                  {rooms.length > 1 && <span className="shrink-0 text-sm text-muted">{rooms.length} rooms</span>}
                                  {lying > 0 && <span className="shrink-0 rounded-full bg-[#ff9d2e] px-1.5 text-sm text-ink" title={`${lying} item${lying === 1 ? "" : "s"}`}>{lying}</span>}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {looseRooms.length > 0 && (
                        <ul className="space-y-1">
                          {looseRooms.map((one) => {
                            const lying = itemsIn(everyItem, one.id).length;
                            return (
                              <li key={one.id}>
                                <button type="button" onClick={() => openRoom(one.id)} title={`${roomLabel(pack, one)}, ${area.name}`}
                                  className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-1.5 py-1 text-left hover:border-ink">
                                  <Icon name="map" className="size-5 shrink-0" />
                                  <span className="min-w-0 flex-1 truncate">{roomLabel(pack, one)}</span>
                                  {lying > 0 && <span className="shrink-0 rounded-full bg-[#ff9d2e] px-1.5 text-sm text-ink" title={`${lying} item${lying === 1 ? "" : "s"}`}>{lying}</span>}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {partsHere.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-muted">Includes</p>
                          <ul className="space-y-1">
                            {partsHere.map((one) => <li key={one.id}><AreaPlate name={one.name} slim fill title={`${one.name}: open it`} onOpen={() => goTo(one.id)} /></li>)}
                          </ul>
                        </div>
                      )}
                    </div>
                  </Fold>
                </div>
              )}
              {itemsOnly && !areaItems.length && <p className="text-muted">None of the chosen kind of item are here.</p>}
            </div>
          </>
        ) : <p className="p-4 text-muted">Choose an area on the map.</p>}
      </section>
    </div>
    </Searching.Provider>
  );
}

export function MapScreen({ focus = null }: { focus?: MapFocus | null }) {
  const { state } = usePreview();
  const { map, problem } = useMapPack(state.game);
  if (!map) {
    return <Loading label="Loading the map" problem={problem} />;
  }
  return <Loaded key={map.pack.fingerprint} map={map} focus={focus} />;
}
