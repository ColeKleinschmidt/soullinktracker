import { describe, expect, it } from "vitest";
import { continueFrom } from "./resume";

const note = { at: 1000, saveHash: "aaa", picture: "data:image/jpeg;base64,x" };

describe("what Continue starts from", () => {
  it("is a new game when nothing is kept", () => {
    expect(continueFrom(undefined, null, true)).toEqual({ kind: "new" });
  });

  it("is the newest automatic state when there is no save to be older than", () => {
    expect(continueFrom(note, null, true)).toEqual({ kind: "state", at: 1000, picture: note.picture });
  });

  it("is the state when it was taken after the game's save was read, or holds that very save", () => {
    expect(continueFrom(note, { modified: 900, hash: "zzz" }, true).kind).toBe("state");
    expect(continueFrom(note, { modified: 2000, hash: "aaa" }, true).kind).toBe("state");
  });

  it("is the game's own save when it is newer than the state and not the one inside it", () => {
    expect(continueFrom(note, { modified: 2000, hash: "zzz" }, true)).toEqual({ kind: "save", at: 2000 });
  });

  it("is the game's own save, or a new game, with picking up where you left off turned off", () => {
    expect(continueFrom(note, { modified: 900 }, false)).toEqual({ kind: "save", at: 900 });
    expect(continueFrom(note, null, false)).toEqual({ kind: "new" });
  });
});
