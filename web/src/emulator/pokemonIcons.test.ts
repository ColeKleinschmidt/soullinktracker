// The party icons out of the real game file, against what tools/ reads. Skipped unless SOULLINK_ROM is set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { READER_GAMES } from "./games";
import { loadIcons } from "./pokemonIcons";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

describe.skipIf(!env.SOULLINK_ROM)("the party icons from the real game", () => {
  it("are read out of the game file the way the Python reader reads them, with the right palette", async () => {
    const nodeFs = "node:fs";
    const nodeCrypto = "node:crypto";
    const fs = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync(path: string): Uint8Array };
    const crypto = (await import(/* @vite-ignore */ nodeCrypto)) as { createHash(name: string): { update(data: Uint8Array): { digest(encoding: string): string } } };
    const md5 = (data: Uint8Array) => crypto.createHash("md5").update(data).digest("hex");
    const spec = READER_GAMES.find((game) => game.code === "CPUE")!.icons!;
    const icons = loadIcons(fs.readFileSync(env.SOULLINK_ROM as string), spec)!;
    expect(icons).not.toBeNull();
    // Pikachu (25) and Piplup (393): the same bytes the Python decode gives, both frames.
    expect(icons.of(25)!.frames.map((frame) => md5(new Uint8Array(frame.rgba)))).toEqual(["17e67abf38743cc349b7effddecf3342", "4cdc6be6f1e8580dad26320cbf0f1bc2"]);
    expect(icons.of(393)!.frames.map((frame) => md5(new Uint8Array(frame.rgba)))).toEqual(["3011b1fb04aa81e93eb586367b467eb8", "ed9987bb53ca61e72f1d5c5025017eba"]);
    expect(icons.of(0)).toBeNull();
    expect(icons.of(9999)).toBeNull();
  });
});
