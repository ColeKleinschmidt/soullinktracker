import { describe, expect, it } from "vitest";
import { DEFAULT_CONTROLS } from "./input";
import { readSettings } from "./settings";
import { NORMAL_STEP, SPEED_STEPS } from "./speed";

describe("saved player settings", () => {
  it("start at normal speed, a comfortable volume and DeSmuME's controls", () => {
    expect(readSettings(null)).toEqual({ volume: 0.8, muted: false, muteFast: false, step: NORMAL_STEP, controls: DEFAULT_CONTROLS });
    expect(readSettings("not json")).toEqual(readSettings(null));
  });
  it("keep what was saved, held to sensible limits", () => {
    const settings = readSettings(JSON.stringify({ volume: 7, muted: true, step: 99, controls: { deadzone: 0.3 } }));
    expect(settings).toMatchObject({ volume: 1, muted: true, step: SPEED_STEPS.length - 1 });
    expect(settings.controls.deadzone).toBe(0.3);
    expect(settings.controls.buttons.a).toEqual(DEFAULT_CONTROLS.buttons.a);
  });
});
