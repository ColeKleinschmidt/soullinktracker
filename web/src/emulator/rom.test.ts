import { describe, expect, it } from "vitest";
import { describeRom, formatBytes, loadProblem } from "./rom";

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

describe("words for the player", () => {
  it("shows sizes plainly", () => {
    expect([formatBytes(128 << 20), formatBytes(512 * 1024), formatBytes(100)]).toEqual(["128 MB", "512 KB", "1 KB"]);
  });
  it("explains an encrypted game and anything else", () => {
    expect(loadProblem(-1001)).toMatch(/encrypted/);
    expect(loadProblem(-2)).toMatch(/couldn't be started/);
  });
});
