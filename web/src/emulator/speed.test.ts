import { describe, expect, it } from "vitest";
import { DS_FPS, FRAME_MS, FastBeat, NORMAL_STEP, Pacer, SPEED_STEPS, clampStep, framesPerSecond, speedLabel, speedPercent } from "./speed";

describe("DeSmuME's speeds", () => {
  it("runs at the DS's frame rate, not 60", () => {
    expect(DS_FPS).toBeCloseTo(59.8261, 4);
    expect(FRAME_MS).toBeCloseTo(16.715, 2);
  });
  it("has DeSmuME's speed steps, with 100% as normal and 400% as the top", () => {
    expect(speedLabel(SPEED_STEPS[NORMAL_STEP])).toBe("100%");
    expect(SPEED_STEPS.map(speedLabel)).toEqual(["6.25%", "12.5%", "16.41%", "25%", "37.5%", "50%", "75%", "100%", "125%", "150%", "175%", "200%", "400%"]);
    expect(framesPerSecond(4)).toBeCloseTo(239.3, 1);
  });
  it("keeps a step number inside the table", () => {
    expect([clampStep(-3), clampStep(5.4), clampStep(99)]).toEqual([0, 5, SPEED_STEPS.length - 1]);
  });
  it("shows Fast Forward's speed as a percentage to the nearest 10, so it does not jitter", () => {
    expect(speedPercent(DS_FPS)).toBe(100);
    expect(speedPercent(60 * 4)).toBe(400);
    expect(speedPercent(60 * 4 + 2)).toBe(400);
    expect(speedPercent(60 * 12)).toBe(1200);
    expect(speedPercent(0)).toBe(0);
  });
});

describe("Pacer", () => {
  it("runs one frame when one is due, none before", () => {
    const pacer = new Pacer(1000);
    expect(pacer.due(1000)).toEqual({ frames: 1, dropped: 0 });
    expect(pacer.due(1005)).toEqual({ frames: 0, dropped: 0 });
    expect(pacer.waitMs(1005)).toBeCloseTo(FRAME_MS - 5, 3);
    expect(pacer.due(1000 + FRAME_MS + 0.1).frames).toBe(1);
  });
  it("does not drift: a second of ticks is 59.83 frames", () => {
    const pacer = new Pacer(0);
    let frames = 0;
    for (let now = 0; now < 10000; now += 3) frames += pacer.due(now).frames;
    expect(frames / 10).toBeCloseTo(DS_FPS, 0);
  });
  it("runs several frames at once when ticks are slow, up to a limit", () => {
    const pacer = new Pacer(0);
    pacer.due(0);
    expect(pacer.due(FRAME_MS * 3 + 1).frames).toBe(3);
    const limited = new Pacer(0, 4);
    expect(limited.due(60, 2)).toEqual({ frames: 2, dropped: 0 });
  });
  it("speeds up with the scale, and starts afresh when it changes", () => {
    const pacer = new Pacer(0, 4);
    expect(pacer.periodMs).toBeCloseTo(FRAME_MS / 4, 6);
    pacer.setScale(0.5, 500);
    expect(pacer.periodMs).toBeCloseTo(FRAME_MS * 2, 6);
    expect(pacer.due(500).frames).toBe(1);
    expect(pacer.due(500 + FRAME_MS * 2 - 1).frames).toBe(0);
  });
  it("lets go of frames when far behind instead of racing through them", () => {
    const pacer = new Pacer(0);
    const { frames, dropped } = pacer.due(5000);
    expect(frames).toBe(1);
    expect(dropped).toBeGreaterThan(200);
    expect(pacer.due(5000).frames).toBe(0);
  });
});

