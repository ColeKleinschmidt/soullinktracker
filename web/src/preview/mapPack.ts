// A game's map pack: built once from the game file (tools/build_map_pack.py),
// stored in the database and shared by everyone playing that game. The overworld
// itself is pictures drawn from the game's own models, fetched as they're needed.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { get } from "../api";
import { setFormPictures, setOwnPictures } from "../lib/sprites";
import { chartFromDex, type TypeChart } from "./battle";
import { gameProfile } from "./games";
import { apiBase } from "./api";

/** One Pokémon of the game's own data (tools/build_dex.py): what the Pokémon page shows. */
export interface DexSpecies {
  name: string;
  /** Base stats in the game's order: HP, Attack, Defense, Speed, Sp. Atk, Sp. Def. */
  stats: number[];
  types: string[];
  /** Ability numbers (names are in `Dex.abilities`). */
  abilities: number[];
  /** Hidden ability numbers, in games that have them (Generation 5 on). */
  hidden?: number[];
  catch: number;
  exp: number;
  /** Effort points it gives, in the same order as `stats`. */
  yield: number[];
  /** The items a wild one may hold (item numbers; 0 for none). */
  items: number[];
  /** The game's gender number: 0 always male, 254 always female, 255 none, otherwise the female chance is (n + 1) / 256. */
  gender: number;
  cycles: number;
  friendship: number;
  growth: string;
  eggs: string[];
  /** [level, move number] */
  learns: [level: number, move: number][];
  /** Which TMs and HMs it can learn: 1 to 92 are TMs, 93 to 100 are HMs 1 to 8. */
  machines: number[];
  /** Moves it can pass on by breeding (for an evolved Pokémon, its first stage's list holds them). */
  egg?: number[];
  /** Set for a Legendary, Mythical or pseudo-legendary Pokémon. */
  rarity?: "legendary" | "mythical" | "pseudo";
  /** [method, parameter, the species it becomes] */
  evolves: [method: number, param: number, target: number][];
}

export type DexMove = [name: string, type: string, category: string, power: number | null, accuracy: number | null, pp: number];

/** For a ROM hack: what it changed against the vanilla game it was made from (only what differs; absent for a vanilla game). */
export interface DexChanges {
  species: Record<string, {
    name?: [string, string]; stats?: [number[], number[]]; types?: [string[], string[]]; abilities?: [number[], number[]];
    catch?: [number, number]; exp?: [number, number]; yield?: [number[], number[]]; items?: [number[], number[]];
    gender?: [number, number]; cycles?: [number, number]; friendship?: [number, number]; growth?: [string, string]; eggs?: [string[], string[]];
    evolves?: [number[][], number[][]];
    /** Moves by level ([level, move]), by TM or HM (the machine number) and by breeding (the move). */
    learns?: { added: [number, number][]; removed: [number, number][] };
    machines?: { added: number[]; removed: number[] };
    egg?: { added: number[]; removed: number[] };
  }>;
  /** Move number to [the vanilla move, the hack's]. */
  moves: Record<string, [DexMove, DexMove]>;
}

