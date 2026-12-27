import { describe, expect, it } from "vitest";
import { CLOSED, press, screenFor, type MenuContext, type MenuState } from "./inGameMenu";
import type { TradeView } from "./tradeController";

const view = (more: Partial<TradeView> = {}): TradeView => ({ stage: "choosing", mine: null, theirs: null, iConfirmed: false, theyConfirmed: false, note: null, owned: [], idle: true, ...more });
const context = (more: Partial<MenuContext> = {}): MenuContext => ({
  partner: "Jeff", online: true, allowed: true, canTrade: true, trade: view(), hour: 14,
  leads: { self: { name: "Pip", friendship: 250 }, partner: { name: "Mew", friendship: 70 } },
  ...more,
});
const at = (stage: MenuState["stage"], cursor = 0): MenuState => ({ stage, cursor });

describe("an offer that is an Egg", () => {
  it("is called Egg and shows no Pokémon's icon", () => {
    const egg = { key: "k", species: "Pichu", species_id: 172, nickname: "Egg", level: 1, is_egg: true };
    const screen = screenFor({ stage: "trade", cursor: 0 }, context({ trade: view({ stage: "choosing", mine: { id: 1, summary: egg }, theirs: { id: 2, summary: { ...egg, is_egg: false, nickname: "Pip", level: 5 } } }) }));
    const rows = screen && screen.kind === "message" ? screen.rows : undefined;
    expect(rows?.[0]).toMatchObject({ label: "Egg", icon: null });
    expect(rows?.[1]).toMatchObject({ label: "Pip Lv5", icon: 172 });
  });
});

describe("talking to a Pokémon that follows", () => {
  it("shows what it says and the bubble over its head in the game's message box, and closes on A or B", () => {
    const screen = screenFor({ stage: "talk", cursor: 3, who: "self" }, context());
    expect(screen).toMatchObject({ kind: "message", more: true, emote: "heart" });
    expect(screen && screen.kind === "message" && screen.lines[0]).toContain("Pip");
    const theirs = screenFor({ stage: "talk", cursor: 1, who: "partner" }, context());
    expect(theirs && theirs.kind === "message" && theirs.lines[0]).toContain("Jeff's Mew");
    expect(screenFor({ stage: "talk", cursor: 0, who: "partner" }, context({ leads: { self: null, partner: null } }))).toBeNull();
    for (const button of ["a", "b"] as const) expect(press({ stage: "talk", cursor: 0, who: "self" }, button, context())).toMatchObject({ state: { stage: "closed" }, actions: [{ kind: "close" }] });
    expect(press({ stage: "talk", cursor: 0, who: "self" }, "down", context()).state.stage).toBe("talk");
  });

  it("is a different thing for a different variant", () => {
    const said = new Set<string>();
    for (let variant = 0; variant < 40; variant++) {
      const screen = screenFor({ stage: "talk", cursor: variant, who: "self" }, context());
      if (screen && screen.kind === "message") said.add(screen.lines[0]);
    }
    expect(said.size).toBeGreaterThan(4);
  });
});