describe("Fast Forward's beat", () => {
  /** Runs `ticks` pictures whose frames cost `frame` ms each and the picture `picture` ms more, as the worker would. */
  function run(beat: FastBeat, ticks: number, frame: number, picture: number, start = 1000) {
    let now = start;
    for (let i = 0; i < ticks; i++) {
      const began = now;
      const framesDone = began + (beat.frames - 1) * frame;
      const pictureDone = framesDone + frame + picture;
      beat.finish(began, framesDone, pictureDone, pictureDone);
      now = Math.max(pictureDone, began + beat.waitMs(began));
    }
    return now;
  }

  it("goes up to the number of frames that fit a beat with the picture, in steps, and stays there", () => {
    const beat = new FastBeat();
    run(beat, 600, 3, 2); // the drawn frame costs 5, the others 3: three of those and the drawn one is 14 ms, which fits (a fifth would be 17)
    expect(beat.frames).toBe(4);
    run(beat, 600, 3, 2);
    expect(beat.frames).toBe(4);
  });

  it("comes down when the work does not fit, and then waits a good while before trying to go up", () => {
    const beat = new FastBeat();
    run(beat, 600, 3, 2);
    expect(beat.frames).toBe(4);
    run(beat, 100, 5, 2); // a busier scene: four frames are 22 ms
    expect(beat.frames).toBeLessThan(4);
    const settled = beat.frames;
    run(beat, 100, 1, 1); // easy again, but not for long enough to be trusted yet
    expect(beat.frames).toBe(settled);
    run(beat, 400, 1, 1);
    expect(beat.frames).toBeGreaterThan(settled);
  });

  it("never has fewer than one frame to a picture, however slow the computer", () => {
    const beat = new FastBeat();
    run(beat, 400, 40, 10);
    expect(beat.frames).toBe(1);
  });

  it("keeps the beat of the screen: each picture is due one beat after the one before", () => {
    const beat = new FastBeat();
    beat.finish(1000, 1005, 1008, 1008);
    expect(beat.waitMs(1008)).toBeCloseTo(FastBeat.BEAT_MS - 8, 5);
    beat.finish(1000 + FastBeat.BEAT_MS, 1020, 1024, 1024);
    expect(beat.waitMs(1024)).toBeCloseTo(2 * FastBeat.BEAT_MS - 24, 5);
  });

  it("starts the beat again from now after a hitch, instead of racing through the pictures it missed", () => {
    const beat = new FastBeat();
    beat.finish(1000, 1005, 1008, 1008);
    beat.finish(1020, 1025, 5000, 5000); // the computer stopped for four seconds
    expect(beat.waitMs(5000)).toBe(0);
    beat.finish(5000, 5004, 5008, 5008);
    expect(beat.waitMs(5008)).toBeCloseTo(FastBeat.BEAT_MS - 8, 5);
  });

  /** The number of frames after each of `ticks` pictures whose frames cost `frame` ms and picture `picture` ms more, as `run` does, for a cost that may change from picture to picture. */
  function trace(beat: FastBeat, ticks: number, cost: (tick: number) => { frame: number; picture: number }, start = 1000) {
    let now = start;
    const frames: number[] = [];
    for (let i = 0; i < ticks; i++) {
      const { frame, picture } = cost(i);
      const began = now;
      const framesDone = began + (beat.frames - 1) * frame;
      const pictureDone = framesDone + frame + picture;
      beat.finish(began, framesDone, pictureDone, pictureDone);
      now = Math.max(pictureDone, began + beat.waitMs(began));
      frames.push(beat.frames);
    }
    return frames;
  }
  const changes = (frames: number[]) => frames.filter((value, at) => at > 0 && value !== frames[at - 1]).length;

  it("gets back up from one frame to a picture once the computer can do more (it once stayed at one for good)", () => {
    const beat = new FastBeat();
    run(beat, 40, 11, 1); // a busy computer: the frames are dear and it goes down to one a picture
    expect(beat.frames).toBe(1);
    run(beat, 900, 4, 2); // quiet again, frames of 4 ms: three of them and the picture are 14 ms. Counted from the cost it measured when busy it never looked up again
    expect(beat.frames).toBe(3);
  });

  /** A pseudo-random sequence (the same each time). */
  function randoms(seed: number) {
    let state = seed;
    return () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
  }

  it("goes on with the speed the computer allows between the bursts of another program, and does not stay at one", () => {
    const beat = new FastBeat();
    const next = randoms(7);
    // Every four seconds or so another program takes most of the processor for a second: frames are three and a half times as dear, a little uneven.
    const frames = trace(beat, 3600, (tick) => ({ frame: 2 * (Math.sin(tick / 37) > 0.6 ? 3.5 : 1) * (0.8 + next() * 0.4), picture: 2 })).slice(600);
    expect(frames.filter((count) => count === 1).length / frames.length).toBeLessThan(0.5);
    expect(Math.max(...frames)).toBeGreaterThanOrEqual(4);
  });

  it("is not taken to one frame by a short spell of heavy frames, and goes back up after", () => {
    const beat = new FastBeat();
    run(beat, 600, 2, 2);
    const steady = beat.frames;
    expect(steady).toBe(6);
    const during = trace(beat, 20, () => ({ frame: 6, picture: 2 })); // a spell of 20 pictures (a third of a second) with frames three times as dear
    expect(Math.min(...during)).toBeGreaterThanOrEqual(2);
    run(beat, 1200, 2, 2);
    expect(beat.frames).toBe(steady);
  });

  it("does not run away to a high number on a few light pictures", () => {
    const beat = new FastBeat();
    run(beat, 600, 3, 2);
    expect(beat.frames).toBe(4);
    trace(beat, 30, () => ({ frame: 0.5, picture: 1 }));
    expect(beat.frames).toBe(4);
  });

  it("holds one speed when frames cost about the same each time but not exactly, with a stall now and then (it used to flip between three numbers)", () => {
    const beat = new FastBeat();
    const next = randoms(7);
    const frames = trace(beat, 3600, () => {
      const stall = next() < 0.02 ? 25 : 0; // the computer stops for a moment, one picture in fifty
      return { frame: 2 * (0.75 + next() * 0.5) + stall / 4, picture: 2 + stall / 2 };
    }).slice(600);
    expect(Math.min(...frames)).toBeGreaterThanOrEqual(4);
    expect(changes(frames)).toBeLessThanOrEqual(2);
  });

  it("does not learn from a picture that was not the game's alone, but keeps the beat", () => {
    const beat = new FastBeat();
    run(beat, 600, 3, 2);
    expect(beat.frames).toBe(4);
    for (let i = 0; i < 100; i++) beat.finish(2000 + i * 16, 2000 + i * 16 + 80, 2000 + i * 16 + 90, 2000 + i * 16 + 90, false); // a burst of hidden frames
    expect(beat.frames).toBe(4);
    expect(beat.waitMs(2000 + 99 * 16 + 90)).toBeGreaterThanOrEqual(0);
  });

  it("starts afresh on a reset but keeps the number of frames that suited the computer", () => {
    const beat = new FastBeat();
    run(beat, 600, 3, 2);
    beat.reset();
    expect(beat.frames).toBe(4);
    expect(beat.waitMs(0)).toBe(0);
  });
});
