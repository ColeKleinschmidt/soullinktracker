// Finding the save by its structure (findSave.ts) on the real game: the reader is given a table that does not know where the pointer is (the game is a "region" of it), and must find the
// same pointer the US table names, read the same snapshot and the same position, and not take long. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { findBasePointer } from "./findSave";
import { GameReader } from "./gameReader";
import { READER_GAMES } from "./games";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  frames(count: number, keys?: number, draw?: number): void;
  peek(address: number, length: number): Uint8Array;
}

describe.skipIf(!ready)("another release found by structure (the real game)", () => {
  it("finds the pointer the US table names, reads the same, and is quick", { timeout: 120_000 }, async () => {
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab> };
    const g = await lab.boot();
    g.frames(90, 0, 1);
    const peek = (address: number, length: number) => g.peek(address, length);
    const us = READER_GAMES.find((one) => one.code === "CPUE")!;
    // The same table, written for a release that is not this one, so the pointer's address in it is never used.
    const other = { ...us, code: "CPUS", regions: ["CPUE"], basePointer: 0x02000004 };
    const found = findBasePointer(peek, other);
    expect(found).toBe(us.basePointer);
    const times = Array.from({ length: 5 }, () => { const from = performance.now(); findBasePointer(peek, other); return performance.now() - from; });
    console.log(`searching 2 MB for the pointer: ${times.map((t) => t.toFixed(1)).join(", ")} ms; found at 0x${found!.toString(16)}`);
    expect(Math.max(...times)).toBeLessThan(250);

    const sure = new GameReader(peek, READER_GAMES);
    const searching = new GameReader(peek, [other]);
    const a = JSON.parse(sure.snapshot()!.text);
    const b = JSON.parse(searching.snapshot()!.text);
    expect(b.state).toBe("ok");
    expect(b).toEqual(a);
    expect(searching.position()).toBe(sure.position());
    expect(searching.position()).not.toBeNull();
  });
});
