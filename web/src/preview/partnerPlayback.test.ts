import { describe, expect, test } from "vitest";
import { MAX_DELAY_MS, MAX_SEGMENT_MS, MIN_DELAY_MS, Playback, SAMPLE_MS, SMOOTH, SNAP_TILES, START_DELAY_MS, positionAt, type Sample, type Spot } from "./partnerPlayback";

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

describe("how far behind the marker is drawn", () => {
  // Position k is written at k * 500 ms and the page hears of it `lag` ms later. To set off from one position toward the next the marker must already know the next, so what
  // it needs is the lag and the half second between the two.
  const lagged = (lags: number[]) => {
    const playback = new Playback([0, 0], 0);
    lags.forEach((lag, index) => playback.push([index + 1, 0], (index + 1) * SAMPLE_MS, (index + 1) * SAMPLE_MS + lag));
    return playback;
  };

  test("starts at the usual, and a quick connection wants less, though never less than the least", () => {
    expect(new Playback([0, 0], 0).wantedDelay).toBe(START_DELAY_MS);
    const quick = lagged([0, 50, 20, 80]).wantedDelay;
    expect(quick).toBeLessThan(START_DELAY_MS);
    expect(quick).toBeGreaterThanOrEqual(MIN_DELAY_MS);
  });

  test("grows to cover the slowest of the last few positions to arrive, with some to spare, up to a limit", () => {
    // The slowest took 900 ms to arrive: the marker has to be a half second more than that behind to know where it is going.
    expect(lagged([100, 900, 300]).wantedDelay).toBeGreaterThan(900 + SAMPLE_MS);
    expect(lagged([100, 900, 300]).wantedDelay).toBeLessThan(MAX_DELAY_MS);
    expect(lagged([2400, 2400]).wantedDelay).toBe(MAX_DELAY_MS);
  });

  test("does not count a page that was in the background and heard of old positions all at once", () => {
    expect(lagged([100, 9000, 150]).wantedDelay).toBeLessThan(START_DELAY_MS);
  });

  test("forgets a slow spell once the last sixteen positions have been quick", () => {
    expect(lagged([1500, ...Array(16).fill(100)]).wantedDelay).toBe(lagged(Array(16).fill(100)).wantedDelay);
  });

  test("moves toward what is wanted a little at a time: slower than time when it grows, a tenth as fast when it shrinks", () => {
    const playback = lagged([1400]);
    const wanted = playback.wantedDelay;
    expect(wanted).toBeGreaterThan(START_DELAY_MS);
    playback.tick(100);
    expect(playback.delay).toBe(START_DELAY_MS + 50);
    for (let step = 0; step < 100; step++) playback.tick(100);
    expect(playback.delay).toBe(wanted);
    const quick = lagged([100]);
    quick.delay = 1500;
    quick.tick(100);
    expect(quick.delay).toBe(1490);
    for (let step = 0; step < 100; step++) quick.tick(100);
    expect(quick.delay).toBe(quick.wantedDelay);
  });
});

describe("a walk whose positions reach the page late, and bunched", () => {
  /** Five tiles a second, sampled twice a second; each position is sent late by up to `worst` ms, in order (a queue), and the page looks every 250 ms. Drawn 60 times a second. */
  function played(worst: number, seed: number) {
    let rng = seed;
    const random = () => { rng = (rng * 1664525 + 1013904223) % 4294967296; return rng / 4294967296; };
    const playback = new Playback([0, 0], 0);
    const arrivals: { at: number; heard: number; x: number }[] = [];
    let receipt = 0;
    const offset = random() * 250;
    for (let k = 1; k <= 70; k++) {
      receipt = Math.max(receipt, k * SAMPLE_MS + random() * worst);
      arrivals.push({ at: k * SAMPLE_MS, heard: Math.ceil((receipt - offset) / 250) * 250 + offset, x: k * 2.5 });
    }
    let next = 0, before = 0, last = 0;
    const speeds: number[] = [];
    for (let now = 0; now < 34_000; now += 1000 / 60) {
      while (next < arrivals.length && arrivals[next].heard <= now) { const a = arrivals[next++]; playback.push([a.x, 0], a.at, a.heard); }
      playback.tick(now - last);
      last = now;
      const moment = now - playback.delay;
      const x = playback.at(moment)[0];
      playback.prune(moment);
      speeds.push((x - before) * 60);
      before = x;
    }
    // After it has learnt how late things come (the first ten seconds), until the walk is over.
    return speeds.slice(600, 1900);
  }

  test.each([0, 250])("is one perfectly steady movement when each position is sent up to %i ms late", (worst) => {
    for (const seed of [1, 2, 3]) {
      const speeds = played(worst, seed);
      expect(Math.min(...speeds)).toBeGreaterThan(5 * 0.98);
      expect(Math.max(...speeds)).toBeLessThan(5 * 1.02);
    }
  });

  test.each([600, 900, 1500])("never stands still and never bursts, though each position is sent up to %i ms late", (worst) => {
    for (const seed of [1, 2, 3]) {
      const speeds = played(worst, seed);
      // On a slow connection the marker has to fall further behind from time to time and slows to half pace while it does, and hurries a little when it can come closer;
      // it never stops (it would be a stall) and never goes faster than a tenth over (it would be a jump).
      expect(Math.min(...speeds)).toBeGreaterThan(5 * 0.45);
      expect(Math.max(...speeds)).toBeLessThan(5 * 1.12);
    }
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