export interface Dex {
  species: Record<string, DexSpecies>;
  changes?: DexChanges;
  moves: Record<string, DexMove>;
  /** The move each TM (92) and then each HM (8) teaches, as move numbers. */
  machines: number[];
  abilities: Record<string, string>;
  /** The friendship a Pokémon needs to evolve by it (220 in Generation 4). */
  evolveFriendship?: number;
  /** The game's own words for an ability, only where they differ from the vanilla game's (a hack reworded it) or there are no numbers for it. */
  abilityText?: Record<string, string>;
  /** What each vanilla ability does, with the numbers (1.5× Attack...). Absent for abilities a hack added. */
  abilityEffect?: Record<string, string>;
  /** What an ability does outside battle (the encounter changes of the Pokémon leading the party, egg hatching), shown on request. */
  abilityField?: Record<string, string>;
  items: Record<string, string>;
  /** Groups of moves an ability names, as move numbers: "ohko" (one-hit KO moves) and "drain" (moves that heal by damage dealt). */
  groups?: Record<string, number[]>;
  /** Each item's own words and its price: item number to [what it says, price]. */
  itemInfo?: Record<string, [text: string, price: number]>;
  /** Each move's own words, priority, chance of its extra effect (percent) and whether it makes contact (1): move number to [text, priority, chance, contact]. */
  moveInfo?: Record<string, [text: string, priority: number, chance: number, contact: number]>;
  /** What Pickup finds, and Honey Gather's chance: the common list (18 items, nine of them by level), the rare list (11, two by level), the percentages of the nine common then the two rare ones, and Honey Gather's chance for each ten levels. */
  pickup?: { common: number[]; rare: number[]; chances: number[]; honey: number[] };
  /** Forms with an entry of their own (Deoxys, Wormadam, Giratina, Shaymin, Rotom), by species number: the first form's name and the others. */
  forms?: Record<string, { base: string; forms: DexForm[] }>;
  /** The shops: the common stock (item and step), the places that sell it, the badges each step needs, and the shops with a stock of their own. */
  shops?: {
    common: [item: number, step: number][];
    commonPlaces: string[];
    stepBadges: number[];
    /** `unit` and `prices` (one for each of `items`): a shop that sells for something other than money, such as the Game Corner's prizes (coins) and the Battle Frontier's exchange (BP). */
    special: { place: string; label: string; items: number[]; unit?: string; prices?: number[] }[];
  };
  /** Pictures of the Pokémon a hack redrew, by species number, as data addresses (empty for the vanilla game). */
  ownSprites?: Record<string, string>;
  /** How the types match up in this game (tools/build_dex.py reads the game's own table): its types and every matchup that is not 1 (0, 0.5 or 2). Absent in older packs. */
  typeChart?: { types: string[]; effects: [attack: string, defend: string, times: number][] };
}

/** A shop on the map: a marker on its building's door, the area it is in, whether it sells the common stock, and which special stocks
    (numbers into dex.shops.special) it sells. */
export interface ShopMarker {
  id: number;
  at: [number, number];
  area: number;
  common: boolean;
  special: number[];
}

/** What a form changes about its species: its own stats, types, abilities and moves. The rest it shares. */
export interface DexForm {
  name: string;
  /** The number PokeAPI's picture of this form has. */
  art: number;
  stats: number[];
  types: string[];
  abilities: number[];
  learns: [level: number, move: number][];
  machines: number[];
  /** A Rotom form's move, which replaces one of its others. */
  formMove?: number;
}

/** [species, lowest level, highest level, chance in percent] */
export type EncounterRow = [number, number, number, number];

export interface GrassTable {
  rate: number;
  morning: EncounterRow[];
  day: EncounterRow[];
  night: EncounterRow[];
  /** What a swarm or the Poké Radar adds. */
  swarm: EncounterRow[];
  radar: EncounterRow[];
}

export interface WaterTable { rate: number; rows: EncounterRow[] }

/** One part of an area, such as a floor of a cave. */
export interface AreaTable {
  grass?: GrassTable;
  surf?: WaterTable;
  oldRod?: WaterTable;
  goodRod?: WaterTable;
  superRod?: WaterTable;
}

/** An encounter that isn't walking through grass or water. */
export interface SpecialEncounter {
  kind: "Gift" | "Egg" | "Static" | "Trade" | "Honey tree" | "Daily";
  species: number;
  low: number;
  high: number;
  /** What it takes, as the data names them (see Encounters.tsx for the wording). */
  conditions: string[];
  /** The item it holds, when the game fixes it (a trade: item number, 0 for none). Absent: what a wild one of its kind may hold. */
  held?: number;
  /** How to get it, for a gift or an egg (from Bulbapedia, tools/fetch_gift_notes.py). */
  note?: string;
}

/** A door, the same everywhere in a pack: the tile it stands on, the map it opens into and the tile you arrive at there. The arrival is there only
    when that map is a room; a door out to the overworld has none. Tiles are those of the picture the door is drawn on. */
export type Door = [x: number, y: number, map: number, ax?: number, ay?: number];

