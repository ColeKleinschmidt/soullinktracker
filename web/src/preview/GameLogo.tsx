// The mark in the top bar: the app's own pin and name, flat on the bar (the owner, 2026-12-29, choosing the one slim row). The game's official logo is not used, and the game the
// run is on is named in the run's own button (its second line), not here.
import { GAMES, HACKS } from "../lib/catalogue";
import { NAME } from "../site/Brand";
import { gameProfile } from "./games";

/** What the app calls a game: "Pokémon Platinum" for a game of the series, the hack's own name for a hack. */
export const gameTitle = (game: string) => {
  const known = GAMES.find((one) => one.id === game);
  if (known) return `Pokémon ${known.title}`;
  return HACKS.find((one) => one.id === game)?.title ?? gameProfile(game).title;
};

export function GameLogo({ home }: {
  /** With a game player, the mark is the way Home (the game and the cards around it): pressing it goes there. */
  home?: { current: boolean; onClick: () => void };
}) {
  const picture = (
    <>
      <img src="/logo.svg" alt="" className="brand-pin" />
      <span className="brand-words"><span className="brand-name">{NAME}</span></span>
    </>
  );
  if (!home) return <div className="brand-plate">{picture}</div>;
  return (
    <button type="button" aria-label="Home" aria-current={home.current ? "page" : undefined} onClick={home.onClick} className="menu-home brand-plate">
      {picture}
    </button>
  );
}
