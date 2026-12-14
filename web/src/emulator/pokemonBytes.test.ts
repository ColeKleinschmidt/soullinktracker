import { describe, expect, it } from "vitest";
import { BOX_SIZE, PARTY_SIZE, crypt, checksum, emptyBoxMon, emptyPartyMon, isEmptySlot, readBoxMon } from "./pokemonBytes";

const fromHex = (text: string) => Uint8Array.from(text.match(/../g)!.map((byte) => parseInt(byte, 16)));

// A real Pokémon from a running game (a Piplup called Pip) and an empty box slot, as the game holds them in memory; tracker/pk4.py reads the first as species 393, key 7170f37c-6966989e.
export const PIP_BOX = fromHex("7cf370710000c06eff8acac1f9b729815cb7f3756f0123a4f6eed0dba6eddfef88659a9692fe107354743914c656a445fb43d6b70beb1722d2473c5e98801275b2881ccc9004884c42a0732ff95bf429c7567ea64ce99a1732f192d0ba7befe856f90f034c57383f9b28622fe6c18ecbfa7708b6b949cad1727944728e7c48a0409e2cb783cef267");
export const REAL_EMPTY_SLOT = fromHex("000000000000000000007ee97152b031428ecce2c5afdb6733fc2cef5efcc5cad6eb3d99bc7aa7cbd65d7891a6278d619216b8cf5d3780307c40fb481332e7fea3df693d9e63291d8dea9662689297a3491c036eaa3189aac5d3eac3d982c6e05c943b4e5f5a2824b3fbe1bf8e7b7f00c44048c8d1bfb6383b9023fb237d34be00da6a70c5df84ba");

describe("pokemonBytes", () => {
  it("reads a real Pokémon as the Python reader does", () => {
    const read = readBoxMon(PIP_BOX);
    expect(read.kind).toBe("mon");
    if (read.kind !== "mon") return;
    expect(read.mon).toMatchObject({ species: 393, pid: 0x7170f37c, trainerId: 0x989e, secretId: 0x6966, isEgg: false, key: "7170f37c-6966989e" });
  });

  it("knows an empty slot from the game, and builds the same one", () => {
    expect(readBoxMon(REAL_EMPTY_SLOT).kind).toBe("empty");
    expect(isEmptySlot(REAL_EMPTY_SLOT)).toBe(true);
    expect(Array.from(emptyBoxMon())).toEqual(Array.from(REAL_EMPTY_SLOT));
    expect(emptyPartyMon().length).toBe(PARTY_SIZE);
    expect(isEmptySlot(new Uint8Array(BOX_SIZE))).toBe(true);
    expect(isEmptySlot(PIP_BOX)).toBe(false);
  });

  it("refuses damage instead of guessing", () => {
    const flipped = PIP_BOX.slice();
    flipped[40] ^= 0x10;
    expect(readBoxMon(flipped)).toEqual({ kind: "bad", why: "checksum" });
    expect(readBoxMon(PIP_BOX.slice(0, 100)).kind).toBe("bad");
    const midChange = PIP_BOX.slice();
    midChange[4] = 2;
    expect(readBoxMon(midChange)).toEqual({ kind: "bad", why: "caught mid-change" });
  });

  it("encrypts and decrypts with the same call", () => {
    const plain = Uint8Array.from({ length: 128 }, (_, i) => (i * 7 + 3) & 255);
    expect(Array.from(crypt(crypt(plain, 0xbeef), 0xbeef))).toEqual(Array.from(plain));
    expect(checksum(new Uint8Array([1, 0, 2, 0, 0xff, 0xff]))).toBe(2);
  });
});
