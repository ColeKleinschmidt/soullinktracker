// How the partner's marker is moved: the positions the game wrote (about twice a second, each with the time it was written) played back a little late, in a straight
// line from each to the next, so a walk is one steady movement. The owner: "the update is not as smooth as I feel like it could be, it goes for like a second then stops
// then picks up again, could we make it smoother without lagging anything?"
//
// Three things made it jerky, and each is dealt with here:
//  1. A glide of a fixed length to each position that arrived (900 ms, one every second) stopped for the rest of the second. Now the marker is drawn `DELAY_MS` behind
//     the newest position, so the next one has already come when it gets to the last, and moves between them at the pace they were written.
//  2. The page's own clock was used for when a position came, so two clocks of nearly the same speed (the reader's and the page's polling) beat against each other and some
//     steps came as one and a half. The server now says how old a position is, and `at` is the time it was written (`GameLocation.sampledAt`).
//  3. A tile is a whole number, so a partner who walks four tiles a second is seen at two tiles, then two, or one then three: the speed seems to flutter even when it does not.
//     The average of the last `SMOOTH` positions is played instead, which costs half a sample of lateness (a quarter of a second) and eases a start and a stop.
//
// Nothing here draws or asks for anything: it is the arithmetic, tested in partnerPlayback.test.ts, and `PartnerMarker` draws it only while there is something to play.

export type Spot = [number, number];
export interface Sample { at: number; pos: Spot }

/** How far behind the newest position the partner is drawn, to begin with and at the least. To walk from one position to the next the marker has to know the next when it sets
 *  off, so it is drawn at least the half second between two positions behind, and the time the next takes to reach the page (a quarter of a second asked for, and the trips)
 *  on top of that: this is that, and more, on a quick connection; a slow one is measured and the delay grows to fit (see `Playback.wantedDelay`). It is part of the lateness
 *  of the marker, so it is no more than it must be. */
export const START_DELAY_MS = 1100;
export const MIN_DELAY_MS = 800;
/** The most it grows to: a partner on a slow connection is later still, but never more than this behind. */
export const MAX_DELAY_MS = 2800;
/** How long after the position before it was written the page heard of a position, at the most counted: a page that was in the background and catches up all at once is not a
 *  slow connection. */
const LONGEST_NEED_MS = 3500;
/** How many of the latest positions' needs the delay is made to cover. */
const NEEDS_KEPT = 16;
/** A move from one position to the next takes at most this long: after standing still, the first step starts when its position arrives, not at the old time of the one before. */
export const MAX_SEGMENT_MS = 1000;
/** A jump farther than this (a door, a warp, a fly) snaps instead of sweeping across the map. */
export const SNAP_TILES = 24;
/** How many of the latest positions are averaged. */
export const SMOOTH = 3;
/** How far apart positions are written (the reader's two a second): the spacing the settling steps are given when the partner stops. */
export const SAMPLE_MS = 500;

const same = (a: Spot, b: Spot) => a[0] === b[0] && a[1] === b[1];
const far = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]) > SNAP_TILES;

/** Where the partner is drawn at the moment `t` (the positions' own clock): along the line between the two it lies between, held at the last when it is past them, and
 *  held at the one before until a jump's moment, then snapped. */
export function positionAt(samples: Sample[], t: number): Spot {
  if (t <= samples[0].at) return samples[0].pos;
  for (let index = 1; index < samples.length; index++) {
    const from = samples[index - 1], to = samples[index];
    if (t > to.at) continue;
    if (far(from.pos, to.pos)) return t < to.at ? from.pos : to.pos;
    const start = Math.max(from.at, to.at - MAX_SEGMENT_MS);
    const along = Math.min(1, Math.max(0, (t - start) / (to.at - start)));
    return [from.pos[0] + (to.pos[0] - from.pos[0]) * along, from.pos[1] + (to.pos[1] - from.pos[1]) * along];
  }
  return samples[samples.length - 1].pos;
}

