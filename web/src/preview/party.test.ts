import { describe, expect, it } from "vitest";
import type { Bond } from "./data";
import { partyRows } from "./party";
import { testMon } from "./testFixtures";

const mon = (key: string, slot: number | null) => testMon(
  { key, nickname: key, slot, ...(slot === null ? { location: "box" as const, box: 1 } : {}) });
const mons = Object.fromEntries(
  [mon("mine:a", 1), mon("mine:b", 2), mon("mine:c", 3), mon("theirs:x", 2), mon("theirs:y", 1), mon("theirs:z", null)]
    .map((one) => [one.key, one]));
const bond = (id: string, mine: string, theirs: string): Bond =>
  ({ id, mine, theirs, place: "Route 201", linkedAt: "2026-12-01" });
const bonds = [bond("1", "mine:a", "theirs:x"), bond("2", "mine:b", "theirs:y"), bond("3", "mine:c", "theirs:z")];

describe("party rows", () => {
  it("keeps the order of each game, so lines may cross", () => {
    const { lines } = partyRows(mons, bonds, "game");
    expect(lines).toContainEqual({ bondId: "1", mine: 0, theirs: 1 });
  });

  it("draws no line when a partner is in the PC", () => {
    const { lines } = partyRows(mons, bonds, "game");
    expect(lines.map((line) => line.bondId).sort()).toEqual(["1", "2"]);
  });
});
