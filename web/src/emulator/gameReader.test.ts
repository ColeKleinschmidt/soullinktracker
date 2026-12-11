import { describe, expect, it } from "vitest";
import fixture from "./fixtures/platinum.json";
import { GameReader, HEADER_CODE_ADDRESS, parseGame, type Peek } from "./gameReader";
import { READER_GAMES } from "./games";

const RAM_START = 0x02000000;
const RAM_BYTES = 0x400000;

/** 4 MB of DS memory with the bytes the Python reader looked at put back where they were. */
function memory(): Uint8Array {
  const ram = new Uint8Array(RAM_BYTES);
  for (const segment of fixture.segments as { address: number; length?: number; fill?: number; base64?: string }[]) {
    const at = segment.address - RAM_START;
    if (segment.base64 !== undefined) ram.set(Uint8Array.from(atob(segment.base64), (c) => c.charCodeAt(0)), at);
    else ram.fill(segment.fill ?? 0, at, at + (segment.length ?? 0));
  }
  return ram;
}

const peekOf = (ram: Uint8Array): Peek => (address, length) => {
  const offset = address - RAM_START;
  return offset < 0 || offset + length > ram.length ? null : ram.subarray(offset, offset + length);
};

async function sha256(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

describe("the page's reader agrees with the helper's Python reader", () => {
  it("makes the same snapshot, byte for byte, from the same memory", async () => {
    const reader = new GameReader(peekOf(memory()), READER_GAMES);
    for (const expected of fixture.snapshots) {
      const reading = reader.snapshot()!;
      expect(reading.state).toBe("ok");
      expect(reading.text.length).toBe(expected.length);
      expect(reading.text.slice(0, 300)).toBe(expected.head.replace(/"sequence":\d+/, (m) => m));
      expect(await sha256(reading.text)).toBe(expected.sha256);
    }
  });
  it("makes the same position", () => {
    expect(new GameReader(peekOf(memory()), READER_GAMES).position()).toBe(fixture.position);
  });
  it("knows the game by the code in its header", () => {
    const reader = new GameReader(peekOf(memory()), READER_GAMES);
    expect(reader.code()).toBe("CPUE");
    expect(reader.game()?.name).toContain("Platinum");
  });
});

describe("what the reader says when there is nothing to read", () => {
  const withCode = (code: string) => {
    const ram = memory();
    ram.set(Uint8Array.from(code, (c) => c.charCodeAt(0)), HEADER_CODE_ADDRESS - RAM_START);
    return ram;
  };
  it("calls a game it has no table for the wrong game, and sends no party", () => {
    const reading = new GameReader(peekOf(withCode("ABCD")), READER_GAMES).snapshot()!;
    expect(reading.state).toBe("wrong_game");
    expect(JSON.parse(reading.text)).toEqual({ format: 1, sequence: 1, game_code: "ABCD", state: "wrong_game" });
  });
  it("calls a game with no save loaded (a title screen) no save, with no position", () => {
    const ram = memory();
    ram.fill(0, 0x2101d2c - RAM_START, 0x2101d2c - RAM_START + 4); // the pointer to the save data is not set yet
    const reader = new GameReader(peekOf(ram), READER_GAMES);
    expect(JSON.parse(reader.snapshot()!.text)).toEqual({ format: 1, sequence: 1, game_code: "CPUE", state: "no_save" });
    expect(reader.position()).toBeNull();
  });
  it("shows question marks for a game code that is not letters and digits (nothing is running yet)", () => {
    const ram = new Uint8Array(RAM_BYTES);
    const reader = new GameReader(peekOf(ram), READER_GAMES);
    expect(reader.code()).toBe("????");
    expect(reader.snapshot()!.state).toBe("wrong_game");
  });
  it("gives nothing when memory cannot be read", () => {
    expect(new GameReader(() => null, READER_GAMES).snapshot()).toBeNull();
  });
  it("counts snapshots, and reuses the PC while the party is the same", () => {
    const ram = memory();
    const reader = new GameReader(peekOf(ram), READER_GAMES);
    const first = JSON.parse(reader.snapshot()!.text);
    // Change the PC behind the reader's back: a copy is kept for a few snapshots while the party stays as it was.
    const pcAt = fixture.segments.find((s) => (s as { base64?: string }).base64 && ((s as { base64: string }).base64.length > 90000))!.address - RAM_START;
    ram[pcAt + 100] ^= 0xff;
    const second = JSON.parse(reader.snapshot()!.text);
    expect([first.sequence, second.sequence]).toEqual([1, 2]);
    expect(second.pc).toBe(first.pc);
    for (let i = 0; i < 3; i++) reader.snapshot();
    expect(JSON.parse(reader.snapshot()!.text).pc).not.toBe(first.pc);
  });
});

describe("tables", () => {
  it("are read from tools/data, one per game", () => {
    expect(READER_GAMES.map((g) => g.code)).toContain("CPUE");
    const game = parseGame({ game_code: "TEST", name: "T", ram_start: "0x02000000", ram_bytes: "0x400000", game_code_address: "0x023FFE0C", base_pointer: "0x1000",
      save_from_pointer: "0x10", fields: { pc: ["0x4", "0x8"] } });
    expect(game).toMatchObject({ code: "TEST", ramBytes: 0x400000, saveFromPointer: 16, position: null });
    expect(game.fields.pc).toEqual([4, 8]);
  });
});
