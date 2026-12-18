// The sound of the game, between the emulator (which makes it a frame at a time, in step with the game) and the speakers (which want it at their own steady rate).
// The audio worklet (audio.worklet.ts) is a thin shell around this, so the part that matters is tested without a browser.

/** What the buffer keeps ahead of the speakers, in seconds: enough to ride out a late frame, little enough to stay in time with what is on screen. */
export const TARGET_SECONDS = 0.08;
/** If it ever holds more than this much (the game ran ahead for a while), the excess is dropped rather than heard late. */
const MOST_SECONDS = 0.3;
/** Fast Forward makes sound in bursts (a slice of its run is a fraction of a second of game): more may wait, and it is played faster to catch up. */
const MOST_SECONDS_FAST = 0.9;
/** How hard the playing rate follows the buffer when it is left to find the game's speed by itself (Fast Forward). */
const FOLLOW_GAIN = 10;
/** How far the playing rate is nudged to keep the buffer near its target: a fraction, small enough that nobody hears the pitch move. */
const MAX_CORRECTION = 0.02;

export class AudioRing {
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  private readonly capacity: number;
  /** Frames written so far, and the position being played (fractional: the sound is resampled when the game runs faster or slower than normal). */
  private written = 0;
  private played = 0;
  underruns = 0;
  /** How many times too much waited and the excess was dropped (a jump in the sound: heard as a click). */
  drops = 0;

  constructor(readonly sampleRate: number) {
    this.capacity = 1 << Math.ceil(Math.log2(sampleRate * 1.5));
    this.left = new Float32Array(this.capacity);
    this.right = new Float32Array(this.capacity);
  }

  /** How many frames of sound are waiting. */
  get buffered(): number {
    return Math.max(0, this.written - this.played);
  }

  /** Whether the playing rate follows the game's speed by itself (Fast Forward). */
  following = false;

  /** Takes a block of the emulator's sound: 16-bit samples, left and right one after the other. */
  push(samples: Int16Array): void {
    const frames = samples.length >> 1;
    for (let i = 0; i < frames; i++) {
      const at = (this.written + i) & (this.capacity - 1);
      this.left[at] = samples[2 * i] / 32768;
      this.right[at] = samples[2 * i + 1] / 32768;
    }
    this.written += frames;
    const most = this.sampleRate * (this.following ? MOST_SECONDS_FAST : MOST_SECONDS);
    if (this.buffered > most) {
      this.played = this.written - this.sampleRate * TARGET_SECONDS;
      this.drops += 1;
    }
  }

  /** Fills the speakers' block. `speed` is how fast the game runs (2 plays the sound twice as fast, and higher); the rate is nudged a little to hold the buffer near its
   *  target. With `"auto"` (Fast Forward: nobody knows how fast the game is going) the rate follows how full the buffer is, so the sound plays as fast as the game makes
   *  it, higher in pitch the faster that is. Whatever the buffer cannot supply is silence. Returns how many frames were real sound. */
  pull(outLeft: Float32Array, outRight: Float32Array, speed: number | "auto" = 1): number {
    const target = this.sampleRate * TARGET_SECONDS;
    const error = (this.buffered - target) / target;
    const step = speed === "auto" ? Math.max(0.5, 1 + FOLLOW_GAIN * error)
      : speed * (1 + Math.max(-MAX_CORRECTION, Math.min(MAX_CORRECTION, error * MAX_CORRECTION)));
    let real = 0;
    for (let i = 0; i < outLeft.length; i++) {
      if (this.written - this.played < 2) {
        outLeft[i] = 0;
        outRight[i] = 0;
        continue;
      }
      const base = Math.floor(this.played);
      const fraction = this.played - base;
      const a = base & (this.capacity - 1);
      const b = (base + 1) & (this.capacity - 1);
      outLeft[i] = this.left[a] + (this.left[b] - this.left[a]) * fraction;
      outRight[i] = this.right[a] + (this.right[b] - this.right[a]) * fraction;
      this.played += step;
      real += 1;
    }
    if (real < outLeft.length && this.written > 0) this.underruns += 1;
    return real;
  }

  /** Forgets what is waiting (a game started or restarted). */
  clear(): void {
    this.played = this.written;
  }
}
