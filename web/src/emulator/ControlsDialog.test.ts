import { describe, expect, it } from "vitest";
import { assign } from "./ControlsDialog";
import { DEFAULT_CONTROLS } from "./input";

describe("changing a control", () => {
  it("gives a key to an action", () => {
    const next = assign(DEFAULT_CONTROLS, { kind: "buttons", id: "a" }, "keys", "KeyK");
    expect(next.buttons.a.keys).toEqual(["KeyK"]);
    expect(DEFAULT_CONTROLS.buttons.a.keys).toEqual(["KeyX"]);
  });
  it("takes the key from whatever had it, so one press never does two things", () => {
    const next = assign(DEFAULT_CONTROLS, { kind: "buttons", id: "b" }, "keys", "KeyX");
    expect(next.buttons.b.keys).toEqual(["KeyX"]);
    expect(next.buttons.a.keys).toEqual([]);
    const hotkey = assign(DEFAULT_CONTROLS, { kind: "hotkeys", id: "pause" }, "keys", "ArrowUp");
    expect(hotkey.buttons.up.keys).toEqual([]);
    expect(hotkey.hotkeys.pause.keys).toEqual(["ArrowUp"]);
  });
  it("does the same for gamepad buttons, apart from the keys", () => {
    const next = assign(DEFAULT_CONTROLS, { kind: "buttons", id: "a" }, "pad", 0);
    expect(next.buttons.a.pad).toEqual([0]);
    expect(next.buttons.b.pad).toEqual([]);
    expect(next.buttons.a.keys).toEqual(["KeyX"]);
  });
});
