import { describe, expect, it } from "vitest";
import { AudioFade, ramp } from "./audioFade";

describe("the sound over the menus driven unseen", () => {
  it("goes down over the fade while hidden and comes back over the fade when shown, never jumping", () => {
    const fade = new AudioFade();
    const gains: number[] = [1];
    for (let i = 0; i < 20; i++) gains.push(fade.step(true, 16.7, 200).to);
    expect(gains[12]).toBeLessThan(0.01);
    expect(fade.silent).toBe(true);
    for (let i = 1; i < gains.length; i++) expect(Math.abs(gains[i] - gains[i - 1])).toBeLessThan(0.09);
    const back: number[] = [0];
    for (let i = 0; i < 20; i++) back.push(fade.step(false, 16.7, 200).to);
    expect(back[back.length - 1]).toBe(1);
    for (let i = 1; i < back.length; i++) expect(Math.abs(back[i] - back[i - 1])).toBeLessThan(0.09);
  });

  it("turns a block of samples down along a straight line and leaves an untouched one alone", () => {
    const block = Int16Array.from([1000, -1000, 1000, -1000, 1000, -1000, 1000, -1000]);
    ramp(block, 1, 0);
    expect(Array.from(block)).toEqual([750, -750, 500, -500, 250, -250, 0, 0]);
    const same = Int16Array.from([5, 6, 7, 8]);
    ramp(same, 1, 1);
    expect(Array.from(same)).toEqual([5, 6, 7, 8]);
  });
});
