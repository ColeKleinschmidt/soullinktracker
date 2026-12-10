import { describe, expect, test } from "vitest";
import { MAX_SEGMENT_MS, Playback, SAMPLE_MS, SMOOTH, SNAP_TILES, positionAt, type Sample, type Spot } from "./partnerPlayback";

/** The speed (tiles) over each `window` ms between `from` and `to`, played from `playback`. */
function speeds(playback: Playback, from: number, to: number, window = 100): number[] {
  const out: number[] = [];
  for (let t = from; t + window <= to; t += window) {
    const a = playback.at(t), b = playback.at(t + window);
    out.push(Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return out;
}
const spread = (list: number[]) => Math.max(...list) / Math.min(...list);

/** A walk along x: the game writes a position every 500 ms, `steps` tiles apart in turn. */
function walk(steps: number[], start = 0): Playback {
  const playback = new Playback([start, 0], 0);
  let x = start;
  steps.forEach((step, index) => { x += step; playback.push([x, 0], (index + 1) * SAMPLE_MS); });
  return playback;
}

describe("the line between two positions", () => {
  const samples: Sample[] = [{ at: 1000, pos: [0, 0] }, { at: 1500, pos: [2, 0] }, { at: 2000, pos: [4, 2] }];

  test("is walked at an even pace, and held before the first and after the last", () => {
    expect(positionAt(samples, 0)).toEqual([0, 0]);
    expect(positionAt(samples, 1250)).toEqual([1, 0]);
    expect(positionAt(samples, 1750)).toEqual([3, 1]);
    expect(positionAt(samples, 9000)).toEqual([4, 2]);
  });

  test("a jump (a door, a warp) is held until its moment and then snapped, never swept across the map", () => {
    const jump: Sample[] = [{ at: 0, pos: [0, 0] }, { at: 500, pos: [1, 0] }, { at: 1000, pos: [SNAP_TILES + 10, 0] }];
    expect(positionAt(jump, 999)).toEqual([1, 0]);
    expect(positionAt(jump, 1000)).toEqual([SNAP_TILES + 10, 0]);
  });
});

describe("a walk", () => {
  test("at an even pace is played at an even pace", () => {
    const list = speeds(walk([2, 2, 2, 2, 2, 2, 2, 2, 2, 2]), 1500, 4500);
    expect(spread(list)).toBeLessThan(1.05);
  });

  test("whose steps are two tiles and then three (a whole tile either way) is played far more evenly than it was written", () => {
    const steps = [2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3];
    // As written, played from one position to the next, the pace flutters by half again.
    const raw = new Playback([0, 0], 0);
    let x = 0;
    steps.forEach((step, index) => { x += step; raw.samples.push({ at: (index + 1) * SAMPLE_MS, pos: [x, 0] }); });
    expect(spread(speeds(raw, 1500, 5000))).toBeGreaterThan(1.3);
    // Averaged over the last three, the flutter is mostly gone.
    expect(spread(speeds(walk(steps), 1500, 5000))).toBeLessThan(1.2);
  });

  test("keeps up with the game: after the average, it is where the game was a sample or so earlier, and no further behind", () => {
    const playback = walk([2, 2, 2, 2, 2, 2, 2, 2]);
    // At the time of the last position the played one is the average of the last three: one sample behind in a steady walk.
    const last = playback.samples[playback.samples.length - 1];
    expect(last.pos[0]).toBeCloseTo(16 - 2, 5);
  });
});

describe("a start and a stop", () => {
  test("a first step after standing still starts when it arrives, not at the old time of the position before", () => {
    const playback = new Playback([0, 0], 0);
    playback.push([2, 0], 10_000);
    // Nothing moves until a second before the new position's time, then it goes the whole way (here, to the average of the two).
    expect(playback.at(10_000 - MAX_SEGMENT_MS)).toEqual([0, 0]);
    expect(playback.at(10_000 - MAX_SEGMENT_MS / 2)[0]).toBeGreaterThan(0);
    expect(playback.at(10_000)).toEqual([1, 0]);
  });

  test("stopping is brought to the tile they stand on, a step at a time, and then it stops asking", () => {
    const playback = walk([2, 2, 2, 2]);
    expect(playback.newest).toEqual([8, 0]);
    let calls = 0;
    while (playback.settle()) {
      calls++;
      expect(calls).toBeLessThanOrEqual(SMOOTH);
    }
    expect(playback.samples[playback.samples.length - 1].pos).toEqual([8, 0]);
    expect(playback.settle()).toBe(false);
  });

  test("standing still from the start has nothing to settle", () => {
    expect(new Playback([5, 5], 0).settle()).toBe(false);
  });
});

describe("a jump", () => {
  test("starts the average again, so a door is not smeared across the map", () => {
    const playback = walk([2, 2, 2]);
    playback.push([200, 7] as Spot, 4000);
    expect(playback.samples[playback.samples.length - 1].pos).toEqual([200, 7]);
    // The sample before it is still the old walk's, held until the jump's moment.
    expect(playback.at(3999)[0]).toBeLessThan(10);
    expect(playback.at(4000)).toEqual([200, 7]);
  });
});

describe("the samples", () => {
  test("stay in order even when a position is said to have been written before the last", () => {
    const playback = new Playback([0, 0], 1000);
    playback.push([1, 0], 900);
    playback.push([2, 0], 900);
    const times = playback.samples.map((sample) => sample.at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(times).size).toBe(times.length);
  });

  test("played-through ones are forgotten, all but the one before the moment", () => {
    const playback = walk([2, 2, 2, 2, 2, 2]);
    playback.prune(2200);
    expect(playback.samples[0].at).toBeLessThanOrEqual(2200);
    expect(playback.samples[1].at).toBeGreaterThan(2200);
    expect(playback.at(2250)[0]).toBeGreaterThan(playback.at(2200)[0]);
  });
});
