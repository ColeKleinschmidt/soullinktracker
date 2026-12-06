// A note under an item (who gives it, where it lies), cut into parts so it reads at a glance instead of as one long sentence:
// the person or place first, then what it takes in lighter type, and what you must be able to do as a small tag.
// The words come from Bulbapedia (tools/fetch_item_notes.py); only their layout is changed here.

export interface NoteParts { main: string; when?: string; needs: string[] }

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Obtained from the Clown located between Poke Mart and Pokemon Center after answering his question correctly"
 *  becomes main "From the Clown between Poke Mart and Pokemon Center", when "After answering his question correctly". */
export function noteParts(note: string): NoteParts {
  const needs: string[] = [];
  let text = note.replace(/\s*\((?:requires?|needs?)\s+([^)]+)\)/gi, (_, what: string) => {
    needs.push(...what.split(/,|\band\b/).map((one) => one.trim()).filter(Boolean));
    return "";
  }).trim();
  text = text.replace(/^(?:obtained|received|given|got)\s+(?:from|by)\s+/i, "From ").replace(/^obtained\s+/i, "").replace(/\blocated\s+/gi, "");
  const split = /,?\s+(after|upon|once|when|if|before|in exchange|provided)\b/i.exec(text);
  const main = split ? text.slice(0, split.index) : text;
  const when = split ? text.slice(split.index).replace(/^,?\s+/, "") : undefined;
  return { main: upper(main.trim()), when: when ? upper(when) : undefined, needs };
}

/** The note on one line, for a hover text. */
export const noteLine = (note: string) => {
  const { main, when, needs } = noteParts(note);
  return [main, when?.toLowerCase(), needs.length ? `needs ${needs.join(" and ")}` : ""].filter(Boolean).join(", ");
};

export function ItemNote({ note }: { note: string }) {
  const { main, when, needs } = noteParts(note);
  return (
    <span className="block" title={note}>
      <span className="line-clamp-2 block">{main}</span>
      {(when || needs.length > 0) && (
        <span className="flex flex-wrap items-center gap-x-2 text-muted">
          {when && <span className="line-clamp-2 min-w-0">{when}</span>}
          {needs.map((one) => <span key={one} className="shrink-0 rounded bg-raised px-1 text-ink">Needs {one}</span>)}
        </span>
      )}
    </span>
  );
}
