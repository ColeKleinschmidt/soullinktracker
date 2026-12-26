// How fast the game runs. The numbers are DeSmuME's own (src/frontend/windows/throttle.cpp and main.cpp), so the game plays as it does in the desktop emulator.

/** The DS's frame rate: 3920763 / 65536 = 59.8261 a second, not 60. */
export const DS_FPS = 3920763 / 65536;
export const FRAME_MS = 1000 / DS_FPS;

/** The steps of DeSmuME's speed-up and slow-down keys, in 256ths (its table is 1024, 512, 448, 384, 320, 256, 192, 128, 96, 64, 42, 32, 16), as a multiple of normal. */
export const SPEED_STEPS: readonly number[] = [16, 32, 42, 64, 96, 128, 192, 256, 320, 384, 448, 512, 1024].map((n) => n / 256);
/** The step that is normal speed. */
export const NORMAL_STEP = SPEED_STEPS.indexOf(1);
/** Fast Forward (a held key in DeSmuME) is not limited: it runs as fast as the computer can and draws one frame in this many. */
export const FAST_FORWARD_DRAW_EVERY = 10;

export function clampStep(step: number): number {
  return Math.min(SPEED_STEPS.length - 1, Math.max(0, Math.round(step)));
}

/** A speed as DeSmuME shows it: "100%", "6.25%", "400%". */
export function speedLabel(scale: number): string {
  const percent = scale * 100;
  return `${Number.parseFloat(percent.toFixed(Number.isInteger(percent) ? 0 : percent < 20 ? 2 : 1))}%`;
}

/** How many frames a second a speed is: 59.8 at 100%, 239.3 at 400%. */
export const framesPerSecond = (scale: number) => DS_FPS * scale;

/** Which frames are due when. `next` is when the next frame should run; a caller asks `due(now)` and runs that many frames. */
export class Pacer {
  private next: number;
  private scale = 1;
  /** Further behind than this (a hidden or stalled page) and the frames are dropped rather than raced through. */
  static readonly MAX_BEHIND_MS = 250;

  constructor(now: number, scale = 1) {
    this.next = now;
    this.scale = scale;
  }

  get periodMs() {
    return FRAME_MS / this.scale;
  }

  /** A new speed, starting from now. */
  setScale(scale: number, now: number) {
    this.scale = scale;
    this.next = now;
  }

  /** The frames to run at `now`, at most `limit`, and how many were let go because the computer fell too far behind to run them. */
  due(now: number, limit = 8): { frames: number; dropped: number } {
    const behind = now - this.next;
    if (behind < 0) return { frames: 0, dropped: 0 };
    const wanted = Math.floor(behind / this.periodMs) + 1;
    if (behind > Pacer.MAX_BEHIND_MS) {
      this.next = now + this.periodMs;
      return { frames: 1, dropped: wanted - 1 };
    }
    const frames = Math.min(wanted, limit);
    this.next += frames * this.periodMs;
    return { frames, dropped: 0 };
  }

  /** Milliseconds until the next frame is due (0 if it is). */
  waitMs(now: number): number {
    return Math.max(0, this.next - now);
  }
}

/** A speed as the page shows it while Fast Forward is on, from the frames a second the game really ran: "400%", to the nearest 10 (it is 4.00 times 100.3%, not a number to watch jitter). */
export function speedPercent(fps: number): number {
  return Math.max(0, Math.round((fps / DS_FPS) * 10) * 10);
}

/** Fast Forward. DeSmuME's runs as fast as it can and skips most pictures; done that way in a page the movement judders (the pictures come at uneven times with a different
 *  number of the game's frames between them). This makes a picture on every beat of a 60 Hz screen with the SAME number of frames of the game between pictures each time,
 *  and chooses that number so that the frames and the picture fill most of a beat: as fast as the computer can go in whole steps (3 times, 4 times, 5 times), and smooth.
 *
 *  The number has to be one the computer can HOLD, or the speed is seen to jump about (fast, then hardly sped up, then a little). So: what a frame costs is measured at every
 *  number of frames (also at one, where the picture and the frame are one lump and the picture's own cost, learned earlier, is taken off), a hitch of the computer is not taken
 *  for the game's cost, the number is worked from a high-ish cost of the last second or two and not from the best moment, it comes down by a step at a time (never below what
 *  fits), and after coming down it waits a good while before going up again. */
export class FastBeat {
  static readonly BEAT_MS = 1000 / 60;
  /** The work for a picture, smoothed, above this means there are too many frames in each (a little over a beat). */
  static readonly TOO_LONG_MS = 16.2;
  /** One more frame is tried when the work would still fit in this much with it. */
  static readonly ROOM_MS = 14.8;
  static readonly MAX_FRAMES = 60;
  /** A cost counts for no more than this many times what it has been (and a millisecond): a stall of the computer is not what the game costs. */
  static readonly HITCH = 2.5;
  /** How many of the latest frame costs the steady cost is taken from (about a second and a half), and how high in them (the share that is at or under it). */
  static readonly RECENT = 90;
  static readonly STEADY_SHARE = 0.75;

