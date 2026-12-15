import { describe, expect, it } from "vitest";
import { hopHeight } from "./emotes";

describe("the hop of a Pokémon that is talked to", () => {
  it("rises and comes down again in the first third of a second, and rests after", () => {
    expect(hopHeight(0, false)).toBe(0);
    expect(hopHeight(150, false)).toBe(5);
    expect(hopHeight(299, false)).toBe(0);
    expect(hopHeight(600, false)).toBe(0);
    expect(hopHeight(5000, true)).toBe(0);
  });

  it("hops a second, smaller time when it is happy", () => {
    expect(hopHeight(550, true)).toBe(3);
    expect(hopHeight(550, false)).toBe(0);
  });
});
