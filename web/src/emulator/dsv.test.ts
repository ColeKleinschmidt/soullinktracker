import { describe, expect, it } from "vitest";
import { FOOTER_SIZE, hasFooter, looksLikeSave, toDsv, toRaw } from "./dsv";

// The 122 bytes DeSmuME wrote after a real Platinum save (512 KB of FLASH).
const REAL_FOOTER = "7c3c2d2d536e69702061626f7665206865726520746f2063726561746520612072617720736176206279206578636c7564696e672074686973204465536d754d4520736176656461746120666f6f7465723a0000080000000800060000000300000000000800000000007c2d4445534d554d4520534156452d7c";
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

describe("DeSmuME's save form", () => {
  it("adds the same footer DeSmuME writes after a 512 KB save", () => {
    const raw = new Uint8Array(524288).fill(0xff);
    const dsv = toDsv(raw)!;
    expect(dsv.length).toBe(524288 + FOOTER_SIZE);
    expect(hex(dsv.slice(524288))).toBe(REAL_FOOTER);
    expect(dsv.slice(0, 524288)).toEqual(raw);
  });
  it("takes the footer off again", () => {
    const raw = Uint8Array.from({ length: 524288 }, (_, i) => i % 251);
    expect(toRaw(toDsv(raw)!)).toEqual(raw);
    expect(toRaw(raw)).toBe(raw);
  });
  it("leaves a save that has the footer as it is", () => {
    const dsv = toDsv(new Uint8Array(524288))!;
    expect(hasFooter(dsv)).toBe(true);
    expect(toDsv(dsv)).toBe(dsv);
    expect(hasFooter(new Uint8Array(524288))).toBe(false);
  });
  it("knows the sizes a DS cartridge's memory comes in, and refuses others", () => {
    for (const size of [512, 8192, 32768, 65536, 262144, 524288, 1048576, 8388608]) expect(toDsv(new Uint8Array(size))).not.toBeNull();
    expect(toDsv(new Uint8Array(1000))).toBeNull();
    expect(looksLikeSave(new Uint8Array(524288))).toBe(true);
    expect(looksLikeSave(toDsv(new Uint8Array(524288))!)).toBe(true);
    expect(looksLikeSave(new Uint8Array(777))).toBe(false);
  });
});
