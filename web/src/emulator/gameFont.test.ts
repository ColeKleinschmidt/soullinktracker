// The game's font out of the real game file, against what the Python tools read. Skipped unless SOULLINK_ROM is set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { CHAR_CODES } from "./charCodes";
import { GameFont } from "./gameFont";
import { READER_GAMES } from "./games";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

describe("the characters", () => {
  it("have a code for every letter, digit and sign a name or menu uses", () => {
    for (const char of "ABCXYZabcxyz0123456789 ?!.-',:/()+#&") expect(CHAR_CODES[char], char).toBeGreaterThan(0);
    expect(CHAR_CODES["A"]).toBe(299);
  });
});

describe.skipIf(!env.SOULLINK_ROM)("the game's font from the real game", () => {
  it("is read the way the Python tools read it: the same pictures and widths", async () => {
    const nodeFs = "node:fs";
    const nodeCrypto = "node:crypto";
    const fs = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync(path: string): Uint8Array };
    const crypto = (await import(/* @vite-ignore */ nodeCrypto)) as { createHash(name: string): { update(data: Uint8Array): { digest(encoding: string): string } } };
    const spec = READER_GAMES.find((game) => game.code === "CPUE")!.font!;
    const font = GameFont.load(fs.readFileSync(env.SOULLINK_ROM as string), spec)!;
    expect(font).not.toBeNull();
    const md5 = (data: Uint8Array) => crypto.createHash("md5").update(data).digest("hex");
    const expected: Record<string, [string, number]> = {
      A: ["8421b23c72b33062000f42bcf9cca387", 6], J: ["7a2c09bea0bd2dad0273bbfd8352d43e", 6], f: ["30ac6e0f3e7fdbed80a8cba6e44fc746", 5], g: ["aa0db539817dd9d5c9db7ed0ca3b7e92", 6],
    };
    for (const [char, [hash, width]] of Object.entries(expected)) {
      expect(md5(font.glyphPixels(char)), char).toBe(hash);
      expect(font.letterWidth(char), char).toBe(width);
    }
    expect(font.width("Jeff")).toBe(6 + font.letterWidth("e") + 5 + 5);
  });
});