export interface MapArea {
  /** The number a Pokémon records for where it was met. */
  id: number;
  name: string;
  /** The squares of the overworld it covers. Caves and buildings cover none. */
  squares: [number, number][];
  /** The tile its label or entrance sits on. */
  at: [number, number] | null;
  /** For a part of another place (Spear Pillar in Mt. Coronet, the Battle Frontier's facilities in its hall, Old Chateau in Eterna Forest): that place's
      number. It has no marker of its own on the overworld (`at` is its parent's) and is found in its parent's rooms. */
  parent?: number;
  /** False for a part that is only a room of a building (or a stage of a cave) that has its marker: it has none of its own (`at` is its parent's), and is found through
      its parent's card, its rooms and the search. Absent: it has a marker. */
  pin?: boolean;
  /** The other doors of a place that has several (a mountain, a cave with a door at each end), as small dots that open the room they lead to.
      `at` is where its main marker is: on one door, or in the middle of the place when it has none of its own. */
  entrances?: Door[];
  /** The room the place's own marker opens into, and where you arrive in it: [map, x, y]. */
  enter?: [map: number, x?: number, y?: number];
  /** Reached through a door, so it's shown as a marker at the entrance. */
  inside: boolean;
  tables: AreaTable[];
  special?: SpecialEncounter[];
}

/** A trainer's Pokémon: species, level, four moves (0 for none), held item and ability (0 for none or not known). */
export type TrainerMon = [species: number, level: number, moves: number[], item: number, ability: number, nature?: number];

/** Everyone you can battle: their class, name, where they stand and what they carry. */
export interface TrainerPack {
  classes: string[];
  places: string[];
  /** [the game's number for them, class, name, place, [[species, level], ...]] */
  list: [number, number, string, number, TrainerMon[]][];
  /** The names of the moves, items and abilities used above, by number. */
  names?: { moves: Record<string, [name: string, type: string, category: string, power: number | null]>; items: Record<string, string>; abilities: Record<string, string> };
  /** Key trainers, in the order the story gets to them. */
  milestones: number[];
  /** The game's number for each row's trainer class, to find its picture: trainers/<number>.png and -icon.png. */
  classIds?: number[];
  /** The story's people play an intro when a fight opens, by the game's number for the class: `trainers/<number>-anim.png` is `n` cells of `w` by `h` side by side, and `play` is the intro as [cell, milliseconds], ending on the `rest` cell it stays on, after sliding in on the `arrive` cell. */
  anims?: Record<string, { n: number; w: number; h: number; rest: number; /** The cell they slide in with (a pack from before it was added: the intro's first). */ arrive?: number; /** Names the sheet's contents, for its address. */ v: string; play: [cell: number, ms: number][] }>;
  /** Trainers whose place needs a second look, by number, with the reason. */
  review?: Record<string, string>;
  /** Fights that are double battles: the first trainer's number, the class of the one beside them and how many Pokémon the first brings. */
  pairs?: Record<string, [cls: number, firstTeam: number]>;
  /** For a place with a longer name than its marker: the marker's name. */
  spots?: Record<string, string>;
  /** Fights that come in versions (the rival's, by which starter he has): the milestone's number, then every version's number. */
  variants?: Record<string, number[]>;
}

/** One room of a cave, tower or building that is not on the overworld: its matrix's picture (`sub_<matrix>.png`, `w` by `h` squares) and its doors. */
export interface SubMap {
  /** The game's number for the map (the same as in `pack.maps`). */
  id: number;
  /** The area it belongs to. */
  area: number;
  /** What the game calls the room, as a label ("1F", "B1F", "Mart", "Pokémon Center 2F"); older packs have none. */
  name?: string;
  matrix: number;
  w: number;
  h: number;
  /** How much of the picture is the room (0 to 1), not the dark ground round it: a room with little is a poor one to open on. */
  ink?: number;
  /** The tiles the room occupies in its picture, [left, top, right, bottom]: a house is a small part of its square, and is shown at its own size. */
  box?: [left: number, top: number, right: number, bottom: number];
  /** Which of its area's wild tables (`MapArea.tables`) the room has, if it has wild Pokémon. */
  table?: number;
  /** The building it is in (a `Building`'s number), for a room of a place with ground on the overworld: the floors of a Pokémon Center, the rooms of a cave, a house. */
  building?: number;
  /** How many tiles up the picture the ground is drawn (see `riseAt`): one number where it is the same everywhere, else one for each block of 4 by 4 tiles, in rows. Absent where level. */
  rise?: number | number[];
  /** Each door that is in this map's picture. */
  doors: Door[];
}

/** A building of a town or a route: a house, a shop, a Pokémon Center, a gate, a tower, a cave of a place with ground of its own. Each of its doors on the overworld
    is a marker that opens it. The rooms that make it up say so (`SubMap.building`). */
export interface Building {
  /** Its lowest room's map number. */
  id: number;
  /** The place it stands in. */
  area: number;
  /** What it is called: "Pokémon Center", "South House", "Mart", "Lost Tower". */
  name: string;
  doors: Door[];
}

