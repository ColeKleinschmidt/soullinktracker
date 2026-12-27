// A Pokémon that follows has been talked to: the time it takes, and what the player may do meanwhile. In HeartGold and SoulSilver the player is locked in place (the script's LockAll)
// until the reaction has run: the Pokémon turns to face them and cries, moves, shows its bubble, and its words (when it has any) are printed a letter at a time; a button closes the
// words only once they are all printed. So the player cannot walk off, talk to it again or skip through (the owner: "you can't just spam through"). This is that, as a small clock
// the game's worker asks: all times are the game's own milliseconds (frames run at 60 a second), so speed-up and pausing carry over.
import { DS_FRAME_MS, MOTION_MS } from "./emotes";
import type { Emote, Motion } from "./followerTalk";
import type { LookSpec } from "./lookSpec";

/** How long the page has to say what the Pokémon does before the reaction is dropped (it is held in place, turned toward the player, meanwhile). */
const PAGE_ANSWER_MS = 400;
/** How long words may take to come up after the page said they will (a menu that never opens does not hold the player for ever). */
const WORDS_COME_MS = 3000;
/** A reaction with no words lasts as long as its movement and a moment more, and never less than the least time. */
const QUIET_AFTER_MS = 300;

export interface Reaction {
  who: "self" | "partner";
  /** When the player spoke to it. */
  since: number;
  emote: Emote | null;
  motion: Motion | null;
  quiet: boolean;
  /** When it is over, if no words are up (`Infinity` while they are). */
  until: number;
}

export class TalkLock {
  current: Reaction | null = null;

  /** `timing` is the game's own: frames a letter takes to print and the least time (ms) a talk lasts (the table's `look.talk`). */
  constructor(private readonly timing: LookSpec["talk"] | null) {}

  /** The words being printed: the frame they began on, how many letters, and when a button may close them. */
  private typing: { from: number; letters: number; closableAt: number } | null = null;

  /** The player pressed A facing a Pokémon that follows. False when it is still busy with the last time: nothing happens then. */
  press(who: "self" | "partner", now: number): boolean {
    // (A game whose table does not say how its talks run has none.)
    if (!this.timing) return false;
    if (this.current && now < this.current.until) return false;
    this.current = { who, since: now, emote: null, motion: null, quiet: false, until: now + PAGE_ANSWER_MS };
    this.typing = null;
    return true;
  }

  /** The page says what it does. */
  react(who: "self" | "partner", emote: Emote, motion: Motion, quiet: boolean) {
    const r = this.current;
    const timing = this.timing;
    if (!r || !timing || r.who !== who || !(motion in MOTION_MS)) return;
    r.emote = emote;
    r.motion = motion;
    r.quiet = quiet;
    r.until = quiet ? r.since + Math.max(timing.leastMs, MOTION_MS[motion] + QUIET_AFTER_MS) : r.since + WORDS_COME_MS;
  }

  /** Words came up in the game's box (a message that is printed). `frame` is the frame count now. They are printed once. */
  wordsUp(letters: number, frame: number, now: number) {
    const timing = this.timing;
    if (this.typing || !timing) return;
    const r = this.current;
    const motionEnds = r ? r.since + MOTION_MS[r.motion ?? "hop"] : now;
    this.typing = {
      from: frame,
      letters,
      closableAt: Math.max((r?.since ?? now) + timing.leastMs, now + letters * timing.framesPerLetter * DS_FRAME_MS, motionEnds),
    };
    if (r) r.until = Infinity;
  }

  /** The words were closed (or the menu went away). */
  closed() {
    this.current = null;
    this.typing = null;
  }

  /** A reaction with no words is over (call each frame): true the moment it ends. */
  expire(now: number): boolean {
    if (this.current && !this.typing && now >= this.current.until) {
      this.current = null;
      return true;
    }
    return false;
  }

  /** The player is held in place: nothing they press reaches the game. */
  get holds(): boolean {
    return this.current !== null;
  }

  /** May a button close the words yet? */
  mayClose(now: number): boolean {
    return !!this.typing && now >= this.typing.closableAt;
  }

  /** How many letters of the words are showing, at this frame (the first appears at once). */
  reveal(frame: number): number | undefined {
    return this.typing ? Math.floor((frame - this.typing.from) / (this.timing?.framesPerLetter ?? 1)) + 1 : undefined;
  }
}
