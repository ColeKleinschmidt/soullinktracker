// The shapes the preview's screens work with. All of the run's data comes from
// the database, through tools/preview_server.py. Nothing about it is stored here.
import type { Link, PartnerState, Pokemon } from "../types";
import type { RunMode } from "../lib/modes";
import type { IconName } from "./icons";

export type Owner = "mine" | "theirs";

/** What is remembered about a pair that fell. */
export interface Fall {
  /** When it was marked, as the database recorded it. */
  at: string;
  date: string;
  /** Whose Pokémon fainted first, which is whose fault it was. Null if nobody knows. */
  first: Owner | null;
  /** Each half as it was when it fell. */
  mons: Record<Owner, Pokemon>;
}

export interface Bond {
  id: string;
  mine: string;
  theirs: string;
  /** Where the pair was met, as the games recorded it. */
  place: string;
  linkedAt: string;
  /** Set once a player confirms the pair has fallen. */
  fallen?: Fall;
}

export interface Moment {
  id: string;
  icon: IconName;
  text: string;
  /** The date it happened on, in full. */
  day: string;
  /** The date and time. */
  when: string;
}

/** The soul link rules of one run. */
export interface Rules {
  // The tracker applies these.
  /** Mark a pair as fallen as soon as either half faints. */
  autoFall: boolean;
  /** Faints before either player has caught a second Pokémon don't count. */
  ignoreEarlyDeaths: boolean;
  /** Link what both players met in one area, without being asked. */
  autoLink: boolean;
  typeClause: boolean;
  shinyExemption: boolean;
  dupesWarning: boolean;
  nicknameWarning: boolean;
  /** 0 for none. */
  levelCap: number;
  /** Whether there is a level cap. It is always the next gym leader, Elite Four member or champion's top level. */
  levelCapAuto: boolean;
  /** Show the key trainers you have not beaten (picture, name, class, team, place). Off hides every one behind question marks. */
  showKeyTrainers: boolean;
  // The players' own agreements. The tracker can't check them.
  firstEncounter: boolean;
  staticsCount: boolean;
  giftsCount: boolean;
  tradesAllowed: boolean;
  /** Whether the two players may trade Pokémon with each other in the game (on until they turn it off). */
  partnerTrades: boolean;
  /** Whether the two players may battle each other in the game (on until they turn it off). */
  partnerBattles: boolean;
  setMode: boolean;
  noBattleItems: boolean;
  wipeEndsRun: boolean;
}

/** One player: their account, and what the tracker read from their game. */
/** One Pokémon of the party that beat a trainer, as the tracker kept it. */
export interface WonWith {
  key: string;
  species_id: number;
  species: string;
  nickname: string;
  level: number;
  is_shiny: boolean;
  is_egg: boolean;
  gender: string;
  form: number;
  types: string[];
  held_item: string | null;
  moves: string[];
  hp: number | null;
  max_hp: number | null;
}

export interface PlayerData {
  name: string;
  avatar_url: string | null;
  status: PartnerState["status"];
  /** What the tracker says about the game, such as why it isn't being read. */
  message?: string;
  /** Who is reading this player's game: the helper program, or the browser page with the Lua script's folder. Absent before anything is sent. */
  via?: "helper" | "page" | "emulator" | null;
  trainer: PartnerState["trainer"];
  /** The numbers of the trainers beaten, from the game's flags. Absent if the reader doesn't send them. */
  defeated?: number[];
  /** What this player named their rival in the game, when the reader sends it. */
  rival?: string | null;
  /** 0 for a boy (Lucas), 1 for a girl (Dawn), when the reader sends it: which head icon marks them on their partner's map. */
  gender?: number | null;
  /** Where this player is in the game: the map's number, and the tile (see whereIs in mapPack.ts). Absent if the reader doesn't send it. */
  location?: { map: number; x: number; z: number; facing: number } | null;
  /** The numbers of the game's flags for items picked up off the ground (a ball's own flag is in the pack's item row). */
  item_flags?: number[] | null;
  /** The handed-over items the game has recorded as given, each as "area:item" (the pack's row numbers). Absent for a save read before these were kept. */
  gifts?: string[] | null;
  /** The numbers of the items this player has ever had in their bag or held by a Pokémon (only added to, so a key item stays "had" after it is handed over). Absent for a reader that doesn't send the bag. */
  items_seen?: number[] | null;
  /** For each trainer beaten while the tracker was watching, by the game's trainer number: the party that won. */
  beaten_with?: Record<string, WonWith[]> | null;
  pokemon: Pokemon[];
}

export interface RunSummary {
  id: string;
  name: string;
  game: string;
  mode: RunMode;
  /** The partner's name; "No partner yet" for a Soul Link nobody has joined, and nothing for a Nuzlocke. */
  partner: string;
}

/** A Pokémon of a Nuzlocke that fell, as it was when it fell. */
export interface Grave {
  id: string;
  at: string;
  mon: Pokemon;
}

export interface RunData {
  runs: RunSummary[];
  run: { id: string; name: string; game: string; mode: RunMode };
  rules: Rules;
  /** False until the players have agreed on a new run's rules. */
  rulesSet: boolean;
  /** Areas each player marked as a lost encounter, by the game's area number. */
  missed: Record<Owner, number[]>;
  me: PlayerData;
  partner: PlayerData;
  links: (Link & {
    created_at: string;
    fallen: { at: string; first: Owner | null; mine: Pokemon; theirs: Pokemon } | null;
  })[];
  /** A Nuzlocke's Pokémon that fell, oldest first (a Soul Link has none: its pairs fall). */
  fallen?: Grave[];
}

// Screens know which player a Pokémon belongs to from its key.
export const keyFor = (owner: Owner, gameKey: string) => `${owner}:${gameKey}`;
export const gameKey = (key: string) => key.slice(key.indexOf(":") + 1);
export const ownerOf = (key: string): Owner => (key.startsWith("mine:") ? "mine" : "theirs");

/** The partner's name. Set as each reply arrives, before anything is drawn. */
export let PARTNER = "Partner";
export const setPartnerName = (name: string) => { PARTNER = name; };
