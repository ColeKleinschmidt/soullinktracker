// The game picker of the new-run page: every DS game the site knows, by generation. A game that is built is a tile to choose; one that is planned is shown, so you can see
// what is coming, and cannot be chosen. The list is tracker/data/games.json, which the server checks a run's game against too (the owner, 2026-12-28: "a supported games list
// and maybe a game picker like link cable app does"). Tiles are plain type on the game's own colour: no game art or logos are used. They are the start page's tiles (landing.css),
// made choosable: a real radio button under each, so the keyboard and screen readers have the choice for free.
import type { CSSProperties } from "react";
import { GAMES, HACKS, byGeneration, generationName, type CatalogueGame } from "../lib/catalogue";

function Tile({ game, chosen, onChoose }: { game: CatalogueGame; chosen: boolean; onChoose: (id: string) => void }) {
  const style = { "--c": game.color } as CSSProperties;
  if (game.status !== "playable") {
    return (
      <li className="lp-game soon" style={style} title={`${game.full} is planned: it can't be played here yet.`}>
        <b>{game.title}</b>
        <span className="region">{game.region}</span>
        <span className="st">Planned</span>
      </li>
    );
  }
  return (
    <li className="lp-game lp-pick" style={style}>
      <input type="radio" name="game" id={`game-${game.id}`} className="lp-radio" checked={chosen} onChange={() => onChoose(game.id)} />
      <label htmlFor={`game-${game.id}`}>
        <b>{game.title}</b>
        <span className="region">{game.region}</span>
        <span className={`st ${chosen ? "sel" : "ready"}`}>{chosen ? "Selected" : "Available"}</span>
      </label>
    </li>
  );
}

export function GamePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div className="lp-gens">
      {byGeneration(GAMES).map(({ generation, games }) => (
        <div className="lp-gen" key={generation}>
          <h3>{generationName(generation)}</h3>
          <ul className="lp-games">{games.map((game) => <Tile key={game.id} game={game} chosen={game.id === value} onChoose={onChange} />)}</ul>
        </div>
      ))}
      {HACKS.length > 0 && (
        <p className="lp-muted">ROM hacks are played on top of their game, and are planned too: {HACKS.map((hack) => hack.title).join(", ")}.</p>
      )}
    </div>
  );
}