/** A person worth looking for (a move tutor, the one who teaches a Pokémon a move it knew before, the one who makes it forget one): the building's door they are behind
    on the overworld, and where they stand in their room. Found by the search by their name and the other words they go by. */
export interface Person {
  id: number;
  /** What they do: "tutor", "relearner", "deleter". */
  kind: string;
  /** What they are called: "Move Tutor". */
  name: string;
  /** The place their building is in. */
  area: number;
  /** One line on what they do. */
  note: string;
  /** What else the search finds them by. */
  words: string[];
  /** The kind of person they are, by the number the game gives it (a hiker, an old woman): their picture is `npc_<sprite>.png` (four standing pictures side by side), and the way they
      face in their room (0 up, 1 down, 2 left, 3 right). Absent in a pack with no picture of them. */
  sprite?: number;
  facing?: number;
  /** Their room, and the tile they stand on in its picture: [map, x, y]. */
  sub: [map: number, x: number, y: number];
  /** The door of their building on the overworld. */
  at?: [number, number];
  /** What a tutor teaches: the move, then (for a tutor of Shards) what it costs in red, blue, yellow and green Shards. */
  moves?: [name: string, ...shards: number[]][];
}

/** A place's main marker and every other door it can be entered by, which a search brings into view together. */
export function spotsOf(area: MapArea): [number, number][] {
  return area.at ? [area.at, ...(area.entrances ?? []).map(([x, y]): [number, number] => [x, y])] : [];
}

export interface MapPack {
  format: number;
  game: string;
  fingerprint: string;
  /** The overworld's size in tiles. */
  width: number;
  height: number;
  square: number;
  /** Pixels per tile in each square's detailed picture, and in the overview. */
  detail: number;
  overview: number;
  /** The squares that have a picture. */
  have: [number, number][];
  areas: MapArea[];
  /** The rooms of caves, towers and buildings that are not on the overworld, each with a picture of its own (see `SubMap`). */
  submaps?: SubMap[];
  /** The buildings of towns and routes, with the doors that open them on the overworld. */
  buildings?: Building[];
  /** People worth looking for, each behind a door of a building and standing in a room. */
  people?: Person[];
  /** Pokémon that roam the region: [species, lowest level, highest level, what makes it start roaming (the data's condition names, as the special encounters have)]. A pack built
      before the conditions were kept has the first three only. */
  roaming: [number, number, number, string[]?][];
  /** By species number: the items a wild one may hold, and the chance of each. */
  held: Record<string, [item: string, chance: number][]>;
  /** Absent in packs built before trainers were added. */
  trainers?: TrainerPack;
  /** The sheet of repeated game tiles the map editor paints with (tileset.png), if the pack has one. */
  tileset?: { tile: number; columns: number; count: number } | null;
  /** Pictures the map editor has changed, by name, with a version that changes when they do. */
  edits?: Record<string, number>;
  /** Items lying in the world: [area, x, y, item number, how many, how, flag, rise, sub]; x and y are null inside a cave or building, where `sub` says which map it is in and where. `rise` is how many
      tiles up the picture the ground under it is drawn (the picture is tilted), so its disc is drawn that much higher; x and y stay the item's own tile. */
  items?: [area: number, x: number | null, y: number | null, item: number, count: number, how?: number, flag?: number | null, rise?: number | null, sub?: [map: number, x: number, y: number]][];
  /** A line of text for items that need one (who gives it, where it lies), by "area:item:x:y". */
  itemNotes?: Record<string, string>;
  /** The names of those items, by item number. */
  itemNames?: Record<string, string>;
  /** Items nobody can get in this game, by item number: why (an event that ended, a story item, one the game never gives out). */
  noSource?: Record<string, string>;
  /** How to get items the game's own data says nothing about (the fossils from the Underground, a berry from the Berry Master), by item number; from Bulbapedia. */
  itemWays?: Record<string, string>;
  /** The shops on the map (their stock is in dex.shops). */
  shops?: ShopMarker[];
  /** For each of the game's maps, by its number: [its area's number, 1 if it lies in the overworld]. Absent in older packs. */
  maps?: [number, number][];
  /** Where this pack's picture starts in the overworld's tiles (a player's x and z count from the overworld's corner). */
  origin?: [number, number];
  /** Every Pokémon's and move's facts from the game itself. Absent in packs built before the Pokémon pages. */
  dex?: Dex;
  /** By item number, for the TMs and HMs: [the move it teaches, that move's type]. */
  machines?: Record<string, [move: string, type: string]>;
  /** By species number: its name, evolution family and types. */
  species: Record<string, [name: string, family: number, types?: string[]]>;
}

