import { describe, expect, test } from "vitest";
import type { Pokemon } from "../types";
import { candidates, linkLabels, pairs, suggestions, unlinked } from "./links";

const mon = (key: string, extra: Partial<Pokemon> = {}) => ({
  key, nickname: key, species: key, met_location: "Route 201", egg_location: null,
  is_egg: false, location: "party", box: null, slot: 1, ...extra,
}) as Pokemon;

const keys = (found: ReturnType<typeof suggestions>) =>
  found.map((s) => `${s.mine.key}+${s.theirs.key}`);

describe("suggested links", () => {
  test("pairs one from each player met in the same area", () => {
    const mine = [mon("a"), mon("b", { met_location: "Route 202" })];
    const theirs = [mon("x", { met_location: "Route 202" }), mon("y")];
    expect(keys(suggestions([], mine, theirs))).toEqual(["a+y", "b+x"]);
  });

  test("does not guess when there is more than one choice", () => {
    expect(suggestions([], [mon("a"), mon("b")], [mon("x")])).toEqual([]);
    expect(suggestions([], [mon("a")], [mon("x"), mon("y")])).toEqual([]);
  });

  test("ignores Pokémon that are already linked", () => {
    const links = [{ id: "1", mine: "a", theirs: "x" }];
    // A second catch from the same area, such as a shiny, can still be offered.
    expect(keys(suggestions(links, [mon("a"), mon("b")], [mon("x"), mon("y")])))
      .toEqual(["b+y"]);
  });

  test("leaves out eggs, hatched eggs and missing Pokémon", () => {
    for (const extra of [{ is_egg: true }, { egg_location: "Day Care" },
      { location: "missing" as const }]) {
      expect(suggestions([], [mon("a", extra)], [mon("x")])).toEqual([]);
    }
  });
});

describe("links", () => {
  const links = [
    { id: "boxed", mine: "b", theirs: "y" },
    { id: "gone", mine: "not-in-save", theirs: "z" },
    { id: "lead", mine: "a", theirs: "x" },
  ];
  const mine = [mon("a"), mon("b", { location: "box", box: 2 })];
  const theirs = [mon("x", { location: "box", box: 3 }), mon("y"), mon("z")];

  test("show the party first and keep links to Pokémon not in the save", () => {
    const all = pairs(links, mine, theirs);
    expect(all.map((p) => p.id)).toEqual(["lead", "boxed", "gone"]);
    expect(all[2].mine).toBeUndefined();
  });

  test("label each card with where its partner is", () => {
    const all = pairs(links, mine, theirs);
    expect(linkLabels(all, "mine").get("a")).toBe("x · Box 3");
    expect(linkLabels(all, "theirs").get("x")).toBe("a · Party");
    expect(linkLabels(all, "theirs").get("z")).toMatch(/not in their current save/);
  });

  test("offer only unlinked Pokémon, same area first", () => {
    expect(unlinked(theirs, links, "theirs")).toEqual([]);
    const others = [mon("far", { met_location: "Route 209" }),
      mon("near-box", { location: "box", box: 1 }), mon("near")];
    expect(candidates(mon("a"), others).map((m) => m.key))
      .toEqual(["near", "near-box", "far"]);
  });
});
