// Which Pokémon game the run is on, shown by its logo on a plate like the menu's.
import { gameProfile } from "./games";

export const gameTitle = (game: string) => gameProfile(game).title;

export function GameLogo({ game }: { game: string }) {
  const { logo, title } = gameProfile(game);
  const label = `Pokémon ${title} Version`;
  return (
    <div className="menu-bar grid place-items-center px-3!">
      {logo
        ? <img src={logo} alt={label} className="h-[5.25rem] w-auto group-data-[row=single]/bar:h-[4.4rem] max-sm:h-14" />
        : <p className="on-color">{label}</p>}
    </div>
  );
}
