import { describe, expect, it } from "vitest";
import { distanceOf, fitDepth } from "./occlusion";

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
