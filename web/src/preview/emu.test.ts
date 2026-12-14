import { describe, expect, it } from "vitest";
import { DOCK_EXTRA_PX, DOCK_FRACTIONAL, DOCK_MIN_PIXELS, dockMaxPixels, dockPixels, dockWidth } from "./emu";

const room = (width: number, height: number, header = 107) => ({ width, height, header });

// The sizes the owner's windows come to (the dock is as big as the height allows while the tabs keep 1200 px).
describe.skipIf(!DOCK_FRACTIONAL)("the docked game's size", () => {
  it("fills the height of a tall window, with the tabs keeping their room", () => {
    // 970 less the bar and its gap (123), the column's bar and strip (116) and what is left under it (8), a screen being two thirds as wide as it is tall.
    expect(dockPixels(room(1830, 970), null)).toBe(482);
    expect(dockWidth(room(1830, 970), null)).toBe(482 + DOCK_EXTRA_PX);
    expect(dockPixels(room(1920, 950), null)).toBe(469);
    expect(dockPixels(room(2560, 1300), null)).toBe(702);
  });

  it("gives the tabs their 1200 px first on a narrower window", () => {
    expect(dockPixels(room(1536, 730), null)).toBe(1536 - 1200 - DOCK_EXTRA_PX);
  });

  it("is not smaller than one screen where the window is tall enough for that, however narrow", () => {
    expect(dockPixels(room(1280, 720), null)).toBe(256);
    expect(dockPixels(room(1100, 800), null)).toBe(256);
  });

  it("is never more than three screens wide", () => {
    expect(dockPixels(room(3840, 2000), null)).toBe(768);
  });

  it("follows what the player dragged it to, within what the window allows", () => {
    expect(dockPixels(room(1830, 970), 400)).toBe(400);
    // Wider than the height allows: as wide as that. Narrower than the smallest: the smallest.
    expect(dockPixels(room(1830, 970), 900)).toBe(482);
    expect(dockPixels(room(1830, 970), 50)).toBe(DOCK_MIN_PIXELS);
    // The player may take more of the window than the tabs like, but not all of it.
    expect(dockMaxPixels(room(1100, 2000))).toBe(1100 - 760 - DOCK_EXTRA_PX);
  });

  it("starts under the bar, which is taller when it is two rows", () => {
    // The same window with the bar on two rows (215 px, not 107) leaves the column 108 px less: 410 against 482.
    expect(dockPixels(room(1830, 970, 215), null)).toBe(410);
  });
});