export interface LoadedMap { pack: MapPack }

/** A species' name, from the game's own data (the pack's dex) when the pack has it, else from the pack's short table of the species it uses. */
export function speciesName(pack: Pick<MapPack, "dex" | "species">, id: number | string): string {
  return pack.dex?.species[String(id)]?.name ?? pack.species[String(id)]?.[0] ?? `#${id}`;
}

/** A species' types, the game's own when the pack has its dex (a hack may change them), else the pack's short table's. */
export function speciesTypes(pack: Pick<MapPack, "dex" | "species">, id: number | string): string[] {
  return pack.dex?.species[String(id)]?.types ?? pack.species[String(id)]?.[2] ?? [];
}

/** Every species of the game as [number, name]: all of the dex when the pack has it, else the species the pack uses. */
export function speciesList(pack: Pick<MapPack, "dex" | "species">): [number, string][] {
  return pack.dex ? Object.entries(pack.dex.species).map(([id, one]) => [Number(id), one.name])
    : Object.entries(pack.species).map(([id, one]) => [Number(id), one[0]]);
}

export function pictureUrl(pack: MapPack, name: string) {
  const version = pack.edits?.[name];
  return `${apiBase()}/map-picture?game=${encodeURIComponent(pack.game)}&fingerprint=${pack.fingerprint}&name=${name}${version ? `&v=${version}` : ""}`;
}

// A game's map never changes while the page is open, so each is fetched once.
const loaded = new Map<string, Promise<LoadedMap>>();
const resolved = new Map<string, LoadedMap>();

/** The game's pack if it has arrived, else undefined: for what only needs the pack when it is there, and cannot wait for it. */
export const loadedPack = (game: string): MapPack | undefined => resolved.get(game)?.pack;

function fetchMap(game: string): Promise<LoadedMap> {
  let pending = loaded.get(game);
  if (!pending) {
    pending = fetch(`${apiBase()}/map?game=${encodeURIComponent(game)}`).then(async (response) => {
      const reply = await response.json().catch(() => null);
      if (!response.ok || !reply) throw new Error(reply?.detail ?? "The map couldn't be loaded.");
      // The pictures of Pokémon the game redrew are drawn instead of the vanilla ones (nothing, in the vanilla game).
      setOwnPictures((reply as MapPack).dex?.ownSprites);
      // A Pokémon in another form (Wash Rotom, Origin Giratina) is drawn as that form: the dex knows their pictures' numbers.
      setFormPictures((reply as MapPack).dex?.forms);
      return { pack: reply as MapPack };
    });
    // A failure isn't remembered, so opening the screen again retries.
    pending.then((map) => { resolved.set(game, map); }, () => undefined);
    pending.catch(() => loaded.delete(game));
    loaded.set(game, pending);
  }
  return pending;
}

/** Starts fetching a game's map without waiting for anything to ask for it (a returning player's page does this before it has drawn anything). */
/** The game the player was last on, kept so the next visit can fetch its map at once. */
export const LAST_GAME = "soul-link-game";

export function preloadMap(game: string) {
  if (game) void fetchMap(game).catch(() => undefined);
}

/** The game's map pack: there on the very first render when it has arrived already (it used to start empty on every screen and fill in a moment later, so the level cap and the next key
 *  trainer came in after the rest of the page), else after it arrives. No game, no fetch. */
// The overworld's overview picture is 3840 by 3200 pixels (twelve million): drawn from an <img> it is decoded on the page's own thread at the first frame of the map (a freeze of the screen
// as it opens). As a bitmap it is decoded off to the side, and can be ready before the map is asked for (the pointer over the Map tab, `warmOverviews`), so the first frame has it.
const overviews = new Map<string, Promise<ImageBitmap | null>>();
const readyOverviews = new Map<string, ImageBitmap>();

/** The overview picture, if it has been decoded already. */
export const readyOverview = (pack: MapPack): ImageBitmap | undefined => readyOverviews.get(pictureUrl(pack, "overview.png"));

