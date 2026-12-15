import { describe, expect, it } from "vitest";
import { LayerKeeper, coveredBy2D, type Layers } from "./layers";

/** A pixel of the picture and one of the 3D layer. */
const memory = (picture: number[], layer: number[]) => ({ picture, layer });
const covered = (m: { picture: number[]; layer: number[] }) => coveredBy2D(m.picture, 0, m.layer, 0);

describe("what the game drew over its 3D", () => {
  it("is nothing where the picture is the 3D layer's colour, cut to five bits and spread over eight", () => {
    // 6-bit 23, 13, 14 are 90, 49, 57 on the picture (23 >> 1 = 11: 11 * 8 + 11 / 4).
    const m = memory([90, 49, 57, 255], [23, 13, 14, 31]);
    expect(covered(m)).toBe(false);
  });

  it("is something where the picture is another colour (a menu's white over the ground)", () => {
    const m = memory([255, 255, 255, 255], [23, 13, 14, 31]);
    expect(covered(m)).toBe(true);
  });

  it("is one colour off in one channel at most before it counts", () => {
    const near = memory([91, 49, 57, 255], [23, 13, 14, 31]);
    expect(covered(near)).toBe(false);
    const far = memory([95, 49, 57, 255], [23, 13, 14, 31]);
    expect(covered(far)).toBe(true);
  });

  it("is not asked where the 3D did not draw fully (what is behind is not known)", () => {
    const m = memory([255, 255, 255, 255], [0, 0, 0, 0]);
    expect(covered(m)).toBe(false);
    const half = memory([255, 255, 255, 255], [23, 13, 14, 15]);
    expect(covered(half)).toBe(false);
  });
});

describe("which 3D goes with the picture", () => {
  const layers = (value: number): Layers => ({ colour: new Uint8Array(256 * 192 * 4).fill(value), depth: new Uint32Array(256 * 192).fill(value) });

  it("is the core's own at first, and the copy of the one before after a frame that was drawn", () => {
    const keeper = new LayerKeeper();
    const first = layers(1);
    expect(keeper.forPicture(first)).toBe(first);
    keeper.after(true, first);
    // The core's buffers have moved on to the next picture's: the picture is made from the copy.
    const second = layers(2);
    expect(keeper.forPicture(second).colour[0]).toBe(1);
    expect(keeper.forPicture(second).depth[0]).toBe(1);
    keeper.after(true, second);
    expect(keeper.forPicture(layers(3)).colour[0]).toBe(2);
  });

  it("forgets after a frame that was not drawn, and when there is nothing to copy", () => {
    const keeper = new LayerKeeper();
    keeper.after(true, layers(1));
    keeper.after(false, layers(2));
    const now = layers(3);
    expect(keeper.forPicture(now)).toBe(now);
    keeper.after(true, layers(4));
    keeper.after(true, null);
    expect(keeper.forPicture(now)).toBe(now);
  });
});
