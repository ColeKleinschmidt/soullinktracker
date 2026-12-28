// What battleScene.ts does with memory, on a made-up one (the real game is in battleSceneLab.test.ts): the two message rings, the fingerprint, and the game's table.
import { describe, expect, it } from "vitest";
import { Ring, appTableOf, fingerprint } from "./battleScene";
import { READER_GAMES } from "./games";
import type { Ram } from "./tradeStorage";

/** A memory of 0x3000 bytes at 0x1000: the ring's data at 0x1000 (4096 bytes) and its three indices (read, write, end) at 0x2800. */
function memory() {
  const bytes = new Uint8Array(0x3000);
  const ram: Ram = {
    read: (address, length) => bytes.slice(address - 0x1000, address - 0x1000 + length),
    write: (address, data) => { bytes.set(data, address - 0x1000); return true; },
  };
  const ring = new Ring(ram, 0x1000, 0x2800, 4096);
  const index = (which: number) => bytes[0x1800 + 2 * which] | (bytes[0x1800 + 2 * which + 1] << 8);
  const setIndex = (which: number, value: number) => { bytes[0x1800 + 2 * which] = value & 255; bytes[0x1800 + 2 * which + 1] = value >> 8; };
  /** What the game's own side does: writes a message and moves the write index. */
  const write = (recipient: number, battler: number, payload: number[]) => {
    const at = index(1);
    bytes.set([recipient, battler, payload.length & 255, payload.length >> 8, ...payload], at);
    setIndex(1, at + 4 + payload.length);
  };
  return { bytes, ring, index, setIndex, write };
}

describe("Ring", () => {
  it("reads each message once, in order", () => {
    const m = memory();
    m.write(1, 0, [14, 0, 0, 0]);
    m.write(1, 1, [15, 0, 8, 0, 1, 2]);
    expect(m.ring.drain()).toEqual([
      { recipient: 1, battler: 0, payload: Uint8Array.of(14, 0, 0, 0) },
      { recipient: 1, battler: 1, payload: Uint8Array.of(15, 0, 8, 0, 1, 2) },
    ]);
    expect(m.ring.drain()).toEqual([]);
    m.write(1, 1, [16, 0, 0, 0]);
    expect(m.ring.drain()?.map((one) => one.payload[0])).toEqual([16]);
  });

  it("starts again at the front once everything is read by both, so that it never wraps", () => {
    const m = memory();
    m.write(1, 0, [14, 0, 0, 0]);
    m.ring.drain();
    m.ring.settle();
    // The game has not read it yet: nothing is put back.
    expect(m.index(1)).toBe(8);
    m.setIndex(0, 8);
    m.ring.settle();
    expect([m.index(0), m.index(1), m.index(2)]).toEqual([0, 0, 0]);
    m.write(1, 1, [15, 0, 0, 0]);
    expect(m.ring.drain()?.[0].battler).toBe(1);
  });

  it("follows the game's own wrap (the end mark), and gives up when it cannot be followed", () => {
    const m = memory();
    m.write(1, 0, [14, 0, 0, 0]);
    m.ring.drain();
    // The game wrapped: its end mark is where we are, and the next message is at the front.
    m.setIndex(2, 8);
    m.bytes.set([1, 1, 4, 0, 15, 0, 0, 0], 0);
    m.setIndex(1, 8);
    expect(m.ring.drain()?.map((one) => one.payload[0])).toEqual([15]);
    // A reader that fell behind a wrap (the game has cleared the end mark) is lost.
    const lost = memory();
    lost.write(1, 0, [14, 0, 0, 0]);
    lost.setIndex(1, 4);
    expect(lost.ring.drain()).toBeNull();
    // A message that cannot be one (a recipient that does not exist) too.
    const bad = memory();
    bad.bytes.set([9, 0, 4, 0, 1, 2, 3, 4], 0);
    bad.setIndex(1, 8);
    expect(bad.ring.drain()).toBeNull();
  });

  it("writes an answer the way the game's own client does, after what is there", () => {
    const m = memory();
    expect(m.ring.append(1, 2)).toBe(true);
    expect(Array.from(m.bytes.slice(0, 8))).toEqual([0, 1, 4, 0, 2, 0, 0, 0]);
    expect(m.index(1)).toBe(8);
    expect(m.ring.append(1, 0xff)).toBe(true);
    expect(Array.from(m.bytes.slice(8, 16))).toEqual([0, 1, 4, 0, 255, 0, 0, 0]);
    expect(m.index(1)).toBe(16);
  });

  it("wraps when the next answer would not fit", () => {
    const m = memory();
    m.setIndex(1, 4090);
    m.setIndex(0, 100);
    m.ring.pos = 4090;
    expect(m.ring.append(0, 3)).toBe(true);
    expect(m.index(2)).toBe(4090);
    expect(m.index(1)).toBe(8);
    expect(Array.from(m.bytes.slice(0, 8))).toEqual([0, 0, 4, 0, 3, 0, 0, 0]);
  });
});

describe("fingerprint", () => {
  it("is the same for the same numbers, and differs when one of them or their order does", () => {
    expect(fingerprint([1, 2, 3])).toBe(fingerprint([1, 2, 3]));
    expect(fingerprint([1, 2, 3])).not.toBe(fingerprint([1, 2, 4]));
    expect(fingerprint([1, 2, 3])).not.toBe(fingerprint([3, 2, 1]));
    expect(fingerprint([0xdeadbeef])).toBeGreaterThanOrEqual(0);
  });
});

describe("the game's table", () => {
  const platinum = READER_GAMES.find((game) => game.battle)!;

  it("has a complete battle block for Platinum, and the link battle's six clients", () => {
    expect(platinum).toBeDefined();
    const battle = platinum.battle!;
    expect(battle.battleType).toBe(0x80000081);
    // The frontier bit is the one that skips the disobedience check and the bag (an invariant: see the table's `_about`), and the link bit is never set.
    expect(battle.battleType & 0x80).toBe(0x80);
    expect(battle.battleType & 0x04).toBe(0);
    expect(battle.linkClients).toHaveLength(6);
    for (const client of battle.linkClients) expect(client.signature).toHaveLength(16);
    expect(battle.system.ringBytes).toBe(4096);
  });

  it("gives the part of the screens table the battle needs, or nothing", () => {
    expect(appTableOf(platinum.screens)).not.toBeNull();
    expect(appTableOf(null)).toBeNull();
    expect(appTableOf({ field_process_manager: 1 })).toBeNull();
  });
});
