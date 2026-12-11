import { describe, expect, it } from "vitest";
import { canMeet, figureBounds, hits, stepOf } from "./meet";

describe("who can be talked to", () => {
  const partner = { map: 3, x: 10, z: 10 };
  it("is the partner next to the player, in the way the player faces", () => {
    expect(canMeet({ map: 3, x: 10, z: 9, facing: 1 }, partner)).toBe(true); // above them, facing down
    expect(canMeet({ map: 3, x: 10, z: 11, facing: 0 }, partner)).toBe(true);
    expect(canMeet({ map: 3, x: 9, z: 10, facing: 3 }, partner)).toBe(true);
    expect(canMeet({ map: 3, x: 11, z: 10, facing: 2 }, partner)).toBe(true);
  });

  it("is not a partner the player is next to but facing away from, or further off, or on another map", () => {
    expect(canMeet({ map: 3, x: 10, z: 9, facing: 0 }, partner)).toBe(false);
    expect(canMeet({ map: 3, x: 10, z: 8, facing: 1 }, partner)).toBe(false);
    expect(canMeet({ map: 3, x: 9, z: 9, facing: 1 }, partner)).toBe(false); // diagonal
    expect(canMeet({ map: 4, x: 10, z: 9, facing: 1 }, partner)).toBe(false);
  });

  it("is the partner standing on the player's own tile (nothing is solid)", () => {
    expect(canMeet({ map: 3, x: 10, z: 10, facing: 2 }, partner)).toBe(true);
  });

  it("steps by the game's own directions, and nowhere for a direction it does not know", () => {
    expect([0, 1, 2, 3].map(stepOf)).toEqual([[0, -1], [0, 1], [-1, 0], [1, 0]]);
    expect(stepOf(9)).toEqual([0, 0]);
  });
});

describe("clicking the figure", () => {
  const box = figureBounds({ x: 100, y: 120, scale: 1 });
  it("hits the figure and a little round it, not the ground far off", () => {
    expect(hits(box, 100, 100)).toBe(true);
    expect(hits(box, 100, 90)).toBe(true); // the name over the head
    expect(hits(box, 94, 118)).toBe(true);
    expect(hits(box, 140, 120)).toBe(false);
    expect(hits(box, 100, 60)).toBe(false);
  });

  it("grows with the figure", () => {
    const near = figureBounds({ x: 100, y: 120, scale: 1 });
    const far = figureBounds({ x: 100, y: 120, scale: 0.5 });
    expect(far.right - far.left).toBeLessThan(near.right - near.left);
  });
});
