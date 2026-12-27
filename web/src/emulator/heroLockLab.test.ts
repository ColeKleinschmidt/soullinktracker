// Where the game draws the player's own picture, frame by frame while walking, found by matching the game's own pictures of the player (the game file) against the screen. It is
// always the middle: the memory's position for the player is a frame ahead of the camera on every other frame, so a Pokémon placed by the memory's position would wobble against the
// player at every step. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { READER_GAMES } from "./games";
import { loadPlayerSprites } from "./playerSprites";
import { FIGURE } from "./testGame";
import { readView } from "./partner";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;
interface Lab { frames(count: number, keys?: number, draw?: number): void; peek(address: number, length: number): Uint8Array; core: { HEAPU8: Uint8Array; _getSymbol(id: number): number } }

describe.skipIf(!ready)("where the hero is drawn", () => {
  it("is the middle of the screen on every frame of a walk, though the memory has the player a frame ahead of the camera", { timeout: 120_000 }, async () => {
    const nodeFs = "node:fs";
    const fs = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync(path: string): Uint8Array };
    const rom = fs.readFileSync(env.SOULLINK_ROM as string);
    const game = READER_GAMES.find((one) => one.code === "CPUE")!;
    const found = loadPlayerSprites(rom, game.sprites!, FIGURE)!;
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab>; BIT: Record<string, number> };
    const g = await lab.boot();
    g.frames(90);
    const peek = (address: number, length: number) => g.peek(address, length);
    const lum = (r: number, gg: number, b: number) => r * 0.3 + gg * 0.59 + b * 0.11;
    const lines: string[] = [];
    for (let f = 0; f < 36; f++) {
      const view = readView(peek, game)!;
      g.frames(1, f < 4 ? 0 : 1 << lab.BIT.right, 1);
      const base = g.core._getSymbol(4);
      const px = g.core.HEAPU8;
      let best = { score: -2, frame: 0, dx: 0, dy: 0 };
      for (let k = 0; k < 32; k++) {
        const rgba = found.boy[k].rgba;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -4; dx <= 4; dx++) {
          const a: number[] = []; const b: number[] = [];
          for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
            const i = (y * 32 + x) * 4;
            if (rgba[i + 3] < 128) continue;
            const s = base + ((69 + dy + y) * 256 + 113 + dx + x) * 4;
            a.push(lum(rgba[i], rgba[i + 1], rgba[i + 2])); b.push(lum(px[s], px[s + 1], px[s + 2]));
          }
          const n = a.length; const ma = a.reduce((p, c) => p + c, 0) / n; const mb = b.reduce((p, c) => p + c, 0) / n;
          let sab = 0, saa = 0, sbb = 0;
          for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
          const score = sab / Math.sqrt(saa * sbb || 1);
          if (score > best.score) best = { score, frame: k, dx, dy };
        }
      }
      lines.push(`${String(f).padStart(2)} memory: at.x ${view.at.x.toFixed(3)} eye.x ${view.camera.eye[0]}  picture: hero frame ${best.frame} dx ${best.dx} dy ${best.dy} (r ${best.score.toFixed(2)})`);
    }
    console.log(lines.join("\n"));
    expect(lines.length).toBe(36);
    // The picture never moves the player off the middle: the camera, not the memory, is where the player is drawn (partner.ts readView).
    expect(lines.filter((line) => !line.includes("dx 0 dy 0"))).toEqual([]);
  });
});
