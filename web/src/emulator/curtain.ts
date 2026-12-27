// The fade over the game's picture while its menus are driven unseen (partyView.ts), made as the game's own screen changes are (measured on the real game: to black in six steps over
// twelve frames, black while the next screen is made ready, and back in six steps): the last picture goes all the way to black, black is held until what is behind is ready and steady
// (not part way through a fade of its own), then the new picture comes out of the black. Saving only holds the picture still: the game itself does not fade for it.

/** The game's own fade (the table's `look.fade`, lookSpec.ts): how long each half takes at the game's own speed and in how many steps, the longest black is held waiting for a steady
 *  picture, how many frames running the picture must be steady, and how bright a picture must be (mean, 0 to 255) not to be taken for black. */
export type FadeSpec = { ms: number; steps: number; mostBlackMs: number; steadyFrames: number; blackBelow: number };

export type CurtainState = "open" | "closing" | "black" | "opening";

export interface CurtainStep {
  /** What is to be on the canvas after this frame: the game's new picture, the picture kept from before (under the black), or what is there already. */
  show: "frame" | "held" | "nothing";
  /** How much black lies over it, 0 to 1, in the game's steps. */
  black: number;
  /** Keep a copy of what is on the canvas now, before anything else is drawn. */
  keep: boolean;
}

export class Curtain {
  state: CurtainState = "open";
  private level = 0;
  private at = 0;
  private blackSince = 0;
  private last: number | null = null;
  private steady = 0;

  /** `fade` is the game's; with none (a game with no table for it) nothing is ever covered. */
  constructor(private readonly fade: FadeSpec | null) {}

  /** One frame of the game has run. `hidden`: its picture is not for showing; `hold`: and nothing should fade either (saving). `brightness` is the new picture's mean brightness (0 to
   *  255), or null when the frame was not drawn. `length` is how long half a fade takes now (shorter in Fast Forward). */
  step(hidden: boolean, hold: boolean, now: number, brightness: () => number | null, length = this.fade?.ms ?? 1): CurtainStep {
    const fade = this.fade;
    if (!fade) return { show: "frame", black: 0, keep: false };
    const passed = Math.min(50, Math.max(0, now - this.at));
    this.at = now;
    if (hidden && hold && this.state === "open") return { show: "nothing", black: 0, keep: false };
    let keep = false;
    if (hidden && !hold && (this.state === "open" || this.state === "opening")) {
      keep = this.state === "open";
      this.state = "closing";
      // The first frame of a fade moves it on as any other would.
      if (keep) this.level = 0;
    }
    if (this.state === "closing") {
      this.level = Math.min(1, this.level + (keep ? 16 : passed) / length);
      if (this.level >= 1) {
        this.state = "black";
        this.blackSince = now;
        this.last = null;
        this.steady = 0;
      }
      return { show: "held", black: stepped(this.level, fade.steps), keep };
    }
    if (this.state === "black") {
      if (!hidden) {
        const bright = brightness();
        if (bright !== null) {
          // Steady: not black, and the same as the frame before (a picture part way through the game's own fade changes every other frame).
          this.steady = this.last !== null && bright > fade.blackBelow && Math.abs(bright - this.last) <= 1 ? this.steady + 1 : 0;
          this.last = bright;
        }
        if (this.steady >= fade.steadyFrames || now - this.blackSince > fade.mostBlackMs) this.state = "opening";
      } else this.blackSince = now;
      if (this.state === "black") return { show: "held", black: 1, keep: false };
    }
    if (this.state === "opening") {
      const bright = brightness();
      // A frame that was not drawn: leave what is there.
      if (bright === null) return { show: "nothing", black: stepped(this.level, fade.steps), keep: false };
      this.level = Math.max(0, this.level - passed / length);
      if (this.level <= 0) this.state = "open";
      return { show: "frame", black: stepped(this.level, fade.steps), keep: false };
    }
    return { show: "frame", black: 0, keep: false };
  }

  /** The game was replaced or stopped: nothing is covered. */
  reset(): void {
    this.state = "open";
    this.level = 0;
  }
}

/** A level of black as the game's fades have it: in steps, not smoothly. */
const stepped = (level: number, steps: number) => Math.round(level * steps) / steps;