/** The overview picture, decoded (null when this browser cannot, or it could not be fetched). */
export function loadOverview(pack: MapPack): Promise<ImageBitmap | null> {
  const url = pictureUrl(pack, "overview.png");
  let pending = overviews.get(url);
  if (!pending) {
    pending = typeof createImageBitmap !== "function" ? Promise.resolve(null)
      : fetch(url).then((response) => (response.ok ? response.blob() : Promise.reject(new Error("no picture")))).then((blob) => createImageBitmap(blob))
        .then((bitmap) => { readyOverviews.set(url, bitmap); return bitmap; })
        // Not remembered when it failed, so the next ask tries again.
        .catch(() => { overviews.delete(url); return null; });
    overviews.set(url, pending);
  }
  return pending;
}

/** Decodes the overview of every map that has arrived (the pointer is over the Map tab, or it was just pressed). */
export function warmOverviews() {
  for (const { pack } of resolved.values()) void loadOverview(pack);
}

/** Fetches the overview's bytes into the browser's own cache, without decoding them (nothing is held in memory): done in idle time for everyone, so the decoding has nothing to wait for. */
export function fetchOverviews() {
  for (const { pack } of resolved.values()) void fetch(pictureUrl(pack, "overview.png")).then((response) => response.blob()).catch(() => undefined);
}

export function useMapPack(game: string): { map?: LoadedMap; problem?: string } {
  const known = resolved.get(game);
  const [late, setLate] = useState<{ game: string; map?: LoadedMap; problem?: string } | null>(null);
  useEffect(() => {
    if (!game || resolved.has(game)) return;
    let current = true;
    fetchMap(game).then(
      (map) => current && setLate({ game, map }),
      (error: Error) => current && setLate({ game, problem: error.message }));
    return () => { current = false; };
  }, [game]);
  const mine = late && late.game === game ? late : null;
  return useMemo(() => (known ? { map: known } : mine ? { map: mine.map, problem: mine.problem } : {}), [known, mine]);
}

/** How the types match up in this run's game: the game's own table when its pack has one (a hack may change it), else the profile's. */
export function useTypeChart(game: string): TypeChart {
  const { map } = useMapPack(game);
  const table = map?.pack.dex?.typeChart;
  return useMemo(() => (table ? chartFromDex(table) : gameProfile(game).chart), [table, game]);
}

/** Whether anything can be met here at all. */
/** Whether a Pokémon was given, stood in the world or was traded for where it was met, so it isn't that area's encounter. */
/** Where a player is on the map from their game's location: the tile outdoors (as last written by the game: when it left
 * the field for a battle or a menu), the area's marker inside a building or a cave. Null if the pack can't say. */
export function whereIs(pack: MapPack, location?: { map: number; x: number; z: number } | null): { area: MapArea; at: [number, number]; exact: boolean } | null {
  const entry = location && pack.maps?.[location.map];
  const room = location && pack.submaps?.find((one) => one.id === location.map);
  // In a room, the place is the room's (a gym is not its town), and the spot the door of the building it is in.
  const area = pack.areas.find((one) => one.id === (room?.area ?? entry?.[0]));
  if (!location || !entry || !area) return null;
  if (entry[1] === 1 && pack.origin) {
    const at: [number, number] = [location.x - pack.origin[0], location.z - pack.origin[1]];
    if (at[0] >= 0 && at[1] >= 0 && at[0] < pack.width && at[1] < pack.height) return { area, at, exact: true };
  }
  const door = room?.building === undefined ? undefined : pack.buildings?.find((one) => one.id === room.building)?.doors[0];
  if (door) return { area, at: [door[0], door[1]], exact: false };
  return area.at ? { area, at: area.at, exact: false } : null;
}

/** Where a player is in the game (see whereIs). */
export interface GameLocation { map: number; x: number; z: number; facing: number }

/** How often the partner's position is asked for: as often as the reader writes it (twice a second), so every sample is seen and the marker can walk steadily
 *  (partnerPlayback.ts plays them back in a line). A few dozen bytes each time, from the server's memory. */
const POSITION_POLL_MS = 500;

/** The positions the partner's game wrote lately, kept outside React so that a position that changes twice a second redraws the marker (which subscribes to it) and nothing else.
 *  The page used to hold it in its own state, and the whole map screen, with its lists, was built again for every step: that is the cost the marker's smoothness would have
 *  doubled (the owner: "smoother without lagging anything"). What the rest of the screen needs, which map they are in, changes only when they go through a door. Each position
 *  has the time the game wrote it and the time this page heard of it, so the marker can play them back at the pace they were taken and measure how late they arrive. */
