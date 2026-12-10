// The reader's small position file (position.json) and how it is forwarded to the server: when the game wrote it, and a queue so that no step is lost.
//
// The page that reads the game's folder looks at the file every so often; the file is written about twice a second, and the time the server hears of a position
// depends on when the page looked and how long the request took. Left at that, the partner's marker saw steps arrive in twos and threes and then none (the owner: "sometimes
// very smooth, sometimes super jumpy and laggy"). So the file's own time (when the reader wrote it) goes with each position, as "how long ago", and the server keeps the
// last few steps with their true times.

/** How often the position file is looked at: often enough that every write is seen within a fraction of the half second between them. A look is a file's name and size and
 *  a few dozen bytes, in the browser, nothing the emulator is aware of. */
export const POSITION_POLL_MS = 200;
/** The most positions waiting to be sent (a slow request). The oldest go first; the server only keeps a few seconds of them in any case. */
export const MOST_WAITING = 6;
/** The server ignores an age beyond this (a position that old is not shown). */
export const MOST_AGE_SECONDS = 10;

/** Seconds since the file was written, as `X-Position-Age` says it: never less than nothing, never more than the server keeps, in milliseconds. */
export function positionAge(now: number, wroteAt: number): string {
  return Math.min(MOST_AGE_SECONDS, Math.max(0, (now - wroteAt) / 1000)).toFixed(3);
}

/** A first-in, first-out line of positions to send, one request at a time and in the order they were written. */
export class PositionQueue {
  private waiting: { text: string; wroteAt: number }[] = [];
  private busy = false;

  /** Adds a position the game wrote at `wroteAt` (the file's own modified time). */
  add(text: string, wroteAt: number): void {
    this.waiting.push({ text, wroteAt });
    if (this.waiting.length > MOST_WAITING) this.waiting.shift();
  }

  /** Sends every waiting position, one after another, and returns when none is left (or at once if another call is already doing it). `send` gets the body and the age
   *  at the moment it goes out, so a request that waited behind a slow one still says the right time. */
  async flush(send: (text: string, age: string) => Promise<void>, now: () => number = Date.now): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let next = this.waiting.shift(); next; next = this.waiting.shift()) {
        await send(next.text, positionAge(now(), next.wroteAt));
      }
    } finally {
      this.busy = false;
    }
  }

  clear(): void {
    this.waiting = [];
  }
}
