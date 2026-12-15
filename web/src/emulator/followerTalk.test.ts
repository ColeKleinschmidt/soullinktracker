import { describe, expect, it } from "vitest";
import { talkTo, type Lead } from "./followerTalk";

const lead = (more: Partial<Lead> = {}): Lead => ({ name: "Pip", friendship: 250, level: 12, hp: 30, maxHp: 30, status: null, shiny: false, item: null, types: ["Water"], ...more });
/** Every thing it can say, found by trying many variants. */
const everything = (l: Lead, whose: "self" | "partner" = "self", hour = 14) => {
  const seen = new Map<string, string>();
  for (let v = 0; v < 400; v++) { const t = talkTo(l, whose, "Jeff", v, hour); seen.set(t.lines[0], t.emote); }
  return seen;
};

describe("what a Pokémon that follows does when talked to", () => {
  it("is fond of a player it is fond of, with a heart", () => {
    const lines = everything(lead());
    expect(lines.get("Pip nuzzles up to you.")).toBe("heart");
    expect([...lines.keys()].some((line) => /happily|so happy/.test(line))).toBe(true);
  });

  it("is wary of a player it does not know well, and in between it walks along", () => {
    expect(everything(lead({ friendship: 20 })).get("Pip is keeping an eye on you.")).toBe("dots");
    expect(everything(lead({ friendship: 150 })).get("Pip follows along cheerfully.")).toBe("note");
    expect(everything(lead({ friendship: null })).get("Pip follows along cheerfully.")).toBe("note");
  });

  it("shows it first when it is hurt, unwell or asleep, and says nothing else then", () => {
    expect([...everything(lead({ hp: 5 })).values()].every((emote) => emote === "sweat")).toBe(true);
    expect([...everything(lead({ status: "poisoned" })).keys()]).toContain("Pip doesn't look well.");
    expect([...everything(lead({ status: "asleep" })).values()].every((emote) => emote === "sleep")).toBe(true);
    // Fainted (no HP left) is not "hurt": it does not follow, and nothing here is about it.
    expect(everything(lead({ hp: 0 })).size).toBeGreaterThan(5);
  });

  it("has more to say when it is shiny, carries something, is strong, or by its kind", () => {
    const plain = everything(lead()).size;
    expect(everything(lead({ shiny: true })).get("Pip's coat is glittering in the light!")).toBe("sparkle");
    expect(everything(lead({ item: "Oran Berry" })).has("Pip is carrying an Oran Berry.")).toBe(true);
    expect(everything(lead({ level: 60 })).get("Pip looks strong and proud.")).toBe("bang");
    expect(everything(lead({ types: ["Fire"] })).has("Pip gives off a gentle warmth.")).toBe(true);
    expect(everything(lead({ shiny: true, item: "Leftovers", level: 70 })).size).toBeGreaterThan(plain);
  });

  it("depends on the time of day", () => {
    expect(everything(lead(), "self", 23).get("Pip yawns.")).toBe("sleep");
    expect(everything(lead(), "self", 7).get("Pip is full of energy this morning!")).toBe("bang");
    expect(everything(lead(), "self", 14).has("Pip yawns.")).toBe(false);
  });

  it("speaks of the partner's Pokémon as theirs, and never as fond of the player", () => {
    const lines = [...everything(lead({ name: "Mew" }), "partner").keys()];
    expect(lines).toContain("Jeff's Mew seems happy to see you.");
    expect(lines.some((line) => /nuzzles|looking up at you/.test(line))).toBe(false);
    expect(lines.every((line) => line.includes("Jeff"))).toBe(true);
  });

  it("is always one line that fits the game's box", () => {
    for (let v = 0; v < 200; v++) for (const hour of [3, 8, 12, 19]) {
      const t = talkTo(lead({ name: "Wormadam", shiny: true, item: "Quick Claw", level: 70, types: ["Bug"] }), "partner", "Jeffrey", v, hour);
      expect(t.lines).toHaveLength(1);
      expect(t.lines[0].length).toBeLessThan(60);
    }
  });
});
