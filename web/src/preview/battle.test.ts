import { describe, expect, it } from "vitest";
import {
  GEN4_CHART, TYPES, balance, chartFromDex, damageTaken, defence, offence, threats, typeEffect,
} from "./battle";
import { testMon, testMoves } from "./testFixtures";

const mon = (types: string[], ability = "—", moves: string[] = [], key = types.join("-")) =>
  testMon({ key, types, ability, moves, move_details: moves.map((name) => testMoves[name]) });

describe("a game's own type table", () => {
  // What tools/build_dex.py reads from the game: every matchup that is not 1. For Platinum it is the chart above (compared with the ROM's table row by row).
  const effects = TYPES.flatMap((a) => TYPES.flatMap((d): [string, string, number][] => (typeEffect(a, d) === 1 ? [] : [[a, d, typeEffect(a, d)]])));

  it("gives the same answers as the built-in chart when it holds the same rows", () => {
    const chart = chartFromDex({ types: TYPES, effects });
    expect(effects).toHaveLength(110);
    expect(chart.types).toEqual(GEN4_CHART.types);
    for (const a of TYPES) for (const d of TYPES) expect(chart.effect(a, d)).toBe(typeEffect(a, d));
  });

  it("follows a hack's changes, and keeps the usual order for the types", () => {
    const changed = effects.filter(([a, d]) => !(a === "Dark" && d === "Steel")).concat([["Electric", "Dark", 2]]);
    const chart = chartFromDex({ types: [...TYPES].reverse().concat("Fairy"), effects: changed });
    expect(chart.effect("Dark", "Steel")).toBe(1);
    expect(chart.effect("Electric", "Dark")).toBe(2);
    expect(chart.types.slice(0, 3)).toEqual(["Normal", "Fire", "Water"]);
    expect(chart.types.at(-1)).toBe("Fairy");
    // Weakness checks follow the table given.
    expect(damageTaken("Electric", mon(["Dark"]), chart)).toBe(2);
    expect(damageTaken("Electric", mon(["Dark"]))).toBe(1);
  });
});

describe("Platinum type rules", () => {
  it("has the matchups people rely on", () => {
    expect(typeEffect("Water", "Fire")).toBe(2);
    expect(typeEffect("Fire", "Water")).toBe(0.5);
    expect(typeEffect("Normal", "Ghost")).toBe(0);
    expect(typeEffect("Electric", "Ground")).toBe(0);
    expect(TYPES).toHaveLength(17);
  });

  it("keeps the older Steel resistances and has no Fairy", () => {
    expect(typeEffect("Ghost", "Steel")).toBe(0.5);
    expect(typeEffect("Dark", "Steel")).toBe(0.5);
    expect(TYPES).not.toContain("Fairy");
  });

  it("does not fail on a hack's Fairy moves when the game has no table of its own", () => {
    // Renegade Platinum has Fairy moves and Fairy Pokémon, but its type table has no Fairy rows.
    expect(typeEffect("Fairy", "Dragon")).toBe(1);
    expect(typeEffect("Water", "Fairy")).toBe(1);
    expect(() => offence([mon(["Fairy"], "—", ["Tackle"])])).not.toThrow();
  });

  it("matches the totals of the Generation 2 to 5 chart", () => {
    const counts = { 0: 0, 0.5: 0, 2: 0 };
    for (const a of TYPES) {
      for (const d of TYPES) {
        const effect = typeEffect(a, d);
        if (effect !== 1) counts[effect as keyof typeof counts]++;
      }
    }
    expect(counts).toEqual({ 0: 7, 0.5: 57, 2: 46 });
  });

  it("combines two types and abilities", () => {
    expect(damageTaken("Water", mon(["Rock", "Ground"]))).toBe(4);
    expect(damageTaken("Ground", mon(["Ghost", "Poison"]))).toBe(2);
    expect(damageTaken("Ground", mon(["Ghost", "Poison"], "Levitate"))).toBe(0);
    expect(damageTaken("Fire", mon(["Normal"], "Thick Fat"))).toBe(0.5);
  });
});

describe("team analysis", () => {
  it("calls a shared weakness with no cover dangerous", () => {
    const rows = defence([mon(["Normal"], "—", [], "a"), mon(["Normal"], "—", [], "b")]);
    expect(rows.find((r) => r.type === "Fighting")!.level).toBe("danger");
    expect(rows.find((r) => r.type === "Ghost")!.level).toBe("ok");
  });

  it("lets resistances offset weaknesses", () => {
    const team = [mon(["Normal"]), mon(["Flying"])];
    expect(threats(team).map((r) => r.type)).not.toContain("Fighting");
  });

  it("counts only damaging moves whose type helps", () => {
    const coverage = offence([mon(["Water"], "—", ["Water Gun", "Sandstorm", "Dragon Rage"])]);
    const hit = coverage.filter((c) => c.hitters.length).map((c) => c.type);
    expect(hit).toEqual(["Fire", "Ground", "Rock"]);
  });

  it("counts physical and special attacks", () => {
    expect(balance([mon(["Water"], "—", ["Water Gun", "Tackle", "Growl"])]))
      .toEqual({ physical: 1, special: 1 });
  });
});
