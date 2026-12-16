import { describe, expect, it } from "vitest";
import { NOTHING_DRAWN, distanceOf, fitDepth, heroProfile, isHeroPixel } from "./occlusion";

describe("fitting the game's depth to distance", () => {
  it("finds the a and b of d = a + b / w from ground at several distances", () => {
    const a = 20134540;
    const b = -3021658161;
    const samples = Array.from({ length: 60 }, (_, i) => ({ w: 600 + i * 2.5, d: a + b / (600 + i * 2.5) }));
    const model = fitDepth(samples)!;
    expect(model.b / b).toBeCloseTo(1, 2);
    expect(distanceOf(model, a + b / 640)).toBeCloseTo(640, 0);
  });

  it("is not a model when the depths do not vary with distance (a black screen, a frame the 3D has not drawn): they agree with a flat line, which tells no distance", () => {
    const flat = Array.from({ length: 40 }, (_, i) => ({ w: 600 + i * 3, d: 0 }));
    expect(fitDepth(flat)).toBeNull();
    const same = Array.from({ length: 40 }, (_, i) => ({ w: 600 + i * 3, d: 15508376 }));
    expect(fitDepth(same)).toBeNull();
  });

  it("is null for too few samples", () => {
    expect(fitDepth([{ w: 600, d: 1 }, { w: 700, d: 2 }])).toBeNull();
  });
});

describe("the player's own picture in the depth", () => {
  const spot = { x: 128, y: 96, scale: 1 };
  /** The picture is upright, so its depth goes by the row: the head (up the screen) nearer than the feet. */
  const picture = (x: number, y: number) => (x >= 112 && x <= 144 && y >= 69 && y <= 99 ? 15_000_000 + (y - 69) * 5900 : 0x00ffffff);

  it("is found as a line down the rows, and told from what is in front of or behind it", () => {
    const line = heroProfile(picture, spot)!;
    expect(line).not.toBeNull();
    expect(line.slope).toBeCloseTo(5900, -1);
    expect(isHeroPixel(line, 80, 15_000_000 + 11 * 5900)).toBe(true);
    // A tree's depth, or the ground behind, at the same row is not the player.
    expect(isHeroPixel(line, 80, 15_000_000 + 11 * 5900 + 40_000)).toBe(false);
    expect(isHeroPixel(line, 80, 15_000_000 + 11 * 5900 - 40_000)).toBe(false);
  });

  it("is not found when nothing is drawn there (a black screen) or a thing is over it", () => {
    expect(heroProfile(() => NOTHING_DRAWN, spot)).toBeNull();
    const noisy = (_x: number, y: number) => 1_000_000 + ((y * 7919) % 13) * 900_000;
    expect(heroProfile(noisy, spot)).toBeNull();
  });
});
