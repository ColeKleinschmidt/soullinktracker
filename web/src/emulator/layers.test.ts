import { describe, expect, it } from "vitest";
import { coveredBy2D } from "./layers";

/** A pixel of the picture and one of the 3D layer, one after the other in a made-up memory: the picture's first. */
const memory = (picture: number[], layer: number[]) => ({ bytes: [...picture, ...layer], final: 0, colour: 4 });

describe("what the game drew over its 3D", () => {
  it("is nothing where the picture is the 3D layer's colour, cut to five bits and spread over eight", () => {
    // 6-bit 23, 13, 14 are 90, 49, 57 on the picture (23 >> 1 = 11: 11 * 8 + 11 / 4).
    const m = memory([90, 49, 57, 255], [23, 13, 14, 31]);
    expect(coveredBy2D(m.bytes, m.final, m.colour)).toBe(false);
  });

  it("is something where the picture is another colour (a menu's white over the ground)", () => {
    const m = memory([255, 255, 255, 255], [23, 13, 14, 31]);
    expect(coveredBy2D(m.bytes, m.final, m.colour)).toBe(true);
  });

  it("is one colour off in one channel at most before it counts", () => {
    const near = memory([91, 49, 57, 255], [23, 13, 14, 31]);
    expect(coveredBy2D(near.bytes, near.final, near.colour)).toBe(false);
    const far = memory([95, 49, 57, 255], [23, 13, 14, 31]);
    expect(coveredBy2D(far.bytes, far.final, far.colour)).toBe(true);
  });

  it("is not asked where the 3D did not draw fully (what is behind is not known)", () => {
    const m = memory([255, 255, 255, 255], [0, 0, 0, 0]);
    expect(coveredBy2D(m.bytes, m.final, m.colour)).toBe(false);
    const half = memory([255, 255, 255, 255], [23, 13, 14, 15]);
    expect(coveredBy2D(half.bytes, half.final, half.colour)).toBe(false);
  });
});