export interface HeardPosition extends GameLocation { sampledAt: number; heardAt: number }
const MOST_KEPT = 40;
let log: HeardPosition[] = [];
let spot: HeardPosition | null | undefined;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const tell = () => listeners.forEach((listener) => listener());
const sameSpot = (a: GameLocation, b: GameLocation) => a.map === b.map && a.x === b.x && a.z === b.z && a.facing === b.facing;

export const partnerFeed = {
  /** The latest position, or null if the game says there is none, or undefined if nothing is known. */
  get: (): HeardPosition | null | undefined => spot,
  /** The positions written after the time `after` (this page's clock), oldest first. */
  since: (after: number): HeardPosition[] => log.filter((one) => one.sampledAt > after),
  /** Positions the server named, oldest first. Those already known (or older than what is) are left out, and so is one that is only the same place again: nothing is told, nothing draws. */
  add(positions: HeardPosition[]) {
    let changed = false;
    for (const one of positions) {
      const last = log[log.length - 1];
      if (last && (one.sampledAt <= last.sampledAt || sameSpot(last, one))) continue;
      log = [...log, one].slice(-MOST_KEPT);
      spot = one;
      changed = true;
    }
    if (changed) tell();
  },
  /** The game has no position (null), or nothing is known (undefined): the marker goes. */
  set(next: HeardPosition | null | undefined) {
    if (next) { partnerFeed.add([next]); return; }
    if (spot === next && log.length === 0) return;
    log = [];
    spot = next;
    tell();
  },
  subscribe,
};

/** Every position, for what draws the partner: it redraws for each. */
export const usePartnerSpot = () => useSyncExternalStore(subscribe, partnerFeed.get);

/** The partner's live position, asked for twice a second while this is on screen and the tab is visible: a few dozen bytes each time (from the site's own server, or the
 *  design preview's, which has a simulated partner: tools/simulate_partner.py). The answer names the last few steps with how long ago each was written, so a late answer
 *  loses none. `fallback` (from the run's own refresh) is used until the first answer. Returns only the number of the map they are in (null: no position; undefined: not
 *  known), so that the screen is built again when they go through a door and not for each step; what draws them takes the positions from `usePartnerSpot` and `partnerFeed`. */
export function usePartnerPosition(enabled: boolean, fallback?: GameLocation | null): number | null | undefined {
  const heard = useRef(false);
  useEffect(() => {
    heard.current = false;
    if (!enabled) { partnerFeed.set(undefined); return; }
    let stopped = false;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const answer = await get<{ location: GameLocation | null; age?: number | null; recent?: [number, number, number, number, number][] }>(`${apiBase()}/partner/position`);
        if (stopped) return;
        const now = performance.now();
        heard.current = true;
        if (!answer.location) { partnerFeed.set(null); return; }
        // The steps with their ages, or just the latest if the server is an older one.
        const steps: HeardPosition[] = answer.recent?.length
          ? answer.recent.map(([age, map, x, z, facing]) => ({ map, x, z, facing, sampledAt: now - age * 1000, heardAt: now }))
          : [{ ...answer.location, sampledAt: now - (answer.age ?? 0) * 1000, heardAt: now }];
        partnerFeed.add(steps);
      } catch { /* the run's own refresh still carries a coarse position */ }
    };
    void ask();
    const timer = setInterval(ask, POSITION_POLL_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [enabled]);
  // Until the first answer, the run's own (coarse) position stands in.
  useEffect(() => {
    if (enabled && !heard.current) {
      const now = performance.now();
      partnerFeed.set(fallback ? { ...fallback, sampledAt: now, heardAt: now } : undefined);
    }
  }, [enabled, fallback?.map, fallback?.x, fallback?.z, fallback?.facing]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = useSyncExternalStore(subscribe, () => (spot === undefined ? undefined : spot === null ? null : spot.map));
  return enabled ? live : undefined;
}

export const isSpecialCatch = (pack: MapPack, mon: { met_location_id?: number; species_id: number }) =>
  !!pack.areas.find((area) => area.id === mon.met_location_id)?.special
    ?.some((one) => one.species === mon.species_id && ["Gift", "Static", "Trade", "Egg"].includes(one.kind));

export const hasEncounters = (area: MapArea) => area.tables.length > 0 || !!area.special?.length;
