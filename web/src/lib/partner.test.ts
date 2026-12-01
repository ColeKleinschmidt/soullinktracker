import { describe, expect, test } from "vitest";
import { emptyText, partnerNotice } from "./partner";

describe("partner view wording", () => {
  test("says nothing while the partner is live", () => {
    expect(partnerNotice("ok", 3, "Misty")).toBeNull();
    expect(partnerNotice("ok", 0, "Misty")).toBeNull();
  });

  test("marks old Pokémon as the last ones read", () => {
    for (const status of ["stale", "waiting", "error"] as const) {
      expect(partnerNotice(status, 3, "Misty")).toMatch(/Misty's game isn't live.*last/);
    }
  });

  test("explains when there is nothing yet", () => {
    expect(partnerNotice("waiting", 0, "Misty")).toMatch(/Nothing from Misty's game yet/);
  });

  test("empty tabs name whose they are", () => {
    expect(emptyText("box", false)).toBe("Your PC is empty.");
    expect(emptyText("box", false, "Misty")).toBe("Misty's PC is empty.");
    expect(emptyText("party", false, "Misty")).not.toMatch(/Connect your game/);
    expect(emptyText("party", true, "Misty")).toBe("No matches.");
  });
});
