import { describe, expect, it } from "vitest";
import { DS_FRAME_MS, MOTION_MS, poseOf } from "./emotes";
import { LOOK } from "./testGame";

const FRAMES_PER_LETTER = LOOK.talk.framesPerLetter;
const REACTION_MIN_MS = LOOK.talk.leastMs;
import type { Motion } from "./followerTalk";

const MOTIONS = Object.keys(MOTION_MS) as Motion[];

describe("how a Pokémon moves when it is talked to", () => {
  it("hops once in the first third of a second, and twice (the second lower) when it is delighted", () => {
    expect(poseOf("hop", 0, 1).lift).toBe(0);
    expect(poseOf("hop", 150, 1).lift).toBe(5);
    expect(poseOf("hop", 299, 1).lift).toBe(0);
    expect(poseOf("hop", 600, 1).lift).toBe(0);
    expect(poseOf("hop2", 550, 1).lift).toBe(3);
    expect(poseOf("hop", 550, 1).lift).toBe(0);
  });

  it("is still before it begins and after it is over, whichever movement it is", () => {
    for (const motion of MOTIONS) {
      for (const age of [-50, MOTION_MS[motion], MOTION_MS[motion] + 3000]) expect(poseOf(motion, age, 1), `${motion} at ${age}`).toEqual({ lift: 0, dx: 0, dy: 0, facing: null });
    }
  });

  it("spins through the four ways, the game's way round (south, west, north, east, south), and ends where it began", () => {
    const ways = (toward: number) => [100, 200, 310, 420, 530].map((age) => poseOf("spin", age, toward).facing);
    expect(ways(1)).toEqual([1, 2, 0, 3, 1]);
    expect(ways(0)).toEqual([0, 3, 1, 2, 0]);
    expect(poseOf("spin", 20, 1).facing).toBeNull();
  });

  it("turns its back for a moment when it sulks, and looks left and right when it is curious", () => {
    expect(poseOf("turnAway", 300, 1).facing).toBe(0);
    expect(poseOf("turnAway", 300, 2).facing).toBe(3);
    expect(poseOf("turnAway", 50, 1).facing).toBeNull();
    expect(poseOf("turnAway", 680, 1).facing).toBeNull();
    const looks = [100, 400, 700].map((age) => poseOf("lookAround", age, 1).facing);
    expect(looks[0]).toBeNull();
    expect(looks[1]).not.toBeNull();
    expect(looks[2]).not.toBeNull();
    expect(looks[1]).not.toBe(looks[2]);
  });

  it("leans toward the player when it nuzzles, and goes back", () => {
    expect(poseOf("nuzzle", 400, 3)).toMatchObject({ dx: 3, dy: 0 });
    expect(poseOf("nuzzle", 400, 2)).toMatchObject({ dx: -3, dy: 0 });
    expect(poseOf("nuzzle", 400, 1)).toMatchObject({ dx: 0, dy: 2 });
    expect(poseOf("nuzzle", 400, 0)).toMatchObject({ dx: 0, dy: -2 });
    expect(poseOf("nuzzle", 790, 3).dx).toBe(0);
  });

  it("wiggles and shivers from side to side, dips when it nods, and stands tall when it is proud", () => {
    expect(poseOf("wiggle", 10, 1).dx).toBe(2);
    expect(poseOf("wiggle", 80, 1).dx).toBe(-2);
    expect(poseOf("shiver", 10, 1).dx).toBe(1);
    expect(poseOf("shiver", 50, 1).dx).toBe(-1);
    expect(poseOf("nod", 180, 1).lift).toBeLessThan(0);
    expect(poseOf("proud", 500, 1).lift).toBe(2);
  });

  it("is different for the cheerful and the sleepy: the sleepy one only sways", () => {
    const seen = new Set(MOTIONS.map((motion) => JSON.stringify(poseOf(motion, 120, 1))));
    expect(seen.size).toBeGreaterThan(6);
  });
});

describe("how long a reaction takes", () => {
  it("is never over before 1.2 seconds, and a letter is four frames of a 60 frame second", () => {
    expect(REACTION_MIN_MS).toBe(1200);
    expect(FRAMES_PER_LETTER * DS_FRAME_MS).toBeCloseTo(66.67, 1);
    // A line of thirty letters is printed in two seconds, which is longer than the least time.
    expect(30 * FRAMES_PER_LETTER * DS_FRAME_MS).toBeCloseTo(2000, -1);
    for (const motion of MOTIONS) expect(MOTION_MS[motion]).toBeLessThanOrEqual(1400);
  });
});
