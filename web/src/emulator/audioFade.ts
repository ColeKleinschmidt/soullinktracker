// The game's sound over the menus that are driven unseen (partyView.ts): the picture goes to black and comes back, and the sound goes down and comes back with it, instead of being cut off
// and started again in the middle of a wave (which was heard as a click and as the sound breaking up).

export class AudioFade {
  /** 1 is the game's sound as it is, 0 is silence. */
  gain = 1;

  /** One frame of sound. `hidden`: the picture is not for showing. `frameMs` is how much sound the frame holds, `fadeMs` how long a fade takes from one end to the other. Gives the gain
   *  at the start and the end of the frame, to be run between them over the frame's samples. */
  step(hidden: boolean, frameMs: number, fadeMs: number): { from: number; to: number } {
    const from = this.gain;
    const move = frameMs / Math.max(1, fadeMs);
    this.gain = hidden ? Math.max(0, from - move) : Math.min(1, from + move);
    return { from, to: this.gain };
  }

  /** Whether there is nothing left to hear: the gain is down at zero and the frame is for hiding. */
  get silent(): boolean {
    return this.gain <= 0;
  }

  reset(): void {
    this.gain = 1;
  }
}

/** Runs a block of 16-bit stereo samples (left, right, left, right...) from one gain to another in a straight line, in place. */
export function ramp(block: Int16Array, from: number, to: number): void {
  const frames = block.length >> 1;
  if (!frames || (from === 1 && to === 1)) return;
  for (let i = 0; i < frames; i++) {
    const gain = from + ((to - from) * (i + 1)) / frames;
    block[2 * i] = Math.round(block[2 * i] * gain);
    block[2 * i + 1] = Math.round(block[2 * i + 1] * gain);
  }
}
