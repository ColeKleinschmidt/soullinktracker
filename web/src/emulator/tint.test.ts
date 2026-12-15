import { describe, expect, it } from "vitest";
import { MOST_ERROR, clampLight, easeLight, measureLight } from "./tint";

/** A made-up 32 by 32 character: an opaque blob of varied colours on transparent. */
function character(seed: number) {
  const rgba = new Uint8ClampedArray(32 * 32 * 4);
  for (let y = 4; y < 30; y++) {
    for (let x = 8 + (y % 3); x < 24 - (y % 4); x++) {
      const i = (y * 32 + x) * 4;
      rgba[i] = 60 + ((x * 7 + y * seed) % 150);
      rgba[i + 1] = 40 + ((x * 3 + y * 11 * seed) % 170);
      rgba[i + 2] = 80 + ((x * 13 + y * 5) % 120);
      rgba[i + 3] = 255;
    }
  }
  return { rgba };
}

/** A screen 256 wide with the character drawn at (left, top), every colour lit by `light`, on a grey ground. */
function screenWith(picture: { rgba: Uint8ClampedArray }, left: number, top: number, light: [number, number, number]) {
  const screen = new Uint8ClampedArray(256 * 192 * 4);
  for (let i = 0; i < screen.length; i += 4) { screen[i] = 90; screen[i + 1] = 90; screen[i + 2] = 100; screen[i + 3] = 255; }
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const from = (y * 32 + x) * 4;
    if (picture.rgba[from + 3] < 128) continue;
    const at = ((top + y) * 256 + left + x) * 4;
    for (let c = 0; c < 3; c++) screen[at + c] = picture.rgba[from + c] * light[c];
  }
  return screen;
}

describe("the light the game puts on its people", () => {
  const mine = character(5);
  const other = character(9);
  it("is the ratio of the screen's colours to the picture's, found among the pictures it might be", () => {
    const screen = screenWith(mine, 113, 69, [0.57, 0.59, 0.98]);
    const found = measureLight(screen, 256, 113, 69, [other, mine])!;
    expect(found.index).toBe(1);
    expect(found.light.r).toBeCloseTo(0.57, 1);
    expect(found.light.g).toBeCloseTo(0.59, 1);
    expect(found.light.b).toBeCloseTo(0.98, 1);
    expect(found.error).toBeLessThan(0.02);
  });

  it("is untouched daylight when the picture is on the screen as it is", () => {
    const found = measureLight(screenWith(mine, 20, 30, [1, 1, 1]), 256, 20, 30, [mine])!;
    expect(found.light.r).toBeCloseTo(1, 2);
    expect(found.light.b).toBeCloseTo(1, 2);
  });

  it("is far from any picture when the one on the screen is another (so it is not believed)", () => {
    const found = measureLight(screenWith(other, 113, 69, [0.6, 0.6, 0.9]), 256, 113, 69, [mine])!;
    expect(found.error).toBeGreaterThan(MOST_ERROR);
  });

  it("finds nothing where there is no picture to compare (off the screen, or nothing opaque)", () => {
    expect(measureLight(new Uint8ClampedArray(256 * 192 * 4), 256, 0, 0, [{ rgba: new Uint8ClampedArray(32 * 32 * 4) }])).toBeNull();
    expect(measureLight(new Uint8ClampedArray(256 * 4), 256, 0, 0, [mine])).toBeNull();
  });

  it("is kept within what the game could give, and eased toward a new measurement", () => {
    expect(clampLight({ r: 0, g: 3, b: 0.5 })).toEqual({ r: 0.2, g: 1.25, b: 0.5 });
    expect(easeLight({ r: 1, g: 1, b: 1 }, { r: 0.5, g: 0.5, b: 0.5 }, 0.5)).toEqual({ r: 0.75, g: 0.75, b: 0.75 });
  });

  it("is found when the picture is drawn larger on the screen (a room's camera), if told how much larger", () => {
    const scaled = new Uint8ClampedArray(256 * 192 * 4);
    for (let i = 0; i < scaled.length; i += 4) { scaled[i] = 90; scaled[i + 1] = 90; scaled[i + 2] = 100; scaled[i + 3] = 255; }
    // The character drawn at 1.25 times, every colour lit by (0.6, 0.7, 0.9).
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
      const from = (Math.min(31, Math.floor(y / 1.25)) * 32 + Math.min(31, Math.floor(x / 1.25))) * 4;
      if (mine.rgba[from + 3] < 128) continue;
      const at = ((50 + y) * 256 + 100 + x) * 4;
      scaled[at] = mine.rgba[from] * 0.6; scaled[at + 1] = mine.rgba[from + 1] * 0.7; scaled[at + 2] = mine.rgba[from + 2] * 0.9;
    }
    const found = measureLight(scaled, 256, 100, 50, [mine], 32, 1.25)!;
    expect(found.light.r).toBeCloseTo(0.6, 1);
    expect(found.light.b).toBeCloseTo(0.9, 1);
    // Without being told, it does not match well.
    expect(measureLight(scaled, 256, 100, 50, [mine])!.error).toBeGreaterThan(found.error);
  });

  it("is not a light where the screen is black (the edge of a room, a fade): nothing is not what lit the picture", () => {
    const black = new Uint8ClampedArray(256 * 192 * 4);
    for (let i = 3; i < black.length; i += 4) black[i] = 255;
    expect(measureLight(black, 256, 113, 69, [mine])).toBeNull();
    // Dark but real (a night): a third of the colours is a light.
    const dusk = screenWith(mine, 113, 69, [0.3, 0.3, 0.35]);
    expect(measureLight(dusk, 256, 113, 69, [mine])!.light.r).toBeCloseTo(0.3, 1);
  });
});
