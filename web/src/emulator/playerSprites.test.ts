import { describe, expect, it } from "vitest";
import { spriteFrame } from "./playerSprites";
import { FIGURE } from "./testGame";
import { PartnerMotion } from "./partner";

describe("spriteFrame", () => {
  it("stands on the third picture of the way it faces, and steps on the second or the fourth, one foot after the other", () => {
    // 0 up, 1 down, 2 left, 3 right: pictures 1 to 4 up, 5 to 8 down, 9 to 12 left, 13 to 16 right (counting from 1), then the same for running at 17 to 32.
    expect([0, 1, 2, 3].map((facing) => spriteFrame(FIGURE, facing, false, false, false, false))).toEqual([2, 6, 10, 14]);
    expect(spriteFrame(FIGURE, 3, true, false, false, false)).toBe(14); // the first half of a tile stands
    expect(spriteFrame(FIGURE, 3, true, true, false, false)).toBe(13);
    expect(spriteFrame(FIGURE, 3, true, true, true, false)).toBe(15);
    expect(spriteFrame(FIGURE, 2, true, true, false, true)).toBe(16 + 8 + 1);
    expect(spriteFrame(FIGURE, 9, false, false, false, false)).toBe(6); // a facing it does not know is taken as down
  });
});

describe("PartnerMotion.stride", () => {
  it("alternates the foot with each step, and calls a quick pace running", () => {
    const motion = new PartnerMotion();
    motion.push({ map: 3, x: 10, z: 10, facing: 3 }, 0);
    motion.push({ map: 3, x: 11, z: 10, facing: 3 }, 1000);
    const first = motion.stride(1100);
    expect(first).toMatchObject({ moving: true, secondHalf: false, running: false });
    expect(motion.stride(1300).secondHalf).toBe(true);
    motion.push({ map: 3, x: 12, z: 10, facing: 3 }, 1300);
    expect(motion.stride(1500).odd).toBe(!first.odd);
    // Steps arriving about 130 ms apart are a run, shown (at the pace of a run) when the step before has ended.
    motion.push({ map: 3, x: 13, z: 10, facing: 3 }, 1430);
    expect(motion.stride(1440).running).toBe(false);
    expect(motion.stride(1650).running).toBe(true);
  });
});