/** The positions to play, built up as the game's arrive. */
export class Playback {
  /** What is to be played, oldest first: the averaged positions, each at the time its newest raw position was written. */
  readonly samples: Sample[];
  /** How far behind the newest position the marker is drawn now (moved a little at a time toward what is wanted, so the marker slows down or hurries a little and never jumps). */
  delay = START_DELAY_MS;
  /** For each of the last few positions (`NEEDS_KEPT`), how long after the position before it was written the page first heard of it: the least delay at which the marker, when
   *  it sets off from that earlier position, already knows where it is going. (How late it arrived, and how far apart the two were written.) */
  private needs: number[] = [];
  /** When the last position the game wrote was written (not the settling steps that are added when it stops). */
  private wrote = -Infinity;
  /** The last few positions the game wrote, as it wrote them (a run of them is averaged; a jump starts the run again). */
  private recent: Spot[];

  constructor(start: Spot, at: number) {
    this.samples = [{ at, pos: start }];
    this.recent = [start];
    this.wrote = at;
  }

  /** The newest position the game wrote. */
  get newest(): Spot { return this.recent[this.recent.length - 1]; }
  /** When the last sample is: playing is done when it is reached. */
  get ends(): number { return this.samples[this.samples.length - 1].at; }

  private average(): Spot {
    return [this.recent.reduce((sum, one) => sum + one[0], 0) / this.recent.length, this.recent.reduce((sum, one) => sum + one[1], 0) / this.recent.length];
  }

  /** The game wrote a new position at `at`; `heardAt` is when the page first heard of it (on the same clock), if known. A time not after the last is moved just after it, so the
   *  samples stay in order. */
  push(raw: Spot, at: number, heardAt?: number): void {
    if (far(raw, this.newest)) this.recent = [raw];
    else this.recent = [...this.recent, raw].slice(-SMOOTH);
    this.samples.push({ at: Math.max(at, this.ends + 1), pos: this.average() });
    if (heardAt !== undefined && Number.isFinite(this.wrote)) {
      const need = heardAt - this.wrote;
      if (need >= 0 && need <= LONGEST_NEED_MS) this.needs = [...this.needs, need].slice(-NEEDS_KEPT);
    }
    this.wrote = at;
  }

  /** How far behind the newest position the marker has to be so that it never reaches the end of what it knows: to set off from one position toward the next, it must already
   *  have heard of the next, so the delay is at least how long that took after the earlier one was written. The worst of the last few, with some to spare: a quick connection
   *  gives the least, a slow one more. */
  get wantedDelay(): number {
    if (!this.needs.length) return START_DELAY_MS;
    return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, Math.max(...this.needs) * 1.2 + 150));
  }

  /** `elapsed` milliseconds have passed: the delay moves toward what is wanted, at most half as fast as time passes when it must grow (the marker slows down, never jumps) and a
   *  tenth when it can shrink (it hurries a little). */
  tick(elapsed: number): void {
    const gap = this.wantedDelay - this.delay;
    this.delay += gap > 0 ? Math.min(gap, elapsed * 0.5) : Math.max(gap, -elapsed * 0.1);
  }

  /** Not a new position: the partner has stopped, and the average is still behind where they stand. Adds the step that brings it a sample closer, and says whether it
   *  has to be called again (it takes `SMOOTH - 1` of them). */
  settle(): boolean {
    const here = this.samples[this.samples.length - 1].pos;
    if (same(here, this.newest) && this.recent.every((one) => same(one, this.newest))) return false;
    this.push(this.newest, this.ends + SAMPLE_MS);
    return !(same(this.samples[this.samples.length - 1].pos, this.newest) && this.recent.every((one) => same(one, this.newest)));
  }

  /** Forgets what has been played through: all but the sample just before the moment `t`. */
  prune(t: number): void {
    while (this.samples.length > 2 && this.samples[1].at <= t) this.samples.shift();
  }

  at(t: number): Spot {
    return positionAt(this.samples, t);
  }
}
