import { describe, expect, it } from "vitest";
import { SfxMixer, render } from "./sfx";

describe("the menu sounds", () => {
  it("are short, quiet enough not to clip, and start and end near silence", () => {
    for (const sound of ["open", "move", "select", "back"] as const) {
      const samples = render(sound, 48000);
      expect(samples.length).toBeGreaterThan(48000 * 0.02);
      expect(samples.length).toBeLessThan(48000 * 0.4);
      expect(Math.max(...Array.from(samples, Math.abs))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(samples[0])).toBeLessThan(0.01);
      expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.02);
    }
  });

  it("are added to the game's sound a block at a time and then leave it alone", () => {
    const mixer = new SfxMixer(48000);
    const quiet = new Int16Array(2 * 1000);
    mixer.mixInto(quiet);
    expect(quiet.every((sample) => sample === 0)).toBe(true);
    mixer.play("select");
    const block = new Int16Array(2 * 1000).fill(1000);
    mixer.mixInto(block);
    expect(block.some((sample) => sample !== 1000)).toBe(true);
    expect(block.every((sample) => sample >= -32768 && sample <= 32767)).toBe(true);
    // Left and right the same, and a long wait later it is over.
    expect(block[100]).toBe(block[101]);
    for (let i = 0; i < 20; i++) mixer.mixInto(new Int16Array(2 * 1000));
    expect(mixer.playing).toBe(false);
  });
});
