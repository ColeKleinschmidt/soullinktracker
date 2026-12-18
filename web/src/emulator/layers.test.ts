import { describe, expect, it } from "vitest";
import { LayerKeeper, coveredBy2D, pictureFade, type Layers } from "./layers";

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

describe("the screen fading to black", () => {
  /** A whole screen: the 3D layer one colour (6-bit 40, 30, 50, which is 165, 123, 206 on the picture), the picture it makes times `by`, and over the right quarter a menu's white. */
  const screen = (by: number, menu = false) => {
    const layer = new Uint8Array(256 * 192 * 4);
    const picture = new Uint8Array(256 * 192 * 4);
    for (let y = 0; y < 192; y++) for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      layer.set([40, 30, 50, 31], i);
      const covered = menu && x >= 192;
      picture.set(covered ? [255, 255, 255, 255] : [Math.round(165 * by), Math.round(123 * by), Math.round(206 * by), 255], i);
    }
    return { layer, picture };
  };

  it("is nothing on a screen that is not faded, and the part left on one that is", () => {
    expect(pictureFade(screen(1).picture, 0, screen(1).layer, 0)).toBe(1);
    const half = screen(0.5);
    expect(pictureFade(half.picture, 0, half.layer, 0)).toBeCloseTo(0.5, 1);
    const black = screen(0.05);
    expect(pictureFade(black.picture, 0, black.layer, 0)).toBeLessThan(0.1);
  });

  it("is not thrown by a menu over part of the screen", () => {
    const quarter = screen(1, true);
    expect(pictureFade(quarter.picture, 0, quarter.layer, 0)).toBe(1);
    const both = screen(0.5, true);
    expect(pictureFade(both.picture, 0, both.layer, 0)).toBeCloseTo(0.5, 1);
  });

  it("does not take the steps of a deep fade for something drawn over the 3D, and still sees a menu's white in it", () => {
    // Measured on the real game (the Start menu fading to the party screen, the fade at 0.45): ground colours come out in steps of 8.
    const six = (value: number) => Math.round((value * 63) / 255);
    for (const [layer, picture] of [[173, 66], [90, 41], [156, 66], [123, 49], [132, 49]]) {
      expect(coveredBy2D([picture, picture, picture, 255], 0, [six(layer), six(layer), six(layer), 31], 0, 0.4527)).toBe(false);
    }
    const ground = [six(173), six(173), six(173), 31];
    expect(coveredBy2D([116, 116, 116, 255], 0, ground, 0, 0.4527)).toBe(true);
  });

  it("is nothing left of the screen when it is black all over and there is no 3D to measure by, and not a fade when it is only dark", () => {
    const empty = new Array(256 * 192 * 4).fill(0);
    const black = new Array(256 * 192 * 4).fill(0);
    expect(pictureFade(black, 0, empty, 0)).toBe(0);
    const dim = new Array(256 * 192 * 4).fill(40);
    expect(pictureFade(dim, 0, empty, 0)).toBe(1);
  });

  it("does not take a fade for something drawn over the 3D", () => {
    const half = screen(0.5);
    expect(coveredBy2D(half.picture, 0, half.layer, 0)).toBe(true);
    expect(coveredBy2D(half.picture, 0, half.layer, 0, 0.5)).toBe(false);
  });
});
