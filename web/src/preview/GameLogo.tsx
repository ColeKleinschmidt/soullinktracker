// Which Pokémon game the run is on, shown by its logo on a plate like the menu's.
import { gameProfile } from "./games";

export const gameTitle = (game: string) => gameProfile(game).title;

export function GameLogo({ game, home }: {
  game: string;
  /** With a game player, the logo is the way Home (the game and the cards around it): pressing it goes there, and it is lit while the page is Home. */
  home?: { current: boolean; onClick: () => void };
}) {
  const { logo, title } = gameProfile(game);
  const label = `Pokémon ${title} Version`;
  const picture = logo
    ? <img src={logo} alt={label} className="h-[5.25rem] w-auto group-data-[row=single]/bar:h-[4.4rem] max-sm:h-14" />
    : <p className="on-color">{label}</p>;
  if (!home) return <div className="menu-bar grid place-items-center px-3!">{picture}</div>;
  return (
    <button type="button" aria-label="Home" aria-current={home.current ? "page" : undefined} onClick={home.onClick} className="menu-bar menu-home grid place-items-center px-3!">
      {picture}
    </button>
  );
}
