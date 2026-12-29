// The mark in the top bar: the app's own pin and name, and a label for the game the run is on (the owner, 2026-12-28, choosing option B of the app's look:
// "instead of platinum it should say pokemon platinum"). The game's official logo is not used: the game is named in words, on a plate of its own colour.
import { GAMES, HACKS } from "../lib/catalogue";
import { NAME } from "../site/Brand";
import { gameProfile } from "./games";

/** What the app calls a game: "Pokémon Platinum" for a game of the series, the hack's own name for a hack. */
export const gameTitle = (game: string) => {
  const known = GAMES.find((one) => one.id === game);
  if (known) return `Pokémon ${known.title}`;
  return HACKS.find((one) => one.id === game)?.title ?? gameProfile(game).title;
};

/** The game's own colour (tracker/data/games.json), for the dot on its label; a hack takes the colour of the game it is made from. */
const gameColor = (game: string) => {
  const known = GAMES.find((one) => one.id === game) ?? GAMES.find((one) => one.id === HACKS.find((hack) => hack.id === game)?.base);
  return known?.color ?? "#7d889f";
};

export function GameLogo({ game, home }: {
  game: string;
  /** With a game player, the mark is the way Home (the game and the cards around it): pressing it goes there, and it is lit while the page is Home. */
  home?: { current: boolean; onClick: () => void };
}) {
  const picture = (
    <>
      <img src="/logo.svg" alt="" className="brand-pin" />
      <span className="brand-words">
        <span className="brand-name">{NAME}</span>
        <span className="brand-game"><i aria-hidden style={{ background: gameColor(game) }} />{gameTitle(game)}</span>
      </span>
    </>
  );
  if (!home) return <div className="menu-bar brand-plate">{picture}</div>;
  return (
    <button type="button" aria-label="Home" aria-current={home.current ? "page" : undefined} onClick={home.onClick} className="menu-bar menu-home brand-plate">
      {picture}
    </button>
  );
}
