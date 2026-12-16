// The depth the core keeps, against the camera, on the real game. Skipped unless SOULLINK_CORE (the core built with the depth patch), SOULLINK_ROM and SOULLINK_STATE are set.
import { describe, expect, it } from "vitest";
import { READER_GAMES } from "./games";
import { distanceOf, fitDepth, groundSamples, heroProfile, isHeroPixel } from "./occlusion";
import { partnerOnScreen, project, readView, tileCentre } from "./partner";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE && !!env.SOULLINK_CORE;

interface Lab {
  frames(count: number, keys?: number, draw?: number): void;
  peek(address: number, length: number): Uint8Array;
  core: { HEAPU32: Uint32Array; _getSymbol(id: number): number };
}

describe.skipIf(!ready)("depth against the camera", () => {
  it("is a z-buffer that the ground follows, and a sprite's own distance can be told from it", { timeout: 120_000 }, async () => {
    const game = READER_GAMES.find((one) => one.code === "CPUE")!;
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab> };
    const g = await lab.boot();
    g.frames(90, 0, 1);
    const view = readView((address, length) => g.peek(address, length), game)!;
    const base = g.core._getSymbol(10) >> 2;
    const depthAt = (x: number, y: number) => g.core.HEAPU32[base + y * 256 + x];
    const samples = groundSamples(view, depthAt);
    const model = fitDepth(samples)!;
    expect(model).not.toBeNull();
    const residuals = samples.map((sample) => Math.abs(model.a + model.b / sample.w - sample.d));
    residuals.sort((a, b) => a - b);
    const median = residuals[Math.floor(residuals.length / 2)];
    console.log(`samples ${samples.length}, model a=${model.a.toFixed(0)} b=${model.b.toFixed(0)}, median residual ${median.toFixed(0)} depth units, 80th ${residuals[Math.floor(residuals.length * 0.8)].toFixed(0)}`);
    // The player's own picture: its pixels' distance against the distance of its feet.
    const feet = project(view.camera, [tileCentre(view.at.x), view.height, tileCentre(view.at.z)])!;
    const spot = partnerOnScreen(view, { map: view.map }, view.at)!;
    const rows = [-24, -18, -12, -6, -2].map((up) => {
      const w = distanceOf(model, depthAt(Math.round(spot.x), Math.round(spot.y) + up));
      return `${up}: ${w.toFixed(1)}`;
    });
    console.log(`feet distance ${feet.depth.toFixed(1)}; the player's own picture, pixels above the feet: ${rows.join("  ")}`);
    expect(median).toBeLessThan(2500);
    // The player's own picture as a line in the depth (upright, so by the row): the pixels on it inside the picture's square are the player's, about a person's shape and no more.
    const line = heroProfile(depthAt, spot)!;
    expect(line).not.toBeNull();
    let on = 0;
    let total = 0;
    for (let y = Math.round(spot.y) - 29; y <= Math.round(spot.y) + 3; y++) {
      for (let x = Math.round(spot.x) - 17; x <= Math.round(spot.x) + 17; x++) {
        total += 1;
        if (isHeroPixel(line, y, depthAt(x, y))) on += 1;
      }
    }
    console.log(`the player's picture in the depth: slope ${line.slope.toFixed(0)} a row; ${on} of ${total} pixels of its square are on the line`);
    expect(on).toBeGreaterThan(total * 0.15);
    expect(on).toBeLessThan(total * 0.6);
  });
});
