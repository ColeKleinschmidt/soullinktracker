// Everything that differs between games lives here, so adding a game or a ROM
// hack means adding a profile, not changing the screens. Screens must ask the
// run's profile and never assume Platinum.
//
// The map and wild encounters come from the game's map pack (mapPack.ts).
// Pokémon, moves and abilities are not listed here: the tracker reads each
// player's game and sends their names, types and numbers with the data.
import platinumLogo from "./assets/platinum-logo.webp";
import { GEN4_CHART, type TypeChart } from "./battle";

export interface GameProfile {
  /** The name stored with a run. */
  id: string;
  title: string;
  /** The logo shown in the top bar. Without one, the title is written out. */
  logo: string | null;
  generation: number;
  /** How types match up. A hack that adds Fairy needs its own chart. */
  chart: TypeChart;
  pc: { boxes: number; slots: number };
  /** Folder under the sprite site for this game's own still sprites, if any. */
  sprites: string | null;
  /** The starters, each as its whole evolution line, in the order the game offers them (Platinum: grass, fire, water). */
  starters: number[][];
}

const platinum: GameProfile = {
  id: "platinum",
  title: "Platinum",
  logo: platinumLogo, // Nintendo's, from Wikimedia Commons
  generation: 4,
  chart: GEN4_CHART,
  pc: { boxes: 18, slots: 30 },
  sprites: "pokemon/versions/generation-iv/platinum/",
  starters: [[387, 388, 389], [390, 391, 392], [393, 394, 395]],
};

/** A game that is mostly another one, such as a ROM hack of it. For example:
    `defineGame(platinum, { id: "renegade-platinum", title: "Renegade Platinum", chart: FAIRY_CHART })` */
export const defineGame = (base: GameProfile, changes: Partial<GameProfile> & Pick<GameProfile, "id" | "title">): GameProfile =>
  ({ ...base, logo: null, ...changes });

const GAMES: Record<string, GameProfile> = { platinum };

/** A run's game. An unknown one gets Platinum's rules under its own name. */
export const gameProfile = (id: string): GameProfile =>
  GAMES[id] ?? defineGame(platinum, { id, title: id });
