// The game's own save, kept on the player's account as well as in this browser, so another computer can continue the game. The server keeps one save a game, gzipped (about 4 to 7 KB
// for a Platinum save; tracker/server.py, `/api/game-saves/<the game file's SHA-1>`). It is the save, not the save states, and never the game file.
import { apiBase, apiKind } from "../preview/api";

const BROWSER_KEY = "soul-link-browser";

/** Which browser this is, made once and kept, so the account can tell its own copy from one another computer sent. */
export function browserId(): string {
  try {
    const kept = localStorage.getItem(BROWSER_KEY);
    if (kept) return kept;
    const made = crypto.randomUUID();
    localStorage.setItem(BROWSER_KEY, made);
    return made;
  } catch {
    // No storage: an id for this visit only (it just means this browser's own copy looks like another's the next time).
    return sessionId;
  }
}
const sessionId = crypto.randomUUID();

/** Whether this page has an account to keep saves on: signed in to the site (the design preview has none). */
export const cloudAvailable = (player: string | null) => !!player && apiKind() === "live";

export interface CloudSave {
  /** The save in DeSmuME's form, as the browser keeps it. */
  bytes: Uint8Array;
  /** When it was read from the game, by the clock of the browser that sent it. */
  modified: number;
  /** The browser that sent it. */
  browser: string;
}

export type PutResult = "kept" | "refused" | "failed";

const url = (game: string) => `${apiBase()}/game-saves/${game}`;

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const packed = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}

/** A header can only say plain characters. */
const plain = (text: string) => text.replace(/[^\x20-\x7e]/g, "?").slice(0, 40);

// Past this a request that outlives the page cannot carry the save (the browser allows 64 KB), so it is sent as an ordinary one.
const KEEPALIVE_MAX_BYTES = 60_000;

export const cloud = {
  /** The save kept for this game: null when there is none; undefined when the account could not be asked (offline, signed out, a fault), which is not the same as none. */
  async get(game: string): Promise<CloudSave | null | undefined> {
    try {
      const response = await fetch(url(game), { signal: AbortSignal.timeout(4000) });
      if (response.status === 404) return null;
      if (!response.ok) return undefined;
      // The server says it is gzip; the browser has already undone that.
      return { bytes: new Uint8Array(await response.arrayBuffer()), modified: Number(response.headers.get("x-modified")) || 0, browser: response.headers.get("x-browser") ?? "" };
    } catch {
      return undefined;
    }
  },

  /** Keeps a save on the account. "refused": the account said no (too many games, not a save): trying again will not help. "failed": it could not be reached or hiccuped: try again later.
   *  `leaving`: the page may be closed any moment, so the request is made to survive that. */
  async put(game: string, details: { title: string; code: string; modified: number }, bytes: Uint8Array, leaving = false): Promise<PutResult> {
    try {
      const packed = await gzip(bytes);
      const response = await fetch(url(game), {
        method: "PUT",
        body: packed as BlobPart,
        keepalive: leaving && packed.length <= KEEPALIVE_MAX_BYTES,
        headers: {
          "X-Soul-Link": "1",
          "X-Modified": String(Math.round(details.modified)),
          "X-Code": details.code,
          "X-Title": plain(details.title),
          "X-Browser": browserId(),
        },
      });
      if (response.ok) return "kept";
      return response.status === 400 || response.status === 409 || response.status === 413 ? "refused" : "failed";
    } catch {
      return "failed";
    }
  },

  /** Deletes the copy on the account. */
  async remove(game: string): Promise<boolean> {
    try {
      return (await fetch(url(game), { method: "DELETE", headers: { "X-Soul-Link": "1" } })).ok;
    } catch {
      return false;
    }
  },
};
