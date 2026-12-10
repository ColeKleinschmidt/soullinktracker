import { describe, expect, it } from "vitest";
import { soleSources } from "./bagItems";
import type { MapPack } from "./mapPack";

// Item numbers: 428 a key item given once, 17 a Potion given in two places, 328 a TM given once but also sold, 437 an item given once that a wild Pokémon holds,
// 200 given once but found by Pickup, 300 given once with another way written down, 450 given once and nothing else.
function pack(extra: Partial<MapPack> = {}): MapPack {
  return {
    items: [
      [1, 1, 1, 428, 1, 2], [1, 2, 2, 17, 1, 2], [2, 3, 3, 17, 1, 2], [1, 4, 4, 328, 1, 2], [1, 5, 5, 437, 1, 2],
      [1, 6, 6, 200, 1, 2], [1, 7, 7, 300, 1, 2], [1, 8, 8, 450, 1, 2], [1, 9, 9, 0, 1, 1],
    ],
    itemNames: { 428: "Town Map", 17: "Potion", 328: "TM01", 437: "Quick Claw", 200: "Honey", 300: "Fossil", 450: "Coupon 1" },
    itemWays: { 300: "From the Underground" },
    held: { 19: [["QuickClaw", 5]] },
    dex: { shops: { common: [], commonPlaces: [], stepBadges: [], special: [{ place: "Game Corner", label: "Prizes", items: [328] }] }, pickup: { common: [200], rare: [], chances: [], honey: [] } },
    ...extra,
  } as unknown as MapPack;
}

describe("soleSources", () => {
  it("names the items that only one place gives out", () => {
    expect([...soleSources(pack())].sort()).toEqual([428, 450]);
  });
  it("leaves out an item given in two places, sold, held by a wild Pokémon, found by Pickup or with another way", () => {
    const sole = soleSources(pack());
    for (const id of [17, 328, 437, 200, 300]) expect(sole.has(id)).toBe(false);
  });
  it("does not count a hidden item whose number an older pack left out", () => {
    expect(soleSources(pack()).has(0)).toBe(false);
  });
  it("copes with a pack that has none of the extras", () => {
    expect([...soleSources({ items: [[1, 1, 1, 428, 1, 2]] } as unknown as MapPack)]).toEqual([428]);
    expect(soleSources({} as unknown as MapPack).size).toBe(0);
  });
});
