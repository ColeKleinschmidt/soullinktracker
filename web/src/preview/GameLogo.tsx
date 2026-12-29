// The mark in the top bar: the app's own pin alone, flat on the bar (the owner, 2026-12-29: "that aligns more with the 1180px wide one"); the name is its tooltip and its accessible name. The
// game's official logo is not used, and the game the run is on is named in the run's own button, not here.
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
  const pin = <img src="/logo.svg" alt="" className="brand-pin" />;
  if (!home) return <div className="brand-plate" role="img" aria-label={NAME} title={NAME}>{pin}</div>;
  return (
    <button type="button" aria-label="Home" title="Home" aria-current={home.current ? "page" : undefined} onClick={home.onClick} className="menu-home brand-plate">
      {pin}
    </button>
  );
}
