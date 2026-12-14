import { describe, expect, it } from "vitest";
import {
  AUTO_COUNT, SLOT_COUNT, ago, autoId, firstFreeSlot, hashBytes, nextAutoSlot, nextQuickSlot, packState, readStateFile, resumableState, slotId, stateFile, stateKey, unpackState,
  type StateRecord,
} from "./states";

const record = (slot: string, at: number, extra: Partial<StateRecord> = {}): StateRecord => ({
  key: stateKey("game", slot), game: "game", slot, at, bytes: new Uint8Array([1, 2, 3]), thumb: null, title: "Pokemon Platinum", ...extra,
});

describe("packing a snapshot", () => {
  it("gives back what it was given, and is much smaller for what a game's memory looks like", async () => {
    const raw = new Uint8Array(200_000);
    for (let i = 0; i < raw.length; i += 7) raw[i] = i % 251;
    const packed = await packState(raw);
    expect(packed.length).toBeLessThan(raw.length / 4);
    expect(await unpackState(packed)).toEqual(raw);
  });

  it("takes bytes that were never packed as they are (a browser with no compressor keeps them so)", async () => {
    const raw = new Uint8Array([68, 101, 83, 109, 117, 77, 69, 0, 1, 2, 3]);
    expect(await unpackState(raw)).toBe(raw);
  });

  it("says no to a damaged packed copy instead of throwing", async () => {
    const packed = await packState(new Uint8Array(5000));
    const damaged = packed.slice();
    damaged.fill(0xff, 6);
    expect(await unpackState(damaged)).toBeNull();
  });
});

describe("where a state goes", () => {
  it("finds the first empty slot, and says when there is none", () => {
    expect(firstFreeSlot([])).toBe("s1");
    expect(firstFreeSlot([record("s1", 1), record("s2", 1), record("s4", 1)])).toBe("s3");
    const all = Array.from({ length: SLOT_COUNT }, (_, index) => record(slotId(index + 1), 1));
    expect(firstFreeSlot(all)).toBeNull();
  });

  it("fills the automatic places, then replaces the oldest", () => {
    expect(nextAutoSlot([])).toBe("a1");
    expect(nextAutoSlot([record("a1", 10)])).toBe("a2");
    const full = Array.from({ length: AUTO_COUNT }, (_, index) => record(autoId(index + 1), [50, 10, 30, 20, 40][index]));
    expect(nextAutoSlot(full)).toBe("a2");
  });

  it("steps the quick slot round", () => {
    expect(nextQuickSlot(1)).toBe(2);
    expect(nextQuickSlot(SLOT_COUNT)).toBe(1);
  });
});

describe("starting from an automatic state", () => {
  it("takes the newest", () => {
    expect(resumableState([record("a1", 10), record("a2", 30), record("a3", 20)], null)?.slot).toBe("a2");
  });

  it("takes one that holds the very save that is kept, whenever it was taken (the save was only read again later)", () => {
    const same = record("a2", 30, { saveHash: "abc" });
    expect(resumableState([record("a1", 10), same], { modified: 40, hash: "abc" })?.slot).toBe("a2");
    expect(resumableState([record("a1", 10), record("a2", 30, { saveHash: "other" })], { modified: 40, hash: "abc" })).toBeNull();
  });

  it("never takes one older than the game's own save, which would put the older save back", () => {
    expect(resumableState([record("a1", 10), record("a2", 30)], { modified: 40 })).toBeNull();
    expect(resumableState([record("a1", 10), record("a2", 30)], { modified: 20 })?.slot).toBe("a2");
    expect(resumableState([record("a1", 30)], { modified: 30 })?.slot).toBe("a1");
  });

  it("leaves the player's own slots out", () => {
    expect(resumableState([record("s1", 99)], null)).toBeNull();
  });
});

describe("fingerprints of a save", () => {
  it("tell one change apart and are stable", () => {
    const save = new Uint8Array(1000).map((_, index) => index % 251);
    const changed = save.slice();
    changed[500] ^= 1;
    expect(hashBytes(save)).toBe(hashBytes(save.slice()));
    expect(hashBytes(changed)).not.toBe(hashBytes(save));
    expect(hashBytes(save)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("saying when", () => {
  const now = Date.UTC(2026, 11, 11, 12, 0, 0);
  it("uses the words a person would", () => {
    expect(ago(now - 5_000, now)).toBe("just now");
    expect(ago(now - 60_000, now)).toBe("a minute ago");
    expect(ago(now - 7 * 60_000, now)).toBe("7 minutes ago");
    expect(ago(now - 3 * 3_600_000, now)).toBe("3 hours ago");
    expect(ago(now - 26 * 3_600_000, now)).toBe("yesterday");
    expect(ago(now - 3 * 86_400_000, now)).toBe("3 days ago");
  });
});

describe("a state as a file", () => {
  it("comes back saying which game it is for, with its picture and its bytes", async () => {
    const thumb = new Blob([new Uint8Array([255, 216, 255, 1, 2, 3])], { type: "image/jpeg" });
    const file = await stateFile(record("s3", 1234, { thumb, bytes: new Uint8Array([9, 8, 7, 6]) }), "CPUE");
    const back = readStateFile(file);
    expect(back?.info).toEqual({ game: "game", code: "CPUE", title: "Pokemon Platinum", at: 1234 });
    expect(Array.from(back!.bytes)).toEqual([9, 8, 7, 6]);
    expect(Array.from(new Uint8Array(await back!.thumb!.arrayBuffer()))).toEqual([255, 216, 255, 1, 2, 3]);
  });

  it("refuses anything that is not one of ours", () => {
    expect(readStateFile(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(readStateFile(new TextEncoder().encode("SLSTATE1\u0005\u0000\u0000\u0000{nope}tail"))).toBeNull();
  });
});
