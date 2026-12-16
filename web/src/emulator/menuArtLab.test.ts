// The Start menu's pictures out of the real game file (menuArt.ts). Skipped unless SOULLINK_ROM is set; with SOULLINK_OUT it writes them out to look at.
import { describe, expect, it } from "vitest";
import { READER_GAMES } from "./games";
import { ICON_SWELL, ICON_WIGGLE, loadMenuArt } from "./menuArt";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

describe.skipIf(!env.SOULLINK_ROM)("the Start menu's pictures in the real game file", () => {
  it("has the icons in colour and grey with their swell and wiggle, and the cursor", async () => {
    const fs = (await import(/* @vite-ignore */ "node:fs" as string)) as { readFileSync(path: string): Uint8Array; writeFileSync(path: string, data: string): void };
    const rom = new Uint8Array(fs.readFileSync(env.SOULLINK_ROM!));
    const game = READER_GAMES.find((one) => one.code === "CPUE")!;
    const art = loadMenuArt(rom, game.menuArt!)!;
    expect(art).not.toBeNull();
    // Ten icons (nine of the menu and the girl's bag), three animations each.
    expect(art.iconsColour.sequences.length).toBeGreaterThanOrEqual(30);
    for (const icon of Object.values(art.icons)) {
      for (const which of [ICON_SWELL, ICON_WIGGLE]) {
        const sequence = art.iconsColour.sequences[icon * 3 + which];
        expect(sequence.frames.length).toBeGreaterThan(1);
        for (const frame of sequence.frames) expect(art.iconsColour.cells[frame.cell], `icon ${icon}`).toBeTruthy();
      }
    }
    expect(art.cursor.cells.some((cell) => cell)).toBe(true);
    if (env.SOULLINK_OUT) {
      const dump = (name: string, cells: typeof art.cursor.cells) =>
        fs.writeFileSync(`${env.SOULLINK_OUT}/${name}.json`, JSON.stringify(cells.map((cell) => cell && { w: cell.picture.width, h: cell.picture.height, left: cell.left, top: cell.top, rgba: Array.from(cell.picture.rgba) })));
      dump("icons", art.iconsColour.cells);
      dump("grey", art.iconsGrey.cells);
      dump("cursor", art.cursor.cells);
      fs.writeFileSync(`${env.SOULLINK_OUT}/sequences.json`, JSON.stringify({ icons: art.iconsColour.sequences, cursor: art.cursor.sequences }));
    }
  });
});
