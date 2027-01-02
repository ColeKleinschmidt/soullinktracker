// A game's box, as its picture on the start page's list of supported games and on the new-run page's game picker (the owner, 2026-12-31: "the supported games section should be the
// images of the game's boxes. so like link cable does"). The pictures are small copies of each game's English box, kept with the site (boxes/<id>.webp) because the site's
// content policy only allows pictures from itself. They are Nintendo's and The Pokémon Company's, shown only to say which game is which (the credits page says so).
import type { CatalogueGame } from "../lib/catalogue";

const covers = import.meta.glob<string>("./boxes/*.webp", { eager: true, query: "?url", import: "default" });

/** A game's box. It has no words for a screen reader: the name under it says which game it is. */
export function Cover({ game }: { game: CatalogueGame }) {
  const url = covers[`./boxes/${game.id}.webp`];
  return url ? <img className="cover" src={url} alt="" width={400} height={359} loading="lazy" decoding="async" draggable={false} /> : <span className="cover" aria-hidden="true" />;
}
