import { describe, expect, it } from "vitest";
import type { OwnedMon, TradeOffer, TradeTerms } from "./protocol";
import { TradeController, type TradeSession } from "./tradeController";

const mon = (key: string): OwnedMon => ({ key, spot: { kind: "party", slot: 1 }, hex: "ab".repeat(136) });
const offer: TradeOffer = { spot: { kind: "party", slot: 1 }, hex: "ab".repeat(136), party: "ab".repeat(236), trainer: "0a".repeat(32), key: "k1", species: 393, egg: false };

function fake() {
  const said: Record<string, unknown>[] = [];
  const calls: string[] = [];
  const session: TradeSession = {
    tradeList: async () => ({ idle: true, mons: [mon("k1")] }),
    tradeSay: (step) => { said.push(step); },
    tradeCheck: async (terms: TradeTerms) => { calls.push(`check ${terms.incoming.slice(0, 2)}`); return { ok: true, why: "" }; },
    tradeApply: async () => { calls.push("apply"); return { ok: true, why: "", gave: "k1", got: "k2" }; },
    tradeRollback: async () => { calls.push("rollback"); return true; },
    tradeRelease: () => { calls.push("release"); },
    tradeScene: async () => { calls.push("scene"); return { ok: true, why: "" }; },
    tradeSave: async () => { calls.push("save"); return { ok: true, why: "" }; },
  };
  return { session, said, calls };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("TradeController", () => {
  it("offers, shows the other player's offer, confirms the pair it saw", async () => {
    const { session, said } = fake();
    const trade = new TradeController(session);
    await trade.refresh();
    expect(trade.snapshot()).toMatchObject({ idle: true, owned: [{ key: "k1" }] });
    trade.offer(offer);
    expect(said[0]).toEqual({ what: "offer", mon: offer.hex, party: offer.party, trainer: offer.trainer });
    trade.handle({ what: "mine", id: 3, summary: { nickname: "Pip" } });
    trade.handle({ what: "offered", id: 4, mon: "cd".repeat(136), summary: { nickname: "Mew" } });
    expect(trade.snapshot()).toMatchObject({ mine: { id: 3 }, theirs: { id: 4 }, iConfirmed: false });
    trade.confirm();
    expect(said[1]).toEqual({ what: "confirm", mine: 3, theirs: 4 });
    trade.handle({ what: "confirmed", by: "you" });
    trade.handle({ what: "confirmed", by: "them" });
    expect(trade.snapshot()).toMatchObject({ iConfirmed: true, theyConfirmed: true });
  });

  it("a changed offer takes both confirmations back", () => {
    const { session } = fake();
    const trade = new TradeController(session);
    trade.handle({ what: "mine", id: 1, summary: {} });
    trade.handle({ what: "offered", id: 2, summary: {} });
    trade.handle({ what: "confirmed", by: "you" });
    trade.handle({ what: "offered", id: 5, summary: {} });
    expect(trade.snapshot()).toMatchObject({ theirs: { id: 5 }, iConfirmed: false, theyConfirmed: false });
  });

  it("when the server says prepare it has the game check, with the other's bytes, and answers; commit writes and answers; complete ends it", async () => {
    const { session, said, calls } = fake();
    const trade = new TradeController(session);
    trade.offer(offer);
    said.length = 0;
    trade.handle({ type: "trade", what: "prepare", trade: 7, give: 3, get: "cd".repeat(236), trainer: "0b".repeat(32) });
    await settle();
    expect(calls).toEqual(["check cd"]);
    expect(said).toEqual([{ what: "ready", trade: 7, ok: true, why: "" }]);
    trade.handle({ what: "commit", trade: 7 });
    await settle();
    expect(calls).toEqual(["check cd", "apply"]);
    expect(said[1]).toEqual({ what: "done", trade: 7, ok: true, why: "" });
    trade.handle({ what: "complete", trade: 7, gave: { nickname: "Pip" }, got: { nickname: "Mew" } });
    await settle();
    await settle();
    // The game saves at once, then plays the trade; nothing changed in it, so that one save is all.
    expect(calls.slice(-3)).toEqual(["release", "save", "scene"]);
    expect(trade.snapshot()).toMatchObject({ stage: "done", mine: null, theirs: null });
    expect(trade.snapshot().note).toContain("The game was saved");
  });

  it("says why it could not take the trade, and a failure leaves the offers to try again", async () => {
    const { session, said } = fake();
    session.tradeCheck = async () => ({ ok: false, why: "the boxes are full" });
    const trade = new TradeController(session);
    trade.offer(offer);
    said.length = 0;
    trade.handle({ what: "prepare", trade: 2, give: 1, get: "cd".repeat(136) });
    await settle();
    expect(said).toEqual([{ what: "ready", trade: 2, ok: false, why: "the boxes are full" }]);
    trade.handle({ what: "failed", why: "Your game could not take the trade: the boxes are full" });
    expect(trade.snapshot()).toMatchObject({ stage: "choosing", note: expect.stringContaining("boxes are full") });
  });

  it("saves again when the Pokémon came out of the trade changed (it evolved)", async () => {
    const { session, calls } = fake();
    session.tradeScene = async () => { calls.push("scene"); return { ok: true, why: "", changed: true }; };
    const trade = new TradeController(session);
    trade.handle({ what: "complete", trade: 1, gave: { nickname: "Pip" }, got: { nickname: "Kadabra" } });
    for (let i = 0; i < 4; i++) await settle();
    expect(calls.slice(-3)).toEqual(["save", "scene", "save"]);
    expect(trade.snapshot().stage).toBe("done");
  });

  it("asks the player to save when the game could not", async () => {
    const { session } = fake();
    session.tradeSave = async () => ({ ok: false, why: "no" });
    const trade = new TradeController(session);
    trade.handle({ what: "complete", trade: 1, gave: { nickname: "Pip" }, got: { nickname: "Mew" } });
    expect(trade.snapshot().stage).toBe("scene");
    await settle();
    await settle();
    expect(trade.snapshot().note).toContain("Save the game now");
  });

  it("rolls the game back when told to", async () => {
    const { session, calls } = fake();
    const trade = new TradeController(session);
    trade.handle({ what: "rollback", trade: 1 });
    await settle();
    expect(calls[0]).toBe("rollback");
  });
});
