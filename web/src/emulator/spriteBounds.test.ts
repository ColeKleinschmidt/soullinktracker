import { describe, expect, it } from "vitest";
import { followerFrame, frameCentres, sheetCut } from "./spriteBounds";

describe("how a following Pokémon's sheet is cut", () => {
  it("takes its pictures as square, as tall as the sheet", () => {
    expect(sheetCut(192, 32)).toEqual({ size: 32, count: 6 });
    expect(sheetCut(384, 64)).toEqual({ size: 64, count: 6 });
    expect(sheetCut(256, 32)).toEqual({ size: 32, count: 8 });
  });

  it("turns the left picture round to face right, unless the sheet has its own", () => {
    expect(followerFrame(3, true, 6)).toEqual({ frame: 5, flip: true });
    expect(followerFrame(3, true, 8)).toEqual({ frame: 7, flip: false });
    expect(followerFrame(2, false, 8)).toEqual({ frame: 4, flip: false });
  });
});

/** A sheet of `count` 32 by 32 pictures, each with one drawn column span [left, right] from `spans`. */
function sheet(spans: ([number, number] | null)[]) {
  const width = spans.length * 32;
  const pixels = new Uint8ClampedArray(width * 32 * 4);
  spans.forEach((span, frame) => {
    if (!span) return;
    for (let y = 8; y < 30; y++) for (let x = span[0]; x <= span[1]; x++) pixels[(y * width + frame * 32 + x) * 4 + 3] = 255;
  });
  return { pixels, width };
}

describe("where a Pokémon is drawn in its picture", () => {
  it("is the middle of what is drawn, which is not always the middle of the square", () => {
    // Drawn from column 6 to 21: its middle is at 14, two to the left of the square's 16.
    const { pixels, width } = sheet([[6, 21], [6, 21]]);
    expect(frameCentres(pixels, width, 2)).toEqual([14, 14]);
  });

  it("is the same for the two pictures of a way, so it does not slide as it steps", () => {
    const { pixels, width } = sheet([[8, 23], [10, 25], [4, 19], [4, 19]]);
    const centres = frameCentres(pixels, width, 4);
    expect(centres[0]).toBe(centres[1]);
    expect(centres[0]).toBe((16 + 18) / 2);
    expect(centres[2]).toBe(12);
  });

  it("is the usual middle for a picture with nothing drawn", () => {
    const { pixels, width } = sheet([null, null]);
    expect(frameCentres(pixels, width, 2)).toEqual([15.5, 15.5]);
  });
});
