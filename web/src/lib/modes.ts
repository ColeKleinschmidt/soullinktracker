// The ways to play a challenge run, and what each is called and says of itself. The server holds the rules of the same table (tracker/catalogue.py): how many may play.
// Another kind of challenge (a Randomizer run, a Wedlock...) is one more entry here and there, and the screens that draw it.
export type RunMode = "nuzlocke" | "soullink";

export interface ModeInfo {
  title: string;
  /** Who plays it, in a few words, over the name on a card. */
  who: string;
  /** How many play it. */
  players: number;
  /** One line, for a card that offers it. */
  line: string;
  /** What it keeps, for the card's list. */
  keeps: string[];
}

export const MODES: Record<RunMode, ModeInfo> = {
  nuzlocke: {
    title: "Nuzlocke",
    who: "On your own",
    players: 1,
    line: "A run on your own. One Pokémon for each area, and a Pokémon that faints is lost for good.",
    keeps: ["The first Pokémon you meet in each area", "Your party and PC, read from the game", "A memorial for every Pokémon that falls", "Level cap, trainers and your rules"],
  },
  soullink: {
    title: "Soul Link",
    who: "With a partner",
    players: 2,
    line: "A Nuzlocke for two. Each Pokémon you catch is paired with your partner's, and when one faints the other is out too.",
    keeps: ["Everything a Nuzlocke keeps", "Pairs: yours with your partner's", "Both parties side by side", "Meeting, trading and battling in the game"],
  },
};

/** A run made before modes existed has none, and is a Soul Link (all that could be made). */
export const modeOf = (mode: string | null | undefined): RunMode => (mode === "nuzlocke" ? "nuzlocke" : "soullink");
