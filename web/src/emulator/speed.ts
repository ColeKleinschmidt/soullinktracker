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
