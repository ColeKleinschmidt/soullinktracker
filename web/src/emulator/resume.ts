// What "Continue" starts a kept game from, for the picker's cards: a small picture of where the player left off and when. It is kept in localStorage, a note a game, because the way to
// know it from the database is to read the automatic states (about two megabytes each) of every kept game each time the picker is shown, and a new store for it would mean a new
// version of that database (which an old tab of the site can hold up, see library.ts). The note is only for showing: starting a game reads the real states.
import { fitsSave, type KeptSave } from "./states";

const KEY = "soul-link-resume";

export interface ResumeNote {
  /** When the newest automatic state was taken. */
  at: number;
  /** The fingerprint of the game's own save inside it (see resumableState). */
  saveHash?: string;
  /** The top screen of the game then, a small JPEG as a data address (null: none could be made). */
  picture: string | null;
}

type Notes = Record<string, ResumeNote>;

function read(): Notes {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Notes) : {};
  } catch {
    return {};
  }
}

function write(notes: Notes) {
  try {
    localStorage.setItem(KEY, JSON.stringify(notes));
  } catch {
    // Full or not allowed: the card has no picture, and nothing else is lost.
  }
}

/** The notes for every game, by game id. */
export const resumeNotes = read;

export function rememberResume(game: string, note: ResumeNote) {
  write({ ...read(), [game]: note });
}

export function forgetResume(game: string) {
  const notes = read();
  if (!(game in notes)) return;
  delete notes[game];
  write(notes);
}

export type ContinueFrom =
  /** From the newest automatic state: where the player left off. */
  | { kind: "state"; at: number; picture: string | null }
  /** From the game's own save (the state is older than it, or there are none, or picking up where you left off is turned off). */
  | { kind: "save"; at: number }
  /** Nothing kept: a new game. */
  | { kind: "new" };

/** What a start of this game would begin from: the same rule the start uses (`resumableState`), on the note of the newest automatic state (an older one cannot fit the save when the
 *  newest does not: states hold the saves of their time, which only move forward). */
export function continueFrom(note: ResumeNote | undefined, save: KeptSave | null, resumeOn: boolean): ContinueFrom {
  if (resumeOn && note && fitsSave(note.at, note.saveHash, save)) return { kind: "state", at: note.at, picture: note.picture };
  if (save) return { kind: "save", at: save.modified };
  return { kind: "new" };
}

/** The top screen of a state's picture (the two screens side by side), small, as a data address. Null when this browser cannot make one. */
export async function topScreenOf(picture: Blob): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(picture);
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 96;
    const draw = canvas.getContext("2d");
    if (!draw) return null;
    // The picture is both screens, the top one on the left, each as wide as the game's screen (256 by 192).
    draw.drawImage(bitmap, 0, 0, bitmap.width / 2, bitmap.height, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.75);
  } catch {
    return null;
  }
}
