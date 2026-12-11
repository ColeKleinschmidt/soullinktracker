import { describe, expect, it } from "vitest";
import { DS_FPS, FRAME_MS, NORMAL_STEP, Pacer, SPEED_STEPS, clampStep, framesPerSecond, speedLabel } from "./speed";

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
