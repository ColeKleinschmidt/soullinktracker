// The game's own menu sounds, drawn from its sound archive (sdat.ts). Skipped unless SOULLINK_ROM is set (your own Platinum file); with SOULLINK_OUT the sounds are written there as
// 48000 Hz 16-bit files, to lay against the game's own audio (recorded from the headless core with and without the button pressed, the two subtracted: that is how the release and the
// volume steps were checked, to about half a decibel for the cursor and the opening sound).
import { describe, expect, it } from "vitest";
import { effectChannels } from "./effectMute";
import { Sdat, loadSounds } from "./sdat";
import { findRomFile } from "./ndsFiles";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM;
type Files = { readFileSync(path: string): Uint8Array; writeFileSync(path: string, data: Uint8Array): void };

describe.skipIf(!ready)("the game's menu sounds from its sound archive", () => {
  it("draws every sound of the table, quiet enough not to clip and gone within a second", async () => {
    const files = (await import(/* @vite-ignore */ "node:" + "fs")) as unknown as Files;
    const rom = new Uint8Array(files.readFileSync(env.SOULLINK_ROM!));
    const spec = { archive: "data/sound/pl_sound_data.sdat", sequences: { open: "SEQ_SE_DP_WIN_OPEN", move: "SEQ_SE_DP_SELECT78", select: "SEQ_SE_DP_SELECT", decide: "SEQ_SE_DP_DECIDE", nothing: "SEQ_NO_SUCH_SOUND" } };
    const began = Date.now();
    const sounds = loadSounds(rom, spec, 48000)!;
    console.log(`drawn in ${Date.now() - began} ms`);
    expect(Object.keys(sounds).sort()).toEqual(["decide", "move", "open", "select"]);
    for (const [name, samples] of Object.entries(sounds)) {
      let peak = 0;
      for (const value of samples) peak = Math.max(peak, Math.abs(value));
      expect(peak, name).toBeGreaterThan(0.05);
      expect(peak, name).toBeLessThan(1);
      expect(samples.length, name).toBeGreaterThan(48000 * 0.1);
      expect(samples.length, name).toBeLessThan(48000);
      if (env.SOULLINK_OUT) {
        const out = Int16Array.from(samples, (value) => Math.round(Math.max(-1, Math.min(1, value)) * 32767));
        files.writeFileSync(`${env.SOULLINK_OUT}/${name}.pcm`, new Uint8Array(out.buffer));
      }
    }
  });

  it("keeps the sound effects' channels apart from the music's, so that leaving the effects out leaves the music whole", async () => {
    const files = (await import(/* @vite-ignore */ "node:" + "fs")) as unknown as Files;
    const rom = new Uint8Array(files.readFileSync(env.SOULLINK_ROM!));
    const spec = { archive: "data/sound/pl_sound_data.sdat", sequences: {}, mute: ["PLAYER_SE_1", "PLAYER_SE_2", "PLAYER_SE_3", "PLAYER_SE_4"] };
    // Channels 11, 12, 14 and 15 (the cries share the last two).
    expect(effectChannels(rom, spec)).toBe(0xd800);
    const archive = new Sdat(findRomFile(rom, spec.archive)!);
    for (const music of ["PLAYER_FIELD", "PLAYER_BGM"]) expect(archive.playerChannels(archive.findPlayer(music)) & 0xd800, music).toBe(0);
    // A game with no table for them, or a name that is not a player: nothing is left out.
    expect(effectChannels(rom, { archive: spec.archive, sequences: {} })).toBe(0);
    expect(effectChannels(rom, { archive: spec.archive, sequences: {}, mute: ["PLAYER_NO_SUCH"] })).toBe(0);
  });
});
