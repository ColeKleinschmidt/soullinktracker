import { describe, expect, test } from "vitest";
import { findTrackerFolder, wrongDropMessage } from "./folder";

type Tree = { [name: string]: Tree | "file" };

function fake(tree: Tree, name = "root"): FileSystemDirectoryHandle {
  const entry = (child: string, wantFile: boolean) => {
    const value = tree[child];
    if (value === undefined || (value === "file") !== wantFile) throw new Error("NotFoundError");
    return value;
  };
  return {
    name,
    getFileHandle: async (child: string) => entry(child, true),
    getDirectoryHandle: async (child: string) => fake(entry(child, false) as Tree, child),
  } as unknown as FileSystemDirectoryHandle;
}

const find = async (tree: Tree) => (await findTrackerFolder(fake(tree)))?.name ?? null;

describe("finding the tracker folder", () => {
  test("accepts the downloaded folder before the script has run", async () => {
    expect(await find({ "platinum_reader.lua": "file" })).toBe("root");
  });

  test("accepts a folder that already has game data", async () => {
    expect(await find({ "snapshot.json": "file" })).toBe("root");
  });

  test("looks one level down", async () => {
    expect(await find({ SoulLinkTracker: { "platinum_reader.lua": "file" } }))
      .toBe("SoulLinkTracker");
    expect(await find({ lua: { "platinum_reader.lua": "file" } })).toBe("lua");
  });

  test("rejects unrelated folders", async () => {
    expect(await find({ "notes.txt": "file", photos: {} })).toBeNull();
  });

  test("explains a dropped zip", () => {
    expect(wrongDropMessage("SoulLinkTracker.ZIP")).toMatch(/Extract/);
    expect(wrongDropMessage("platinum_reader.lua")).toMatch(/whole/);
  });
});
