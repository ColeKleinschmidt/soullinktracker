import { describe, expect, it } from "vitest";
import { assign, assignKey, clearBinding } from "./ControlsDialog";
import { DEFAULT_CONTROLS } from "./input";

describe("changing a control", () => {
  it("gives a key to an action", () => {
    const next = assign(DEFAULT_CONTROLS, { kind: "buttons", id: "a" }, "keys", "KeyK");
    expect(next.buttons.a.keys).toEqual(["KeyK"]);
    expect(DEFAULT_CONTROLS.buttons.a.keys).toEqual(["KeyX"]);
  });

  it("swaps with whatever had the key, so one press never does two things and nothing is left empty by accident", () => {
    // B takes A's key X: A is given B's old key Z.
    const { controls, took } = assignKey(DEFAULT_CONTROLS, { kind: "buttons", id: "b" }, "keys", "KeyX");
    expect(controls.buttons.b.keys).toEqual(["KeyX"]);
    expect(controls.buttons.a.keys).toEqual(["KeyZ"]);
    expect(took).toEqual({ kind: "buttons", id: "a" });
    // A hotkey and a DS button too.
    const hotkey = assign(DEFAULT_CONTROLS, { kind: "hotkeys", id: "pause" }, "keys", "ArrowUp");
    expect(hotkey.buttons.up.keys).toEqual(["KeyP"]);
    expect(hotkey.hotkeys.pause.keys).toEqual(["ArrowUp"]);
  });

  it("leaves the other one empty when the target had nothing to give", () => {
    const empty = clearBinding(DEFAULT_CONTROLS, { kind: "buttons", id: "b" }, "keys");
    const next = assign(empty, { kind: "buttons", id: "b" }, "keys", "KeyX");
    expect(next.buttons.b.keys).toEqual(["KeyX"]);
    expect(next.buttons.a.keys).toEqual([]);
  });

  it("says nothing was taken from anyone when the key was free", () => {
    expect(assignKey(DEFAULT_CONTROLS, { kind: "buttons", id: "a" }, "keys", "KeyK").took).toBeNull();
  });

  it("does the same for gamepad buttons, apart from the keys", () => {
    const next = assign(DEFAULT_CONTROLS, { kind: "buttons", id: "a" }, "pad", 0);
    expect(next.buttons.a.pad).toEqual([0]);
    expect(next.buttons.b.pad).toEqual([1]); // swapped: A had 1, B had 0
    expect(next.buttons.a.keys).toEqual(["KeyX"]);
  });

  it("clears a key or a button without touching the other kind", () => {
    const next = clearBinding(DEFAULT_CONTROLS, { kind: "hotkeys", id: "fastForward" }, "keys");
    expect(next.hotkeys.fastForward.keys).toEqual([]);
    expect(next.hotkeys.fastForward.pad).toEqual([7]);
  });

  it("has a key for turning Fast Forward on and off as well as holding it", () => {
    expect(DEFAULT_CONTROLS.hotkeys.fastForward.keys).toEqual(["Tab"]);
    expect(DEFAULT_CONTROLS.hotkeys.fastForwardToggle.keys).toEqual(["Backquote"]);
  });
});
