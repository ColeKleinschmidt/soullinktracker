// The player's pictures out of the real game file, and where they sit on the real game's screen. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { READER_GAMES } from "./games";
import { loadPlayerSprites } from "./playerSprites";
import { FIGURE } from "./testGame";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  frames(count: number, keys?: number, draw?: number): void;
  core: { HEAPU8: Uint8Array; _getSymbol(id: number): number };
}

describe.skipIf(!ready)("the player's pictures from the real game", () => {
  it("are read out of the game file as the Python tools read them, and sit where the game draws the hero", { timeout: 120_000 }, async () => {
    const nodeFs = "node:fs";
    const fs = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync(path: string): Uint8Array };
    const rom = fs.readFileSync(env.SOULLINK_ROM as string);
    const spec = READER_GAMES.find((game) => game.code === "CPUE")!.sprites!;
    const found = loadPlayerSprites(rom, spec, FIGURE)!;
    expect(found.boy).toHaveLength(32);
    expect(found.girl).toHaveLength(32);
    // The values tools/nds_models.py gives for the boy's second picture.
    const second = found.boy[1];
    expect(Array.from(second.rgba.subarray((16 * 32 + 16) * 4, (16 * 32 + 16) * 4 + 4))).toEqual([189, 57, 74, 255]);
    expect(Array.from(second.rgba.subarray(0, 4))).toEqual([197, 189, 156, 0]);

    // On the real screen: the hero stands facing right at the middle, and the third picture of the right-facing four, 15 pixels left of and 27 above the feet's point (128, 96),
    // is what is drawn there (the colours are lit by the game, so the pictures are compared by how they vary, not by value).
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab> };
    const game = await lab.boot();
    game.frames(90);
    game.frames(3, 0, 1);
    const base = game.core._getSymbol(4);
    const luminance = (r: number, g: number, b: number) => r * 0.3 + g * 0.59 + b * 0.11;
    const correlation = (frame: Uint8ClampedArray, left: number, top: number) => {
      const a: number[] = [];
      const b: number[] = [];
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
          const i = (y * 32 + x) * 4;
          if (frame[i + 3] === 0) continue;
          const s = base + ((top + y) * 256 + left + x) * 4;
          a.push(luminance(game.core.HEAPU8[s], game.core.HEAPU8[s + 1], game.core.HEAPU8[s + 2]));
          b.push(luminance(frame[i], frame[i + 1], frame[i + 2]));
        }
      }
      const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
      const ma = mean(a), mb = mean(b);
      let ab = 0, aa = 0, bb = 0;
      a.forEach((v, i) => { ab += (v - ma) * (b[i] - mb); aa += (v - ma) ** 2; bb += (b[i] - mb) ** 2; });
      return ab / Math.sqrt(aa * bb);
    };
    const there = correlation(found.boy[14].rgba, 128 - 15, 96 - 27);
    const shifted = correlation(found.boy[14].rgba, 128 - 15 + 4, 96 - 27);
    expect(there).toBeGreaterThan(0.8);
    expect(there).toBeGreaterThan(shifted);
  });
});
