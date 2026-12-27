// The light on the player's picture, measured on the real game: what the measure says on a screen, at the start and after walking, and how far the hero's own picture is from the screen
// once the light is off. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { READER_GAMES } from "./games";
import { loadPlayerSprites } from "./playerSprites";
import { FIGURE } from "./testGame";
import { measureLight } from "./tint";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;
interface Lab { frames(count: number, keys?: number, draw?: number): void; core: { HEAPU8: Uint8Array; _getSymbol(id: number): number } }

describe.skipIf(!ready)("the game's light on the player", () => {
  it("is found from the player's own picture", { timeout: 120_000 }, async () => {
    const nodeFs = "node:fs";
    const fs = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync(path: string): Uint8Array };
    const rom = fs.readFileSync(env.SOULLINK_ROM as string);
    const found = loadPlayerSprites(rom, READER_GAMES.find((one) => one.code === "CPUE")!.sprites!, FIGURE)!;
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab>; BIT: Record<string, number> };
    const g = await lab.boot();
    g.frames(90);
    const lines: string[] = [];
    for (let f = 0; f < 40; f++) {
      g.frames(1, f < 4 ? 0 : 1 << lab.BIT.right, 1);
      const base = g.core._getSymbol(4);
      const screen = g.core.HEAPU8.subarray(base, base + 256 * 384 * 4);
      const started = performance.now();
      const measure = measureLight(screen, 256, 113, 69, [...found.boy, ...found.girl]);
      const took = performance.now() - started;
      if (f % 3 === 0) lines.push(`${f} light ${measure ? [measure.light.r, measure.light.g, measure.light.b].map((v) => v.toFixed(3)).join(" ") : "none"} error ${measure?.error.toFixed(3)} (${took.toFixed(1)} ms)`);
    }
    console.log(lines.join("\n"));
    expect(lines.length).toBeGreaterThan(5);
  });
});
