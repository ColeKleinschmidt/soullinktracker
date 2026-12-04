import { describe, expect, test } from "vitest";
import { setupSteps } from "./setup";

const fresh = { hasFile: true, fileAgeSeconds: 2, pending: false, problem: null };
const ok = { status: "ok" as const, message: "Reading your game." };
const states = (input: Parameters<typeof setupSteps>[0]) =>
  setupSteps(input).map((step) => step.state);

describe("setup checklist", () => {
  test("starts at the folder", () => {
    expect(states({ folder: "none", sync: null, game: null }))
      .toEqual(["current", "upcoming", "upcoming"]);
  });

  test("flags a folder that needs permission", () => {
    expect(states({ folder: "needs-permission", sync: null, game: null })[0]).toBe("problem");
  });

  test("then waits for the script", () => {
    const sync = { ...fresh, hasFile: false, fileAgeSeconds: null };
    const steps = setupSteps({ folder: "connected", sync, game: null });
    expect(steps[1]).toMatchObject({ state: "current" });
    expect(steps[1].detail).toMatch(/run soullink_reader/);
  });

  test("an old file means the script is not running, whatever the server says", () => {
    const sync = { ...fresh, fileAgeSeconds: 60 };
    expect(states({ folder: "connected", sync, game: ok }))
      .toEqual(["done", "current", "upcoming"]);
  });

  test("waits for the save to load", () => {
    const game = { status: "waiting" as const, message: "Waiting for you to load your save." };
    const steps = setupSteps({ folder: "connected", sync: fresh, game });
    expect(steps[2]).toMatchObject({ state: "current", detail: game.message });
  });

  test("shows why a game cannot be read", () => {
    const game = { status: "error" as const, message: "Unsupported game." };
    expect(setupSteps({ folder: "connected", sync: fresh, game })[2])
      .toMatchObject({ state: "problem", detail: "Unsupported game." });
  });

  test("shows a refused upload", () => {
    const sync = { ...fresh, problem: "Your account or run changed." };
    const game = { status: "waiting" as const, message: "Connect your game folder." };
    expect(setupSteps({ folder: "connected", sync, game })[2].detail)
      .toBe("Your account or run changed.");
  });

  test("is complete when the game is being read", () => {
    expect(states({ folder: "connected", sync: fresh, game: ok }))
      .toEqual(["done", "done", "done"]);
  });
});