  /** Frames of the game for each picture, the last of them drawn. */
  frames = 4;
  private next = 0;
  private over = 0;
  private under = 0;
  private wait = 45;
  /** What a frame costs, and what the picture costs on top of the frame it is made with, and the work of a whole picture: all smoothed, in milliseconds. */
  private frameMs = 4;
  private extraMs = 1;
  private workMs = 10;
  /** The latest frame costs, and a high one of them (worked out every few pictures). */
  private recent: number[] = [];
  private steadyMs = 4;
  private sinceSteady = 0;

  /** What a frame of the game costs and what making a picture costs with its frame, in milliseconds as the beat last smoothed them (what it works the number of frames from). */
  get costs(): { frame: number; picture: number } {
    return { frame: this.frameMs, picture: this.frameMs + this.extraMs };
  }

  /** Starts the beat afresh (a new speed, a resume): the number of frames is kept, it was what suited this computer. */
  reset() {
    this.next = 0;
    this.over = 0;
    this.under = 0;
    this.wait = 45;
  }

  /** Records a picture that began at `began`, whose frames before the drawn one were done at `framesDone` and whose drawn frame at `pictureDone`, and the time `now` after it.
   *  `trusted` is false for a picture whose time was not the game's alone (the page was driving the game's menus unseen): it keeps the beat but is not learned from. */
  finish(began: number, framesDone: number, pictureDone: number, now: number, trusted = true) {
    if (trusted) this.tune(framesDone - began, pictureDone - framesDone, pictureDone - began);
    this.next = this.next === 0 ? began + FastBeat.BEAT_MS : this.next + FastBeat.BEAT_MS;
    // A hitch (a busy computer, a page that was hidden) is not raced through: the beat starts again from now.
    if (this.next < now - 40) this.next = now;
  }

  /** Milliseconds until the next picture is due (0 if it is). */
  waitMs(now: number): number {
    return Math.max(0, this.next - now);
  }

  /** `value` smoothed into `was` (a tenth of it), a stall of the computer left out: it counts for no more than HITCH times `was` and a millisecond. */
  private static smooth(was: number, value: number, share = 0.1): number {
    return was * (1 - share) + Math.min(value, was * FastBeat.HITCH + 1) * share;
  }

  private tune(others: number, last: number, work: number) {
    const more = this.frames - 1;
    let frame: number;
    if (more > 0) {
      frame = others / more;
      // What the picture costs on top of a frame: the drawn one beside the others.
      this.extraMs = FastBeat.smooth(this.extraMs, Math.max(0, last - frame));
    } else {
      // One frame to a picture: the frame and the picture are one lump of time, and what the frame cost is that less what the picture cost on top of one when it could be told. (A
      // cost left as it was here, as it once was, could never be corrected: the number of frames, once down to one, stayed there.)
      frame = Math.max(0.2, last - this.extraMs);
    }
    this.frameMs = FastBeat.smooth(this.frameMs, frame);
    this.noteFrame(frame);
    this.workMs = FastBeat.smooth(this.workMs, work);
    // The most frames that fit in a beat with the picture, worked from the higher of what a frame costs lately and what it costs in the busier moments of the last second or so.
    const cost = Math.max(this.frameMs, this.steadyMs, 0.2);
    const fits = Math.min(FastBeat.MAX_FRAMES, Math.max(1, Math.floor((FastBeat.ROOM_MS - this.extraMs) / cost)));
    // It is the work on average that has to fit the beat: one long picture is made up for by the short ones round it.
    if (this.workMs > FastBeat.TOO_LONG_MS && this.frames > 1) {
      this.under = 0;
      if (++this.over >= 10) {
        // Down towards what fits, by half at most at a time (a cost that is wrongly high for a moment must not take the speed to one in a stroke).
        this.frames = Math.max(1, Math.min(this.frames - 1, Math.max(fits, Math.ceil(this.frames / 2))));
        this.over = 0;
        // Having just come down, it waits longer before trying to go up again, so it settles rather than flips between two numbers.
        this.wait = 120;
        this.workMs = this.frames * this.frameMs + this.extraMs;
      }
    } else if (fits > this.frames) {
      this.over = 0;
      if (++this.under >= this.wait) {
        this.frames = Math.min(fits, this.frames + Math.ceil(this.frames / 4));
        this.under = 0;
        this.wait = 45;
        this.workMs = this.frames * this.frameMs + this.extraMs;
      }
    } else {
      this.over = 0;
      this.under = 0;
    }
  }

  /** Keeps the latest frame costs and, every few pictures, a high one of them. */
  private noteFrame(frame: number) {
    this.recent.push(Math.min(frame, this.steadyMs * FastBeat.HITCH + 1));
    if (this.recent.length > FastBeat.RECENT) this.recent.shift();
    if (++this.sinceSteady >= 6 && this.recent.length >= 12) {
      this.sinceSteady = 0;
      const sorted = [...this.recent].sort((a, b) => a - b);
      this.steadyMs = sorted[Math.floor((sorted.length - 1) * FastBeat.STEADY_SHARE)];
    }
  }
}
