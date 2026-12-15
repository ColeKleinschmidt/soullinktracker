import { describe, expect, it } from "vitest";
import { CLOSED, press, screenFor, type MenuContext, type MenuState } from "./inGameMenu";
import type { TradeView } from "./tradeController";

const view = (more: Partial<TradeView> = {}): TradeView => ({ stage: "choosing", mine: null, theirs: null, iConfirmed: false, theyConfirmed: false, note: null, owned: [], idle: true, ...more });
const context = (more: Partial<MenuContext> = {}): MenuContext => ({
  partner: "Jeff", online: true, allowed: true, canTrade: true, trade: view(),
  leads: { self: { name: "Pip", friendship: 250 }, partner: { name: "Mew", friendship: 70 } },
  theirParty: [{ name: "Pip", level: 9, species: 393, place: "Party", hp: 28, maxHp: 28 }],
  owned: [{ key: "a", name: "Pip", level: 9, species: 393, place: "Party" }, { key: "b", name: "Rattata", level: 3, species: 19, place: "Box 1" }],
  ...more,
});
const at = (stage: MenuState["stage"], cursor = 0): MenuState => ({ stage, cursor });

describe("talking to a Pokémon that follows", () => {
  it("says something fond of a fond Pokémon, something about the partner's of theirs, and closes on A or B", () => {
    expect(screenFor({ stage: "talk", cursor: 0, who: "self" }, context())).toMatchObject({ kind: "message", lines: ["Pip is looking up at you happily!"] });
    expect(screenFor({ stage: "talk", cursor: 2, who: "self" }, context({ leads: { self: { name: "Pip", friendship: 10 }, partner: null } }))).toMatchObject({ lines: ["Pip looks around."] });
    expect(screenFor({ stage: "talk", cursor: 1, who: "partner" }, context())).toMatchObject({ lines: ["Jeff's Mew seems happy to see you."] });
    expect(screenFor({ stage: "talk", cursor: 0, who: "partner" }, context({ leads: { self: null, partner: null } }))).toBeNull();
    for (const button of ["a", "b"] as const) expect(press({ stage: "talk", cursor: 0, who: "self" }, button, context())).toMatchObject({ state: { stage: "closed" }, actions: [{ kind: "close" }] });
    expect(press({ stage: "talk", cursor: 0, who: "self" }, "down", context()).state.stage).toBe("talk");
  });
});

describe("the menu inside the game", () => {
  it("is nothing while closed, and the partner's menu when opened", () => {
    expect(screenFor(CLOSED, context())).toBeNull();
    const screen = screenFor(at("interact"), context());
    expect(screen).toMatchObject({ kind: "menu", title: "Jeff", cursor: 0 });
    expect(screen && screen.kind === "menu" && screen.items.map((item) => item.label)).toEqual(["TRADE", "PARTY", "CANCEL"]);
  });

  it("will not start a trade when the partner is away, trading is off, or there is no game to trade from", () => {
    for (const more of [{ online: false }, { allowed: false }, { canTrade: false }]) {
      const result = press(at("interact", 0), "a", context(more));
      expect(result.state.stage).toBe("interact");
      expect(result.actions).toEqual([]);
    }
  });

  it("moves with up and down, stays on the list, and B goes back or away", () => {
    expect(press(at("interact", 0), "down", context()).state.cursor).toBe(1);
    expect(press(at("interact", 2), "down", context()).state.cursor).toBe(2);
    expect(press(at("interact", 0), "up", context()).state.cursor).toBe(0);
    expect(press(at("interact"), "b", context())).toMatchObject({ state: { stage: "closed" }, actions: [{ kind: "close" }] });
    expect(press(at("party", 0), "b", context()).state.stage).toBe("interact");
  });

  it("picks one of the player's own, offers it, and shows both sides of the trade", () => {
    const opened = press(at("interact", 0), "a", context());
    expect(opened).toMatchObject({ state: { stage: "pick" }, actions: [{ kind: "refresh" }] });
    const list = screenFor(at("pick", 1), context());
    expect(list).toMatchObject({ kind: "list", cursor: 1 });
    const offered = press(at("pick", 1), "a", context());
    expect(offered).toMatchObject({ state: { stage: "trade" }, actions: [{ kind: "offer", key: "b" }] });
    const both = context({ trade: view({ mine: { id: 1, summary: { nickname: "Rattata", level: 3 } }, theirs: { id: 2, summary: { nickname: "Mew", level: 5 } } }) });
    const screen = screenFor(at("trade", 0), both);
    expect(screen).toMatchObject({ kind: "message", choices: ["AGREE", "CHANGE", "CANCEL"] });
    expect(screen && screen.kind === "message" && screen.lines.join("|")).toContain("Jeff gives: Mew Lv5");
    expect(press(at("trade", 0), "a", both).actions).toEqual([{ kind: "confirm" }]);
    expect(press(at("trade", 1), "a", both)).toMatchObject({ state: { stage: "pick" }, actions: [{ kind: "withdraw" }, { kind: "refresh" }] });
    expect(press(at("trade", 2), "a", both)).toMatchObject({ state: { stage: "interact" }, actions: [{ kind: "withdraw" }] });
    expect(press(at("trade", 0), "b", both)).toMatchObject({ state: { stage: "interact" }, actions: [{ kind: "withdraw" }] });
  });

  it("after agreeing the only choice is to take it back; while trading, buttons do nothing; when done, OK closes", () => {
    const agreed = context({ trade: view({ mine: { id: 1, summary: {} }, theirs: { id: 2, summary: {} }, iConfirmed: true }) });
    expect(screenFor(at("trade"), agreed)).toMatchObject({ choices: ["TAKE BACK"] });
    expect(press(at("trade"), "a", agreed).actions).toEqual([{ kind: "withdraw" }]);
    const working = context({ trade: view({ stage: "working" }) });
    expect(press(at("trade"), "a", working)).toMatchObject({ actions: [] });
    expect(press(at("trade"), "b", working).actions).toEqual([]);
    const done = context({ trade: view({ stage: "done", note: "Traded: Pip for Mew." }) });
    expect(screenFor(at("trade"), done)).toMatchObject({ choices: ["OK"] });
    const noted = context({ trade: view({ stage: "done", note: "Traded: Pip for Mew. Save the game now so it is kept." }) });
    expect(screenFor(at("trade"), noted)).toMatchObject({ lines: ["Traded: Pip for Mew.", "Save the game now so it is kept."] });
    expect(press(at("trade"), "a", done)).toMatchObject({ state: { stage: "closed" }, actions: [{ kind: "close" }] });
  });

  it("goes straight to the trade screen when the player has already offered, and marks that the partner offered first", () => {
    const offered = context({ trade: view({ mine: { id: 1, summary: {} } }) });
    expect(press(at("interact", 0), "a", offered).state.stage).toBe("trade");
    const theirs = context({ trade: view({ theirs: { id: 2, summary: {} } }) });
    const screen = screenFor(at("interact"), theirs);
    expect(screen && screen.kind === "menu" && screen.items[0].label).toBe("TRADE !");
  });
});
