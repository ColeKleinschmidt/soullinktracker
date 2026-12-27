import { describe, expect, it } from "vitest";
import { TalkLock } from "./followerReaction";
import { DS_FRAME_MS } from "./emotes";
import { LOOK } from "./testGame";

const FRAMES_PER_LETTER = LOOK.talk.framesPerLetter;
const REACTION_MIN_MS = LOOK.talk.leastMs;

const frames = (n: number) => n * DS_FRAME_MS;

describe("a Pokémon that follows has been talked to", () => {
  it("holds the player at once, and drops the reaction if the page never says what it does", () => {
    const lock = new TalkLock(LOOK.talk);
    expect(lock.holds).toBe(false);
    expect(lock.press("self", 1000)).toBe(true);
    expect(lock.holds).toBe(true);
    expect(lock.expire(1200)).toBe(false);
    expect(lock.expire(1500)).toBe(true);
    expect(lock.holds).toBe(false);
  });

  it("cannot be talked to again, nor can the player move, until a quiet reaction is over; then it is as it was", () => {
    const lock = new TalkLock(LOOK.talk);
    lock.press("self", 0);
    lock.react("self", "smile", "hop", true);
    // A hop is 0.3 seconds, but nothing is over before 1.2 seconds.
    for (const t of [50, 400, 900, 1199]) {
      expect(lock.press("self", t), `at ${t}`).toBe(false);
      expect(lock.expire(t)).toBe(false);
      expect(lock.holds).toBe(true);
    }
    expect(lock.expire(REACTION_MIN_MS + 300)).toBe(true);
    expect(lock.holds).toBe(false);
    expect(lock.press("self", REACTION_MIN_MS + 301)).toBe(true);
  });

  it("lasts as long as a long movement, a sway is 1.4 seconds and a moment more", () => {
    const lock = new TalkLock(LOOK.talk);
    lock.press("partner", 0);
    lock.react("partner", "sleep", "sway", true);
    expect(lock.expire(1500)).toBe(false);
    expect(lock.expire(1700)).toBe(true);
  });

  it("ignores what a different Pokémon's page says, and a movement that is not known", () => {
    const lock = new TalkLock(LOOK.talk);
    lock.press("self", 0);
    lock.react("partner", "heart", "hop2", true);
    expect(lock.current?.motion).toBeNull();
    lock.react("self", "heart", "cartwheel" as never, true);
    expect(lock.current?.motion).toBeNull();
  });

  it("prints words a letter at a time, four frames each, and nothing closes them before they are all out", () => {
    const lock = new TalkLock(LOOK.talk);
    lock.press("self", 0);
    lock.react("self", "heart", "nuzzle", false);
    // 40 letters: 160 frames, 2.67 seconds.
    lock.wordsUp(40, 10, frames(10));
    expect(lock.reveal(10)).toBe(1);
    expect(lock.reveal(10 + FRAMES_PER_LETTER)).toBe(2);
    expect(lock.reveal(10 + 40 * FRAMES_PER_LETTER)).toBeGreaterThanOrEqual(40);
    expect(lock.mayClose(frames(10) + 500)).toBe(false);
    expect(lock.mayClose(frames(10) + 2600)).toBe(false);
    expect(lock.mayClose(frames(10) + 2700)).toBe(true);
    // While the words are up the reaction does not run out by itself.
    expect(lock.expire(frames(10) + 60_000)).toBe(false);
    expect(lock.press("self", frames(10) + 60_000)).toBe(false);
    lock.closed();
    expect(lock.holds).toBe(false);
    expect(lock.press("self", frames(10) + 60_001)).toBe(true);
  });

  it("holds even a short line for the least time, 1.2 seconds, so it cannot be skipped through", () => {
    const lock = new TalkLock(LOOK.talk);
    lock.press("self", 0);
    lock.react("self", "smile", "hop", false);
    lock.wordsUp(10, 6, frames(6));
    // Ten letters take 0.67 seconds to print, a hop 0.3: still not closable until 1.2.
    expect(lock.mayClose(900)).toBe(false);
    expect(lock.mayClose(1199)).toBe(false);
    expect(lock.mayClose(1200)).toBe(true);
  });

  it("prints the words once, even if the screen is sent again", () => {
    const lock = new TalkLock(LOOK.talk);
    lock.press("self", 0);
    lock.react("self", "smile", "hop", false);
    lock.wordsUp(30, 5, frames(5));
    const at = lock.reveal(50);
    lock.wordsUp(30, 50, frames(50));
    expect(lock.reveal(50)).toBe(at);
  });

  it("holds for a while if the words were promised and never came up, then lets go", () => {
    const lock = new TalkLock(LOOK.talk);
    lock.press("self", 0);
    lock.react("self", "smile", "hop", false);
    expect(lock.expire(2900)).toBe(false);
    expect(lock.expire(3000)).toBe(true);
  });
});
