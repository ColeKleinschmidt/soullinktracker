// The game picker of the new-run page: every DS game the site knows, by generation. A game that is built is a tile to choose; one that is planned is shown, so you can see
// what is coming, and cannot be chosen. The list is tracker/data/games.json, which the server checks a run's game against too (the owner, 2026-12-28: "a supported games list
// and maybe a game picker like link cable app does"). Tiles are plain type on the game's own colour: no game art or logos are used.
import { Icon } from "../preview/icons";
import { GAMES, HACKS, byGeneration, generationName, type CatalogueGame } from "../lib/catalogue";

function Tile({ game, chosen, onChoose }: { game: CatalogueGame; chosen: boolean; onChoose: (id: string) => void }) {
  const ready = game.status === "playable";
  const inside = (
    <>
      <span aria-hidden className="block h-2 rounded-t-[9px]" style={{ background: game.color }} />
      <span className="block px-3 py-2 text-left">
        <span className="flex items-center justify-between gap-2">
          <span className="text-xl">{game.title}</span>
          {chosen && <Icon name="check" className="size-5 text-good" />}
        </span>
        <span className="block text-muted">{game.region}</span>
        <span className={`mt-1 inline-block rounded px-1.5 ${ready ? "bg-soul-soft text-soul" : "bg-raised text-muted"}`}>{ready ? "Available" : "Planned"}</span>
      </span>
    </>
  );
  const frame = "block min-w-0 overflow-hidden rounded-xl border-2 ";
  return ready ? (
    <button type="button" role="radio" aria-checked={chosen} onClick={() => onChoose(game.id)}
      className={`${frame} ${chosen ? "border-ink bg-warn-soft" : "border-line bg-white hover:border-ink"}`}>{inside}</button>
  ) : (
    <div aria-disabled="true" title={`${game.full} is planned: it can't be played here yet.`} className={`${frame} border-line bg-white/60 opacity-70`}>{inside}</div>
  );
}

export function GamePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Game" className="space-y-3">
      {byGeneration(GAMES).map(({ generation, games }) => (
        <div key={generation} className="space-y-1.5">
          <p className="text-muted">{generationName(generation)}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
            {games.map((game) => <Tile key={game.id} game={game} chosen={game.id === value} onChoose={onChange} />)}
          </div>
        </div>
      ))}
      {HACKS.length > 0 && (
        <p className="text-muted">
          ROM hacks are played on top of their game and are planned too: {HACKS.map((hack) => hack.title).join(", ")}.
        </p>
      )}
    </div>
  );
}
