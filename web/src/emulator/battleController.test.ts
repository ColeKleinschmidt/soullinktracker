import { describe, expect, it, vi } from "vitest";
import { ACCEPT_WAIT_MS, BattleController, type BattleSession } from "./battleController";

function make(answer: { ok: boolean; why: string } = { ok: true, why: "" }) {
  const log: unknown[] = [];
  const session: BattleSession = {
    battleOffer: async (what, battle) => { log.push(["offer", what, battle]); return answer; },
    battleSay: (what) => { log.push(["say", what]); },
  };
  return { controller: new BattleController(session), log };
}

describe("challenging the partner", () => {
  it("goes up, and is asking once the worker has said it", async () => {
    const { controller, log } = make();
    const pending = controller.challenge();
    expect(controller.snapshot()).toMatchObject({ stage: "idle", busy: true });
    await pending;
    expect(controller.snapshot()).toMatchObject({ stage: "asking", busy: false });
    expect(log).toEqual([["offer", "challenge", undefined]]);
    controller.handle({ what: "challenging", battle: 7 });
    expect(controller.snapshot()).toMatchObject({ stage: "asking", battle: 7 });
  });

  it("is not made twice, and says why when the game could not", async () => {
    const { controller, log } = make({ ok: false, why: "The game is busy." });
    const first = controller.challenge();
    void controller.challenge();
    await first;
    expect(controller.snapshot()).toMatchObject({ stage: "idle", busy: false, note: "The game is busy." });
    expect(log.length).toBe(1);
  });

  it("is taken back with cancel, and a refusal comes as a note", async () => {
    const { controller, log } = make();
    await controller.challenge();
    controller.cancel();
    expect(controller.snapshot()).toMatchObject({ stage: "idle", battle: 0 });
    expect(log).toContainEqual(["say", "cancel"]);
    await controller.challenge();
    controller.handle({ what: "declined" });
    expect(controller.snapshot()).toMatchObject({ stage: "idle", note: "{partner} declined the battle." });
    controller.handle({ what: "challenging", battle: 9 });
    controller.handle({ what: "cancelled", why: "Your partner did not answer." });
    expect(controller.snapshot()).toMatchObject({ stage: "idle", note: "Your partner did not answer." });
    controller.acknowledge();
    expect(controller.snapshot().note).toBeNull();
  });
});

describe("the partner's challenge", () => {
  it("comes, is taken with its number, and the site's start begins the battle", async () => {
    const { controller, log } = make();
    controller.handle({ what: "challenged", battle: 5 });
    expect(controller.snapshot()).toMatchObject({ stage: "asked", battle: 5 });
    await controller.accept();
    expect(log).toEqual([["offer", "accept", 5]]);
    controller.handle({ what: "start", battle: 5, role: "guest" });
    expect(controller.snapshot()).toMatchObject({ stage: "starting", battle: 5, busy: false });
    controller.began(5);
    expect(controller.snapshot().stage).toBe("playing");
    controller.ended(5, true, "");
    expect(controller.snapshot()).toMatchObject({ stage: "idle", battle: 0, note: null });
  });

  it("is refused with decline, and stays to be answered when the site would not take the party", async () => {
    const { controller, log } = make();
    controller.handle({ what: "challenged", battle: 5 });
    await controller.accept();
    controller.handle({ what: "failed", why: "An Egg cannot battle." });
    expect(controller.snapshot()).toMatchObject({ stage: "asked", busy: false, note: "An Egg cannot battle." });
    controller.decline();
    expect(controller.snapshot()).toMatchObject({ stage: "idle" });
    expect(log).toContainEqual(["say", "decline"]);
  });

  it("stays to be answered when the game could not make the party", async () => {
    const { controller } = make({ ok: false, why: "Stand in the game with nothing open to battle." });
    controller.handle({ what: "challenged", battle: 5 });
    await controller.accept();
    expect(controller.snapshot()).toMatchObject({ stage: "asked", busy: false, note: "Stand in the game with nothing open to battle." });
  });

  it("tells the player when nothing comes of an acceptance, and why a battle was called off", async () => {
    vi.useFakeTimers();
    try {
      const { controller } = make();
      controller.handle({ what: "challenged", battle: 5 });
      await controller.accept();
      expect(controller.snapshot().busy).toBe(true);
      vi.advanceTimersByTime(ACCEPT_WAIT_MS + 1);
      expect(controller.snapshot()).toMatchObject({ stage: "asked", busy: false, note: "Your partner's game did not answer." });
      controller.began(5);
      controller.ended(5, false, "The two games did not stay the same battle.");
      expect(controller.snapshot()).toMatchObject({ stage: "idle", note: "The two games did not stay the same battle." });
    } finally {
      vi.useRealTimers();
    }
  });

  it("is over when the partner takes it back or leaves", () => {
    const { controller } = make();
    controller.handle({ what: "challenged", battle: 5 });
    controller.handle({ what: "cancelled", why: "Your partner took the challenge back." });
    expect(controller.snapshot()).toMatchObject({ stage: "idle", note: "Your partner took the challenge back." });
  });
});
