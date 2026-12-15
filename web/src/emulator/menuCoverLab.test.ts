// What the game drew over its 3D, on the real game: with its Start menu open the pixels that differ from the 3D layer are exactly the menu's panel; with it closed there are none.
// Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md); needs the core with the 3D colour export (getSymbol(12)).
import { describe, expect, it } from "vitest";
import { coveredBy2D } from "./layers";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;
interface Lab { frames(count: number, keys?: number, draw?: number): void; core: { HEAPU8: Uint8Array; _getSymbol(id: number): number } }

describe.skipIf(!ready)("what the game draws over its 3D", () => {
  it("is exactly the Start menu's panel while it is open, and nothing otherwise", { timeout: 120_000 }, async () => {
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab>; BIT: Record<string, number> };
    const g = await lab.boot();
    for (let i = 0; i < 100; i++) g.frames(1, 0, 1);
    const covered = () => {
      const picture = g.core._getSymbol(4);
      const colour = g.core._getSymbol(12);
      expect(colour).toBeGreaterThan(0);
      const out = { count: 0, left: 999, right: -1, top: 999, bottom: -1 };
      for (let y = 0; y < 192; y++) {
        for (let x = 0; x < 256; x++) {
          if (!coveredBy2D(g.core.HEAPU8, picture + (y * 256 + x) * 4, colour + (y * 256 + x) * 4)) continue;
          out.count++;
          out.left = Math.min(out.left, x); out.right = Math.max(out.right, x); out.top = Math.min(out.top, y); out.bottom = Math.max(out.bottom, y);
        }
      }
      return out;
    };
    expect(covered().count).toBe(0);
    for (let i = 0; i < 4; i++) g.frames(1, 1 << lab.BIT.x, 1);
    for (let i = 0; i < 40; i++) g.frames(1, 0, 1);
    const menu = covered();
    // The panel (measured off the screen): x 154 to 253, y 2 to 181, and most of that is covered (the rows' white; a few pixels of it happen to match the scene).
    expect(menu).toMatchObject({ left: 154, right: 253, top: 2, bottom: 181 });
    expect(menu.count).toBeGreaterThan(0.8 * 100 * 180);
  });
});
