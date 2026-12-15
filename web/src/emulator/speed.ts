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

/** Fast Forward. DeSmuME's runs as fast as it can and skips most pictures; done that way in a page the movement judders (the pictures come at uneven times with a different
 *  number of the game's frames between them). This makes a picture on every beat of a 60 Hz screen with the SAME number of frames of the game between pictures each time,
 *  and chooses that number so that the frames and the picture fill most of a beat: as fast as the computer can go in whole steps (3 times, 4 times, 5 times), and smooth. The
 *  number is kept steady (after coming down it waits a good while before going up again), because changing it shows as a stumble. */
export class FastBeat {
  static readonly BEAT_MS = 1000 / 60;
  /** The work for a picture, smoothed, above this means there are too many frames in each (a little over a beat). */
  static readonly TOO_LONG_MS = 16.2;
  /** One more frame is tried when the work would still fit in this much with it. */
  static readonly ROOM_MS = 14.8;
  static readonly MAX_FRAMES = 60;

  /** Frames of the game for each picture, the last of them drawn. */
  frames = 4;
  private next = 0;
  private over = 0;
  private under = 0;
  private wait = 40;
  private frameMs = 4;
  private pictureMs = 2;
  private workMs = 10;

  /** What a frame of the game costs and what making a picture costs on top of one, in milliseconds as the beat last smoothed them (what it works the number of frames from). */
  get costs(): { frame: number; picture: number } {
    return { frame: this.frameMs, picture: this.pictureMs };
  }

  /** Starts the beat afresh (a new speed, a resume): the number of frames is kept, it was what suited this computer. */
  reset() {
    this.next = 0;
    this.over = 0;
    this.under = 0;
    this.wait = 40;
  }

  /** Records a picture that began at `began`, whose frames before the drawn one were done at `framesDone` and whose drawn frame at `pictureDone`, and the time `now` after it. */
  finish(began: number, framesDone: number, pictureDone: number, now: number) {
    const others = this.frames - 1;
    this.tune(pictureDone - began, others > 0 ? (framesDone - began) / others : null, pictureDone - framesDone);
    this.next = this.next === 0 ? began + FastBeat.BEAT_MS : this.next + FastBeat.BEAT_MS;
    // A hitch (a busy computer, a page that was hidden) is not raced through: the beat starts again from now.
    if (this.next < now - 40) this.next = now;
  }

  /** Milliseconds until the next picture is due (0 if it is). */
  waitMs(now: number): number {
    return Math.max(0, this.next - now);
  }

  private tune(work: number, frameMs: number | null, pictureMs: number) {
    // What a frame costs and what making the picture costs on top of one, smoothed (one frame in a busy scene says little).
    if (frameMs !== null) this.frameMs = this.frameMs * 0.9 + frameMs * 0.1;
    this.pictureMs = this.pictureMs * 0.9 + pictureMs * 0.1;
    // The most frames that fit in a beat with the picture: one of them is the picture's own.
    const fits = Math.min(FastBeat.MAX_FRAMES, Math.max(1, 1 + Math.floor((FastBeat.ROOM_MS - this.pictureMs) / Math.max(this.frameMs, 0.2))));
    // It is the work on average that has to fit the beat: one long picture is made up for by the short ones round it.
    this.workMs = this.workMs * 0.9 + work * 0.1;
    if (this.workMs > FastBeat.TOO_LONG_MS && this.frames > 1) {
      this.under = 0;
      if (++this.over >= 10) {
        this.frames = Math.max(1, Math.min(this.frames - 1, fits));
        this.over = 0;
        // Having just come down, it waits longer before trying to go up again, so it settles rather than flips between two numbers.
        this.wait = 200;
      }
    } else if (fits > this.frames) {
      this.over = 0;
      if (++this.under >= this.wait) {
        this.frames = Math.min(fits, this.frames + Math.ceil(this.frames / 4));
        this.under = 0;
        this.wait = 40;
      }
    } else {
      this.over = 0;
      this.under = 0;
    }
  }
}
