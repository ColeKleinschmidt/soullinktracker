import { describe, expect, it } from "vitest";
import { connectionLine, helperSteps, spacedCode, timeLeft } from "./helperSetup";

const online = { available: true };
const device = { id: "a", name: "My PC" };

const states = (input: Parameters<typeof helperSteps>[0]) => helperSteps(input).map((step) => step.state);

describe("helperSteps", () => {
  it("starts with the download", () => {
    expect(states({ download: online, devices: [], haveIt: false, game: null })).toEqual(["current", "upcoming", "upcoming"]);
  });
  it("waits for the lists before saying anything is wrong", () => {
    expect(states({ download: null, devices: null, haveIt: false, game: null })).toEqual(["current", "upcoming", "upcoming"]);
  });
  it("says so when the helper is not published, and points to the script", () => {
    const [download] = helperSteps({ download: { available: false }, devices: [], haveIt: false, game: null });
    expect(download.state).toBe("problem");
    expect(download.detail).toMatch(/script/);
  });
  it("moves to the code once the player has the helper", () => {
    expect(states({ download: online, devices: [], haveIt: true, game: null })).toEqual(["done", "current", "upcoming"]);
  });
  it("counts a paired helper as downloaded and paired, then waits for the game", () => {
    const steps = helperSteps({ download: online, devices: [device], haveIt: false, game: { status: "waiting", message: "", via: null } });
    expect(steps.map((step) => step.state)).toEqual(["done", "done", "current"]);
    expect(steps[2].detail).toBe("Waiting for the helper…");
  });
  it("passes on the site's words when the helper cannot read the game", () => {
    const steps = helperSteps({ download: online, devices: [device], haveIt: true, game: { status: "stale", message: "The helper can't read your game. Is DeSmuME open with your game loaded?", via: "helper" } });
    expect(steps[2].state).toBe("problem");
    expect(steps[2].detail).toMatch(/DeSmuME open/);
  });
  it("is done when the helper is reading a game", () => {
    expect(states({ download: online, devices: [device], haveIt: true, game: { status: "ok", message: "", via: "helper" } })).toEqual(["done", "done", "done"]);
  });
  it("does not call the game connected when the script is the one reading it", () => {
    const steps = helperSteps({ download: online, devices: [device], haveIt: true, game: { status: "ok", message: "", via: "page" } });
    expect(steps[2].state).toBe("current");
    expect(steps[2].detail).toMatch(/script/);
  });
});

describe("connectionLine", () => {
  it("names how a connected game is read", () => {
    expect(connectionLine({ status: "ok", via: "helper" })).toEqual({ text: "Connected through the helper", tone: "good" });
    expect(connectionLine({ status: "ok", via: "page" })).toEqual({ text: "Connected through the script", tone: "good" });
    expect(connectionLine({ status: "ok" })).toEqual({ text: "Connected", tone: "good" });
    expect(connectionLine({ status: "ok", via: "emulator" })).toEqual({ text: "Connected through your browser", tone: "good" });
    expect(connectionLine({ status: "stale", via: "emulator" }).text).toBe("Lost contact with your browser");
  });
  it("says when contact is lost and when nothing has connected", () => {
    expect(connectionLine({ status: "stale", via: "helper" }).tone).toBe("warn");
    expect(connectionLine({ status: "waiting" })).toEqual({ text: "Not connected yet", tone: "muted" });
  });
});

describe("pairing code display", () => {
  it("counts down in minutes and seconds and stops at zero", () => {
    expect(timeLeft(10 * 60 * 1000, 0)).toBe("10:00");
    expect(timeLeft(61_500, 1000)).toBe("1:01");
    expect(timeLeft(1000, 5000)).toBe("0:00");
  });
  it("splits a six-letter code in two", () => {
    expect(spacedCode("ABC234")).toBe("ABC-234");
    expect(spacedCode("AB")).toBe("AB");
  });
});
