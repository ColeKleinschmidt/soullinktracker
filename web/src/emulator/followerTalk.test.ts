import { describe, expect, it } from "vitest";
import { talkTo, type Emote, type Lead, type Motion, type Talk } from "./followerTalk";
import { MOTION_MS } from "./emotes";

const lead = (more: Partial<Lead> = {}): Lead => ({ name: "Pip", friendship: 250, level: 12, hp: 30, maxHp: 30, status: null, shiny: false, item: null, types: ["Water"], ...more });
/** Every thing it can do, found by trying many variants. */
const all = (l: Lead, whose: "self" | "partner" = "self", hour = 14): Talk[] => {
  const seen = new Map<string, Talk>();
  for (let v = 0; v < 600; v++) { const t = talkTo(l, whose, "Jeff", v, hour); seen.set(t.id, t); }
  return [...seen.values()];
};
const lines = (talks: Talk[]) => talks.filter((t) => !t.quiet).map((t) => t.lines[0]);
const emoteOf = (talks: Talk[], line: string) => talks.find((t) => t.lines[0] === line)?.emote;
const FACES: Emote[] = ["smile", "grin"];

describe("what a Pokémon that follows does when talked to", () => {
  it("is fond of a player it is fond of, with a heart or a smile", () => {
    const talks = all(lead());
    expect(emoteOf(talks, "Pip nuzzles up to you.")).toBe("heart");
    expect(talks.find((t) => t.lines[0] === "Pip nuzzles up to you.")?.motion).toBe("nuzzle");
    expect(talks.some((t) => FACES.includes(t.emote))).toBe(true);
    expect(lines(talks).some((line) => /happily|so happy/.test(line))).toBe(true);
  });

  it("is wary of a player it does not know well, cold to one it hardly knows, and in between it walks along", () => {
    expect(emoteOf(all(lead({ friendship: 70 })), "Pip is keeping an eye on you.")).toBe("dots");
    expect(emoteOf(all(lead({ friendship: 20 })), "Pip is giving you the cold shoulder.")).toBe("anger");
    expect(lines(all(lead({ friendship: 70 })))).not.toContain("Pip is giving you the cold shoulder.");
    expect(emoteOf(all(lead({ friendship: 150 })), "Pip follows along cheerfully.")).toBe("note");
    expect(emoteOf(all(lead({ friendship: null })), "Pip follows along cheerfully.")).toBe("note");
  });

  it("does not always jump: it does many different things, and some of them with no words at all", () => {
    const talks = all(lead());
    // Across a Pokémon that loves the player, one that does not know them yet, and a strong one.
    const motions = new Set([...talks, ...all(lead({ friendship: 150 })), ...all(lead({ friendship: 30, level: 60, types: ["Rock"] }))].map((t) => t.motion));
    for (const motion of Object.keys(MOTION_MS) as Motion[]) expect(motions.has(motion), motion).toBe(true);
    expect(new Set(talks.map((t) => t.motion)).size).toBeGreaterThanOrEqual(6);
    expect(talks.filter((t) => t.motion === "hop").length).toBeLessThan(talks.length / 2);
    expect(talks.some((t) => t.quiet)).toBe(true);
    expect(talks.some((t) => !t.quiet)).toBe(true);
    // Quiet ones have no words; the others have exactly one line.
    for (const t of talks) expect(t.lines.length).toBe(t.quiet ? 0 : 1);
  });

  it("never does the same thing twice running", () => {
    let last: string | undefined;
    for (let v = 0; v < 300; v++) {
      const t = talkTo(lead(), "self", "Jeff", v, 14, last);
      expect(t.id).not.toBe(last);
      last = t.id;
    }
  });

  it("shows it first when it is hurt, unwell or asleep, and does nothing cheerful then", () => {
    expect(all(lead({ hp: 5 })).every((t) => t.emote === "sweat" || t.emote === "sad")).toBe(true);
    expect(lines(all(lead({ status: "poisoned" })))).toContain("Pip doesn't look well.");
    expect(all(lead({ status: "poisoned" })).every((t) => t.motion === "shiver")).toBe(true);
    expect(all(lead({ status: "asleep" })).every((t) => t.emote === "sleep")).toBe(true);
    // Fainted (no HP left) is not "hurt": it does not follow, and nothing here is about it.
    expect(all(lead({ hp: 0 })).length).toBeGreaterThan(5);
  });

  it("has more to say when it is shiny, carries something, is strong, or by its kind", () => {
    const plain = all(lead()).length;
    expect(emoteOf(all(lead({ shiny: true })), "Pip's coat is glittering in the light!")).toBe("sparkle");
    expect(lines(all(lead({ item: "Oran Berry" })))).toContain("Pip is carrying an Oran Berry.");
    expect(emoteOf(all(lead({ level: 60 })), "Pip looks strong and proud.")).toBe("bang");
    expect(lines(all(lead({ types: ["Fire"] })))).toContain("Pip gives off a gentle warmth.");
    expect(all(lead({ shiny: true, item: "Leftovers", level: 70 })).length).toBeGreaterThan(plain);
  });

  it("depends on the time of day", () => {
    expect(emoteOf(all(lead(), "self", 23), "Pip yawns.")).toBe("sleep");
    expect(emoteOf(all(lead(), "self", 7), "Pip is full of energy this morning!")).toBe("bang");
    expect(lines(all(lead(), "self", 14))).not.toContain("Pip yawns.");
  });

  it("speaks of the partner's Pokémon as theirs, and never as fond of the player", () => {
    const talks = all(lead({ name: "Mew" }), "partner");
    expect(lines(talks)).toContain("Jeff's Mew seems happy to see you.");
    expect(lines(talks).some((line) => /nuzzles|looking up at you/.test(line))).toBe(false);
    expect(lines(talks).every((line) => line.includes("Jeff"))).toBe(true);
  });

  it("is always at most one line that fits the game's box, and only movements that are known", () => {
    for (let v = 0; v < 200; v++) for (const hour of [3, 8, 12, 19]) {
      const t = talkTo(lead({ name: "Wormadam", shiny: true, item: "Quick Claw", level: 70, types: ["Bug"] }), "partner", "Jeffrey", v, hour);
      expect(t.lines.length).toBeLessThanOrEqual(1);
      for (const line of t.lines) expect(line.length).toBeLessThan(60);
      expect(MOTION_MS[t.motion]).toBeGreaterThan(0);
    }
  });
});
