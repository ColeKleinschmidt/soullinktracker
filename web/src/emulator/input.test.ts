import { describe, expect, it } from "vitest";
import { BIT, DEFAULT_CONTROLS, hotkeyForKey, hotkeyHeld, keyMask, keyName, padMask, readControls, touchPoint } from "./input";

const bits = (...names: (keyof typeof BIT)[]) => names.reduce((mask, name) => mask | (1 << BIT[name]), 0);

describe("keyboard", () => {
  it("is DeSmuME's: X is A, Z is B, S is X, A is Y, Enter is Start", () => {
    expect(keyMask(new Set(["KeyX"]))).toBe(bits("a"));
    expect(keyMask(new Set(["KeyZ", "ArrowLeft", "Enter"]))).toBe(bits("b", "left", "start"));
    expect(keyMask(new Set(["KeyS", "KeyA", "KeyQ", "KeyW", "ShiftRight"]))).toBe(bits("x", "y", "l", "r", "select"));
  });
  it("ignores keys that are not bound", () => {
    expect(keyMask(new Set(["KeyK", "F5"]))).toBe(0);
  });
  it("uses the DS's own bit order, which the emulator expects", () => {
    expect(BIT).toEqual({ right: 0, left: 1, down: 2, up: 3, start: 4, select: 5, b: 6, a: 7, y: 8, x: 9, l: 10, r: 11 });
  });
  it("names keys as a player reads them", () => {
    expect([keyName("KeyX"), keyName("Digit0"), keyName("ArrowUp"), keyName("ShiftRight"), keyName("Numpad0"), keyName("Equal")]).toEqual(["X", "0", "Arrow Up", "Shift Right", "Num 0", "="]);
  });
});

describe("gamepad", () => {
  const pad = (pressed: number[], axes: number[] = [0, 0]) => ({ buttons: Array.from({ length: 17 }, (_, i) => pressed.includes(i)), axes });
  it("lays the face buttons out as the DS is: bottom B, right A, left Y, top X", () => {
    expect(padMask(pad([0]))).toBe(bits("b"));
    expect(padMask(pad([1]))).toBe(bits("a"));
    expect(padMask(pad([2]))).toBe(bits("y"));
    expect(padMask(pad([3]))).toBe(bits("x"));
    expect(padMask(pad([4, 5, 8, 9]))).toBe(bits("l", "r", "select", "start"));
  });
  it("reads the D-pad and the left stick as directions, past the dead zone only", () => {
    expect(padMask(pad([12, 15]))).toBe(bits("up", "right"));
    expect(padMask(pad([], [-0.9, 0.2]))).toBe(bits("left"));
    expect(padMask(pad([], [0.3, -0.6]))).toBe(bits("up"));
    expect(padMask(pad([], [0.49, 0.49]))).toBe(0);
  });
});

describe("hotkeys", () => {
  it("holds fast forward on Tab or the right trigger", () => {
    const pads = [{ buttons: Array.from({ length: 17 }, (_, i) => i === 7), axes: [] }];
    expect(hotkeyHeld("fastForward", new Set(["Tab"]), [])).toBe(true);
    expect(hotkeyHeld("fastForward", new Set(), pads)).toBe(true);
    expect(hotkeyHeld("fastForward", new Set(["KeyX"]), [])).toBe(false);
  });
  it("finds the hotkey a key press triggers", () => {
    expect(hotkeyForKey("Equal")).toBe("faster");
    expect(hotkeyForKey("Minus")).toBe("slower");
    expect(hotkeyForKey("KeyP")).toBe("pause");
    expect(hotkeyForKey("KeyX")).toBeNull();
  });
});

describe("touch screen", () => {
  it("maps a point on the lower half of the two-screen canvas to the DS's 256 by 192", () => {
    expect(touchPoint(0, 192, 256, 384)).toEqual({ x: 0, y: 0 });
    expect(touchPoint(128, 288, 256, 384)).toEqual({ x: 128, y: 96 });
    expect(touchPoint(255.9, 383.9, 256, 384)).toEqual({ x: 255, y: 191 });
    expect(touchPoint(512, 768, 512, 768)).toEqual({ x: 255, y: 191 });
  });
  it("ignores the top screen, and a canvas with no size", () => {
    expect(touchPoint(100, 100, 256, 384)).toBeNull();
    expect(touchPoint(1, 1, 0, 0)).toBeNull();
  });
});

describe("saved controls", () => {
  it("starts from the defaults with nothing saved or a damaged copy", () => {
    expect(readControls(null)).toEqual(DEFAULT_CONTROLS);
    expect(readControls("{not json")).toEqual(DEFAULT_CONTROLS);
  });
  it("keeps what was changed and fills in what a copy from an older version lacks", () => {
    const saved = readControls(JSON.stringify({ buttons: { a: { keys: ["KeyK"], pad: [0] } }, deadzone: 0.3 }));
    expect(saved.buttons.a).toEqual({ keys: ["KeyK"], pad: [0] });
    expect(saved.buttons.b).toEqual(DEFAULT_CONTROLS.buttons.b);
    expect(saved.hotkeys.pause).toEqual(DEFAULT_CONTROLS.hotkeys.pause);
    expect(saved.deadzone).toBe(0.3);
  });
  it("throws away values that make no sense", () => {
    const saved = readControls(JSON.stringify({ buttons: { a: { keys: [7], pad: ["x"] } }, deadzone: 5 }));
    expect(saved.buttons.a).toEqual(DEFAULT_CONTROLS.buttons.a);
    expect(saved.deadzone).toBe(DEFAULT_CONTROLS.deadzone);
  });
});
