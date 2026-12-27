import { describe, expect, it } from "vitest";
import { READER_GAMES } from "./games";
import { describeRom, formatBytes, gameName, loadProblem, programBytes, programPrint } from "./rom";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/** A made-up game: a header, four bytes of code for each processor, one overlay in the file table and four bytes of data beside it. */
function game(change: { overlay?: number; data?: number } = {}) {
  const rom = new Uint8Array(0x300);
  const view = new DataView(rom.buffer);
  const words: [number, number][] = [[0x20, 0x200], [0x2c, 4], [0x30, 0x204], [0x3c, 4], [0x48, 0x220], [0x50, 0x240], [0x54, 32], [0x220, 0x208], [0x224, 0x20c]];
  for (const [at, value] of words) view.setUint32(at, value, true);
  rom.set([1, 2, 3, 4, 5, 6, 7, 8, change.overlay ?? 9, 10, 11, 12, change.data ?? 13, 14, 15, 16], 0x200);
  return rom;
}

function header(title: string, code: string, length = 0x200) {
  const bytes = new Uint8Array(length);
  bytes.set(Uint8Array.from(title, (c) => c.charCodeAt(0)), 0);
  bytes.set(Uint8Array.from(code, (c) => c.charCodeAt(0)), 0x0c);
  return bytes;
}

describe("describeRom", () => {
  it("reads the title and game code from the header", () => {
    expect(describeRom(header("POKEMON PL", "CPUE"), 128 << 20)).toEqual({ title: "POKEMON PL", code: "CPUE", size: 128 << 20 });
  });
  it("refuses a file that is not a DS game", () => {
    expect(describeRom(new Uint8Array(100))).toBeNull();
    expect(describeRom(header("HELLO", "ab?d"), 1 << 20)).toBeNull();
    expect(describeRom(header("TINY", "ABCD"), 1000)).toBeNull();
  });
  it("falls back to the code when the title is not readable", () => {
    const bytes = header("", "IPKE");
    bytes[0] = 0xff;
    expect(describeRom(bytes, 1 << 20)!.title).toBe("IPKE");
  });
});

describe("the game's program", () => {
  it("is its code and overlays, so it is the same whatever the data says", () => {
    expect(programBytes(game())).toHaveLength(4 + 4 + 32 + 4);
    expect(programBytes(game({ data: 99 }))).toEqual(programBytes(game()));
  });
  it("differs when an overlay does, and is nothing for a file cut short", () => {
    expect(programBytes(game({ overlay: 99 }))).not.toEqual(programBytes(game()));
    expect(programBytes(game().subarray(0, 0x209))).toBeNull();
  });
});

// Run with SOULLINK_ROM set to a game file: passes when the in-game features are on for it.
describe.skipIf(!env.SOULLINK_ROM)("the real game file", () => {
  it("has a program the in-game features were checked on", { timeout: 60_000 }, async () => {
    const nodeFs = "node:fs";
    const fs = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync(path: string): Uint8Array };
    const print = await programPrint(new Uint8Array(fs.readFileSync(env.SOULLINK_ROM as string)));
    expect(READER_GAMES.flatMap((one) => one.programs)).toContain(print);
  });
});

describe("words for the player", () => {
  it("calls a game by its own name, and a file it does not know by its header", () => {
    expect(gameName("CPUE", "POKEMON PL")).toBe("Pokémon Platinum Version");
    expect(gameName("CPUJ", "POKEMON PL")).toBe("Pokémon Platinum Version");
    expect(gameName("IPKE", "POKEMON HG")).toBe("Pokémon HeartGold Version");
    expect(gameName("IREO", "POKEMON B2")).toBe("Pokémon Black Version 2");
    expect(gameName("ZZZZ", "MY HACK")).toBe("MY HACK");
  });
  it("shows sizes plainly", () => {
    expect([formatBytes(128 << 20), formatBytes(512 * 1024), formatBytes(100)]).toEqual(["128 MB", "512 KB", "1 KB"]);
  });
  it("explains an encrypted game and anything else", () => {
    expect(loadProblem(-1001)).toMatch(/encrypted/);
    expect(loadProblem(-2)).toMatch(/couldn't be started/);
  });
});
