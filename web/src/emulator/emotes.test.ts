import { describe, expect, it } from "vitest";
import { hopHeight, hopsFor } from "./emotes";

describe("the hop of a Pokémon that is talked to", () => {
  it("rises and comes down again in the first third of a second, and rests after", () => {
    expect(hopHeight(0, 1)).toBe(0);
    expect(hopHeight(150, 1)).toBe(5);
    expect(hopHeight(299, 1)).toBe(0);
    expect(hopHeight(600, 1)).toBe(0);
    expect(hopHeight(5000, 2)).toBe(0);
  });

  it("hops a second, smaller time when it is happy", () => {
    expect(hopHeight(550, 2)).toBe(3);
    expect(hopHeight(550, 1)).toBe(0);
  });

  it("does not hop at all for a sleepy, worried or quiet Pokémon, and only sometimes for a cheerful one", () => {
    for (const emote of ["sleep", "sweat", "dots", undefined] as const) expect(hopsFor(emote, 0)).toBe(0);
    expect(hopsFor("heart", 0.9)).toBe(2);
    expect(hopsFor("sparkle", 0.9)).toBe(1);
    expect(hopsFor("bang", 0.9)).toBe(1);
    expect(hopsFor("note", 0.2)).toBe(1);
    expect(hopsFor("note", 0.7)).toBe(0);
    expect(hopHeight(150, 0)).toBe(0);
  });
});