describe("the menu inside the game", () => {
  it("is nothing while closed, and the partner's menu when opened", () => {
    expect(screenFor(CLOSED, context())).toBeNull();
    const screen = screenFor(at("interact"), context());
    expect(screen).toMatchObject({ kind: "menu", cursor: 0, prompt: ["What would you like to do with Jeff?"] });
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
    expect(press(at("look", 0), "b", context())).toMatchObject({ state: { stage: "interact", cursor: 1 }, actions: [{ kind: "lookStop" }] });
  });

  it("opens the game's party screen to choose, asks what to do with the one picked, and shows both sides of the trade", () => {
    const opened = press(at("interact", 0), "a", context());
    expect(opened).toMatchObject({ state: { stage: "choosing" }, actions: [{ kind: "refresh" }, { kind: "choose" }] });
    // The game's own screen is up: nothing of ours over it.
    expect(screenFor(at("choosing"), context())).toBeNull();
    const ask: MenuState = { stage: "ask", cursor: 0, place: 2, name: "PIP" };
    expect(screenFor(ask, context())).toMatchObject({ kind: "menu", prompt: ["What will you do with PIP?"], items: [{ label: "SUMMARY" }, { label: "TRADE" }, { label: "CANCEL" }] });
    expect(press(ask, "a", context()).actions).toEqual([{ kind: "answer", choice: "summary", place: 2 }]);
    expect(press({ ...ask, cursor: 1 }, "a", context()).actions).toEqual([{ kind: "answer", choice: "trade", place: 2 }]);
    expect(press(ask, "b", context())).toMatchObject({ state: { stage: "choosing" }, actions: [{ kind: "answer", choice: "cancel", place: 2 }] });
    const both = context({ trade: view({ mine: { id: 1, summary: { nickname: "Rattata", level: 3 } }, theirs: { id: 2, summary: { nickname: "Mew", level: 5 } } }) });
    const screen = screenFor(at("trade", 0), both);
    expect(screen).toMatchObject({ kind: "message", choices: ["AGREE", "SUMMARY", "CHANGE", "CANCEL"] });
    // The two Pokémon are rows above the dialog box, the box says only where the trade has got to.
    expect(screen && screen.kind === "message" && screen.rows).toMatchObject([{ label: "Rattata Lv3", sub: "You give" }, { label: "Mew Lv5", sub: "Jeff gives" }]);
    expect(screen && screen.kind === "message" && screen.lines).toEqual(["Both of you must agree."]);
    expect(press(at("trade", 0), "a", both).actions).toEqual([{ kind: "confirm" }]);
    // Their offer in the game's own summary screen; changing goes back to the party screen.
    expect(press(at("trade", 1), "a", both)).toMatchObject({ state: { stage: "showing" }, actions: [{ kind: "show" }] });
    expect(press(at("trade", 2), "a", both)).toMatchObject({ state: { stage: "choosing" }, actions: [{ kind: "withdraw" }, { kind: "choose" }] });
    expect(press(at("trade", 3), "a", both)).toMatchObject({ state: { stage: "interact" }, actions: [{ kind: "withdraw" }] });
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
    expect(screenFor(at("trade"), done)).toMatchObject({ choices: ["OK"], rows: undefined });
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

describe("what the dialog box says on the trade screen", () => {
  const line = (more: Partial<TradeView>) => {
    const screen = screenFor(at("trade"), context({ trade: view(more) }));
    return screen && screen.kind === "message" ? screen.lines : null;
  };
  it("is one short line about where the trade has got to, never more than the game's box holds", () => {
    expect(line({})).toEqual(["Jeff has offered. Choose yours."]);
    expect(line({ mine: { id: 1, summary: {} } })).toEqual(["Waiting for Jeff to choose."]);
    expect(line({ mine: { id: 1, summary: {} }, theirs: { id: 2, summary: {} } })).toEqual(["Both of you must agree."]);
    expect(line({ mine: { id: 1, summary: {} }, theirs: { id: 2, summary: {} }, theyConfirmed: true })).toEqual(["Jeff agreed. Do you?"]);
    expect(line({ mine: { id: 1, summary: {} }, theirs: { id: 2, summary: {} }, iConfirmed: true })).toEqual(["You agreed. Waiting for Jeff."]);
    expect(line({ stage: "working" })).toEqual(["Trading..."]);
    expect(line({ idle: false })).toEqual(["Stand still in the game to trade."]);
    expect(line({ note: "The boxes are full." })).toEqual(["The boxes are full."]);
  });

  it("shows an empty side as not chosen yet, and the icon of a chosen one", () => {
    const screen = screenFor(at("trade"), context({ trade: view({ mine: { id: 1, summary: { nickname: "Pip", level: 9, species_id: 393 } } }) }));
    expect(screen && screen.kind === "message" && screen.rows).toMatchObject([{ label: "Pip Lv9", icon: 393 }, { label: "Not chosen yet", sub: "Jeff gives", dim: true }]);
  });
});

describe("looking at the partner's party", () => {
  it("asks for it when PARTY is chosen, which the partner being away rules out", () => {
    expect(press(at("interact", 1), "a", context())).toMatchObject({ state: { stage: "look" }, actions: [{ kind: "look" }] });
    const away = press(at("interact", 1), "a", context({ online: false }));
    expect(away.state.stage).toBe("interact");
    expect(away.actions).toEqual([]);
  });

  it("waits with a line in the game's message box, then says why it could not and goes back to the choices", () => {
    expect(screenFor(at("look"), context())).toMatchObject({ kind: "message", lines: ["Asking Jeff to show their POKéMON..."], choices: [] });
    const failed: MenuState = { stage: "look", cursor: 0, note: "Jeff's game did not answer." };
    expect(screenFor(failed, context())).toMatchObject({ kind: "message", lines: ["Jeff's game did not answer."], choices: ["OK"] });
    for (const button of ["a", "b"] as const) expect(press(failed, button, context())).toMatchObject({ state: { stage: "interact", cursor: 1 }, actions: [] });
    // While it waits, only B does anything (and takes the question back).
    expect(press(at("look"), "a", context()).actions).toEqual([]);
    expect(press(at("look"), "down", context()).state.stage).toBe("look");
  });
});
