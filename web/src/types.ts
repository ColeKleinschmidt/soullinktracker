// The shapes the server sends. See tracker/accounts.py and tracker/game_data.py.

import type { RunMode } from "./lib/modes";

export interface User {
  name: string;
  avatar_url: string | null;
}

export interface Run {
  id: string;
  name: string;
  /** A Nuzlocke on one's own, or a Soul Link of two. */
  mode: RunMode;
  /** The game it is played on, such as "platinum". */
  game: string;
  /** Null when there is nobody to invite: a Nuzlocke, or a Soul Link that is full. */
  invite: string | null;
  players: (User & { you: boolean })[];
}

export type Me =
  | { user: null }
  | {
    user: User; run: Run | null; player: string | null; admin?: boolean;
    /** Every run the player is in, the newest first, and the most they may be in. */
    runs: { id: string; name: string }[]; max_runs: number;
  };

/** What an invite link is for, before the player joins it. */
export interface InvitePeek {
  name: string;
  mode: RunMode;
  game: string;
  /** Who is in it already. */
  players: string[];
  joined: boolean;
  full: boolean;
  /** The player is in as many runs as they may be. */
  limit: boolean;
}

export type StatKey = "hp" | "attack" | "defense" | "speed" | "sp_attack" | "sp_defense";

export interface MoveDetail {
  name: string;
  type: string | null;
  category: "physical" | "special" | "status" | null;
  /** Damage that type strengths don't change. */
  fixed_damage: boolean;
  /** Null when the move has no set power, or can't miss. */
  power?: number | null;
  accuracy?: number | null;
  pp?: number | null;
}

export interface Pokemon {
  key: string;
  species_id: number;
  species: string;
  /** Shared by every Pokémon in one evolution family. */
  family?: number;
  nickname: string;
  is_egg: boolean;
  is_shiny: boolean;
  /** Which form it is in, as the game numbers them within the species (Rotom's Wash is 2, Giratina's Origin 1). Missing or 0: the first. */
  form?: number;
  gender?: "male" | "female" | "none";
  types: string[];
  level: number;
  nature: string;
  nature_raises?: StatKey | null;
  nature_lowers?: StatKey | null;
  ivs?: Record<StatKey, number>;
  evs?: Record<StatKey, number>;
  ability: string;
  /** Null for an egg. Missing from saves made before it was read. */
  friendship?: number | null;
  held_item: string | null;
  moves: string[];
  /** The same moves with their Generation 4 type and category. */
  move_details?: MoveDetail[];
  met_location_id?: number;
  met_location: string;
  met_level: number;
  egg_location: string | null;
  original_trainer: string;
  /** Most HP it can have. The only HP known for a Pokémon in the PC. */
  full_hp?: number;
  hp: number | null;
  max_hp: number | null;
  status: string | null;
  /** "traded": given to the partner in a trade (it comes back to "party" or "box" if it is traded back). */
  location: "party" | "box" | "missing" | "traded";
  box: number | null;
  slot: number | null;
}

export type GameStatus = "ok" | "waiting" | "stale" | "error";

/** Who is reading a player's game: the helper program, or the browser page with the Lua script's folder. */
export type GameVia = "helper" | "page" | "emulator";

export interface TrackerState {
  status: GameStatus;
  message: string;
  /** Who sent the game last, or absent before anything has been sent. */
  via?: GameVia | null;
  revision: string;
  trainer: { name: string; id: number } | null;
  unreadable: string[];
  pokemon: Pokemon[];
}

/** One of your Pokémon and one of your partner's, by identity. */
export interface Link {
  id: string;
  mine: string;
  theirs: string;
}

/** What a player may see of their partner's game. */
export type PartnerState = Pick<TrackerState, "status" | "revision" | "trainer" | "pokemon">;

/** `pokemon` is left out when nothing changed since the revision we asked about. */
export type Reply<State extends PartnerState> = Omit<State, "pokemon"> & { pokemon?: Pokemon[] };
