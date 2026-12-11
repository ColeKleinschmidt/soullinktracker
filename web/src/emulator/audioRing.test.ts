import { describe, expect, it } from "vitest";
import { AudioRing, TARGET_SECONDS } from "./audioRing";

const RATE = 48000;

/** One second of a steady tone, as the emulator would hand it over: 16-bit, left and right. */
function tone(frames: number, level = 16384): Int16Array {
  const out = new Int16Array(frames * 2);
  for (let i = 0; i < frames; i++) out[2 * i] = out[2 * i + 1] = Math.round(Math.sin(i / 20) * level);
  return out;
}

describe("AudioRing", () => {
  it("plays back what it was given, as floats", () => {
    const ring = new AudioRing(RATE);
    const samples = Int16Array.from([16384, -16384, 8192, 0, 0, 8192, 100, 100]);
    ring.push(samples);
    const left = new Float32Array(3);
    const right = new Float32Array(3);
    expect(ring.pull(left, right, 1)).toBe(3);
    expect(left[0]).toBeCloseTo(0.5, 3);
    expect(right[0]).toBeCloseTo(-0.5, 3);
    expect(left[1]).toBeCloseTo(0.25, 1); // a little off exactly 0.25: with so little buffered the pace is nudged down 2%
  });
  it("is silent, and says so, when it has nothing", () => {
    const ring = new AudioRing(RATE);
    const left = new Float32Array(128).fill(1);
    const right = new Float32Array(128).fill(1);
    expect(ring.pull(left, right, 1)).toBe(0);
    expect(Array.from(left).every((v) => v === 0)).toBe(true);
    ring.push(tone(100));
    ring.pull(new Float32Array(128), new Float32Array(128), 1);
    expect(ring.underruns).toBe(1);
  });
  it("plays twice as fast at double speed: the buffer drains twice as quickly", () => {
    const normal = new AudioRing(RATE);
    const double = new AudioRing(RATE);
    normal.push(tone(4800));
    double.push(tone(4800));
    normal.pull(new Float32Array(1000), new Float32Array(1000), 1);
    double.pull(new Float32Array(1000), new Float32Array(1000), 2);
    expect(normal.buffered).toBeGreaterThan(3700);
    expect(normal.buffered).toBeLessThan(3900);
    expect(double.buffered).toBeGreaterThan(2700);
    expect(double.buffered).toBeLessThan(2900);
  });
  it("nudges its pace to keep about 80 ms ahead, without changing the sound's speed noticeably", () => {
    const target = RATE * TARGET_SECONDS;
    const full = new AudioRing(RATE);
    full.push(tone(target * 2));
    const before = full.buffered;
    full.pull(new Float32Array(1000), new Float32Array(1000), 1);
    // Behind the target the used amount is a little more than a block, never more than 2% more.
    expect(before - full.buffered).toBeGreaterThan(1000);
    expect(before - full.buffered).toBeLessThanOrEqual(1021);
    const low = new AudioRing(RATE);
    low.push(tone(target / 2));
    const lowBefore = low.buffered;
    low.pull(new Float32Array(100), new Float32Array(100), 1);
    expect(lowBefore - low.buffered).toBeLessThan(100);
    expect(lowBefore - low.buffered).toBeGreaterThanOrEqual(98);
  });
  it("drops sound that has piled up rather than play it late", () => {
    const ring = new AudioRing(RATE);
    ring.push(tone(RATE));
    expect(ring.buffered).toBeLessThanOrEqual(RATE * 0.081);
  });
  it("forgets everything on clear", () => {
    const ring = new AudioRing(RATE);
    ring.push(tone(1000));
    ring.clear();
    expect(ring.buffered).toBe(0);
  });
});

describe("AudioRing in Fast Forward", () => {
  it("plays as fast as the game makes the sound, whatever that is, with the buffer neither empty nor overflowing", () => {
    for (const speed of [3, 7, 20]) {
      const ring = new AudioRing(RATE);
      ring.following = true;
      ring.push(tone(Math.round(RATE * 0.08)));
      let played = 0;
      let dropped = 0;
      // A block of 128 frames goes out every 2.67 ms; the game, running `speed` times normal, hands over `speed` times that much sound in bursts of about 8 ms of its running.
      for (let block = 0; block < 3000; block++) {
        if (block % 3 === 0) ring.push(tone(Math.round(128 * 3 * speed)));
        const before = ring.buffered;
        played += ring.pull(new Float32Array(128), new Float32Array(128), "auto");
        if (before > RATE * 0.9) dropped += 1;
      }
      expect(played).toBeGreaterThan(3000 * 128 * 0.97); // never silent
      expect(ring.buffered).toBeGreaterThan(0);
      expect(ring.buffered).toBeLessThan(RATE * 0.9);
      expect(dropped).toBe(0);
    }
  }, 30_000); // a few seconds of simulated sound, three times over: more than the default five on a slower computer
  it("is left alone at a fixed speed when not following", () => {
    const ring = new AudioRing(RATE);
    expect(ring.following).toBe(false);
  });
});
