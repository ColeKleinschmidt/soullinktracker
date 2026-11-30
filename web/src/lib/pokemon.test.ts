import { describe, expect, test } from "vitest";
import type { Pokemon } from "../types";
import { matches, natureText } from "./pokemon";

const mon = {
  nickname: "Sprout", species: "Turtwig", met_location: "Route 201", types: ["Grass"],
  is_egg: false, nature: "Adamant", nature_raises: "attack", nature_lowers: "sp_attack",
} as Pokemon;

describe("pokemon helpers", () => {
  test("searches name, species and area", () => {
    for (const query of ["spro", "TURT", " route 201 ", ""]) {
      expect(matches(mon, query, "")).toBe(true);
    }
    expect(matches(mon, "pikachu", "")).toBe(false);
  });

  test("filters by type", () => {
    expect(matches(mon, "", "Grass")).toBe(true);
    expect(matches(mon, "", "Fire")).toBe(false);
  });

  test("never reveals what is in an egg", () => {
    const egg = { ...mon, is_egg: true, nickname: "Egg" };
    expect(matches(egg, "turtwig", "")).toBe(false);
    expect(matches(egg, "", "Grass")).toBe(false);
    expect(matches(egg, "egg", "")).toBe(true);
  });

  test("describes natures", () => {
    expect(natureText(mon)).toBe("Adamant (+Attack, −Sp. Atk)");
    expect(natureText({ ...mon, nature: "Hardy", nature_raises: null })).toBe("Hardy (neutral)");
  });
});
