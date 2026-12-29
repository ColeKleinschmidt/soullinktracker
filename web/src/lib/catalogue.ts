// The DS games the site knows, from the one list the server uses too (tracker/data/games.json): which can be played now, and which are planned.
import data from "../../../tracker/data/games.json";

export interface CatalogueGame {
  id: string;
  title: string;
  /** The name written out in full. */
  full: string;
  generation: number;
  region: string;
  /** The game's own colour, for its tile. */
  color: string;
  status: "playable" | "planned";
}

export interface CatalogueHack {
  id: string;
  title: string;
  /** The game it is a hack of. */
  base: string;
  status: "playable" | "planned";
}

export const GAMES = data.games as CatalogueGame[];
export const HACKS = data.hacks as CatalogueHack[];

export const playable = () => GAMES.filter((game) => game.status === "playable");
export const planned = () => GAMES.filter((game) => game.status === "planned");

/** "Generation IV": how the list names a generation. */
export const generationName = (generation: number) => `Generation ${["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"][generation] ?? generation}`;

/** The games of each generation, in the order the list gives. */
export const byGeneration = (games: CatalogueGame[]) =>
  [...new Set(games.map((game) => game.generation))].map((generation) => ({ generation, games: games.filter((game) => game.generation === generation) }));
