import { describe, expect, it } from "vitest";
import { Curtain, type CurtainStep } from "./curtain";
import { LOOK } from "./testGame";

const FADE_MS = LOOK.fade.ms;

/** Frames 16 ms apart; `of(i)` says whether frame i is hidden and how bright the game's picture is. */
function play(of: (i: number) => { hidden: boolean; bright: number; hold?: boolean }, frames: number) {
  const curtain = new Curtain(LOOK.fade);
  const out: (CurtainStep & { hidden: boolean })[] = [];
  for (let i = 0; i < frames; i++) {
    const { hidden, bright, hold } = of(i);
    out.push({ ...curtain.step(hidden, !!hold, 1000 + i * 16, () => bright), hidden });
  }
  return { out, curtain };
}

describe("the fade over the menus driven unseen", () => {
  it("goes all the way to black in the game's six steps before anything new is shown, even when what is behind is ready at once", () => {
    // Hidden for two frames only.
    const { out } = play((i) => ({ hidden: i >= 10 && i < 12, bright: 120 }), 80);
    const black = out.findIndex((step) => step.black === 1);
    expect(black).toBeGreaterThan(10);
    // Nothing of the new picture until then.
    expect(out.slice(10, black + 1).every((step) => step.show === "held")).toBe(true);
    const falling = out.slice(10, black + 1).map((step) => step.black);
    expect(falling).toEqual([...falling].sort((a, b) => a - b));
    expect(new Set(falling).size).toBe(7 - (falling.includes(0) ? 0 : 1));
    expect((black - 10) * 16).toBeGreaterThanOrEqual(FADE_MS - 32);
    // Then in again, step by step, to nothing.
    const after = out.slice(black);
    const opening = after.findIndex((step) => step.show === "frame");
    expect(after[opening].black).toBeGreaterThan(0.6);
    expect(after[after.length - 1]).toMatchObject({ show: "frame", black: 0 });
    for (let i = 1; i < after.length; i++) expect(after[i].black).toBeLessThanOrEqual(after[i - 1].black);
  });

  it("keeps a copy of the picture only as a fade begins", () => {
    const { out } = play((i) => ({ hidden: i >= 5 && i < 30, bright: 100 }), 60);
    expect(out.filter((step) => step.keep)).toHaveLength(1);
    expect(out[5].keep).toBe(true);
  });

  it("holds black while the screen behind is still fading in, and opens on the steady picture", () => {
    // Ready at frame 30, but the game fades its own screen in until frame 60.
    const bright = (i: number) => (i < 30 ? 0 : i < 60 ? Math.floor((i - 30) / 2) * 6 : 90);
    const { out } = play((i) => ({ hidden: i >= 5 && i < 30, bright: bright(i) }), 100);
    const first = out.findIndex((step, i) => i > 5 && step.show === "frame");
    expect(first).toBeGreaterThanOrEqual(60);
    expect(first).toBeLessThan(70);
  });

  it("does not stay black for ever when the picture never settles", () => {
    const { out } = play((i) => ({ hidden: i >= 2 && i < 4, bright: i % 2 ? 40 : 200 }), 200);
    expect(out.some((step, i) => i > 20 && step.show === "frame")).toBe(true);
  });

  it("goes back down from where it was if frames are hidden again while it opens", () => {
    const { out, curtain } = play((i) => ({ hidden: (i >= 2 && i < 4) || (i >= 24 && i < 40), bright: 100 }), 100);
    expect(out[out.length - 1].black).toBe(0);
    expect(curtain.state).toBe("open");
    expect(out.slice(24, 40).every((step) => step.show !== "frame")).toBe(true);
  });

  it("only holds the picture for saving, with no fade", () => {
    const { out } = play((i) => ({ hidden: i >= 3 && i < 20, bright: 100, hold: true }), 40);
    expect(out.slice(3, 20).every((step) => step.show === "nothing" && step.black === 0)).toBe(true);
    expect(out[20]).toMatchObject({ show: "frame", black: 0 });
  });
});
