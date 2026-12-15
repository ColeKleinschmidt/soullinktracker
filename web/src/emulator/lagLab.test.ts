// Is the picture one frame behind the game's memory? Walks the real game and sees which view of the camera (read before or after the frame is run) puts the player's own picture where
// the screen shows it. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { READER_GAMES } from "./games";
import { partnerOnScreen, readView } from "./partner";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  frames(count: number, keys?: number, draw?: number): void;
  peek(address: number, length: number): Uint8Array;
  core: { HEAPU8: Uint8Array; _getSymbol(id: number): number };
}

describe.skipIf(!ready)("the picture against the game's memory", () => {
  it("shows what the memory held a frame earlier", { timeout: 120_000 }, async () => {
    const game = READER_GAMES.find((one) => one.code === "CPUE")!;
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab>; BIT: Record<string, number> };
    const g = await lab.boot();
    g.frames(90);
    const peek = (address: number, length: number) => g.peek(address, length);
    // A feature of the ground that stays where it is in the world: find the tile around the hero whose surroundings have the most to look at, take a patch of the picture there while
    // standing still, then walk and follow the patch: the view (read before or after the frame) that says where it is, is the one the picture follows.
    const base = () => g.core._getSymbol(4);
    const gray = (x: number, y: number) => {
      const s = base() + (y * 256 + x) * 4;
      return g.core.HEAPU8[s] * 0.3 + g.core.HEAPU8[s + 1] * 0.59 + g.core.HEAPU8[s + 2] * 0.11;
    };
    const start = readView(peek, game)!;
    g.frames(1, 0, 1);
    let chosen: { x: number; z: number; at: { x: number; y: number } } | null = null;
    let bestVariance = 0;
    for (let dx = -5; dx <= 5; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        const spot = partnerOnScreen(start, { map: start.map }, { x: start.x + dx, z: start.z + dz });
        if (!spot || spot.x < 30 || spot.x > 226 || spot.y < 30 || spot.y > 170 || (Math.abs(dx) < 2 && Math.abs(dz) < 2)) continue;
        const values: number[] = [];
        for (let y = -6; y < 6; y++) for (let x = -6; x < 6; x++) values.push(gray(Math.round(spot.x) + x, Math.round(spot.y) + y));
        const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
        const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
        if (variance > bestVariance) { bestVariance = variance; chosen = { x: start.x + dx, z: start.z + dz, at: { x: Math.round(spot.x), y: Math.round(spot.y) } }; }
      }
    }
    expect(chosen).not.toBeNull();
    const patch: number[] = [];
    for (let y = -6; y < 6; y++) for (let x = -6; x < 6; x++) patch.push(gray(chosen!.at.x + x, chosen!.at.y + y));
    const where = (around: { x: number; y: number }) => {
      let best = { cost: Infinity, x: 0, y: 0 };
      for (let oy = -8; oy <= 8; oy++) for (let ox = -8; ox <= 8; ox++) {
        let cost = 0;
        let i = 0;
        for (let y = -6; y < 6; y++) for (let x = -6; x < 6; x++) cost += (gray(Math.round(around.x) + ox + x, Math.round(around.y) + oy + y) - patch[i++]) ** 2;
        if (cost < best.cost) best = { cost, x: Math.round(around.x) + ox, y: Math.round(around.y) + oy };
      }
      return best;
    };
    // The views as they were after each frame: the picture of a frame is what the memory said after frame (n - lag), for some lag.
    const history: NonNullable<ReturnType<typeof readView>>[] = [start];
    const errors = [0, 0, 0, 0];
    let n = 0;
    for (let frame = 0; frame < 44; frame++) {
      g.frames(1, 1 << lab.BIT.right, 1);
      const now = readView(peek, game);
      if (!now) continue;
      history.push(now);
      if (frame < 8) continue;
      const point = { x: chosen!.x, z: chosen!.z };
      const spots = [0, 1, 2, 3].map((lag) => partnerOnScreen(history[history.length - 1 - lag], { map: now.map }, point));
      if (spots.some((spot) => !spot)) continue;
      // Where the patch is on the picture, looked for round where the latest view says.
      const actual = where(spots[0]!);
      spots.forEach((spot, lag) => { errors[lag] += Math.hypot(actual.x - spot!.x, actual.y - spot!.y); });
      n++;
    }
    console.log(`mean distance of the patch from where the view says, by how many frames old the view is (0, 1, 2, 3): ${errors.map((e) => (e / n).toFixed(2)).join(", ")} px (${n} frames)`);
    expect(n).toBeGreaterThan(30);
  });
});
