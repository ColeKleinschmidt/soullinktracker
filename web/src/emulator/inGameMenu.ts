// What the menu inside the game says and does when its buttons are pressed (meeting the partner, trading). Pure: given where the menu is and what the page knows, `screenFor` is
// what the game's worker draws (ui.ts), and `press` is where a button takes it and what to ask the trade to do. The worker draws and reports buttons; this decides.
import type { TradeView } from "./tradeController";
import type { BattleView } from "./battleController";
import { talkTo, type Lead, type Talk } from "./followerTalk";
import type { UiButton, UiRow, UiScreen } from "./ui";

export type { Lead } from "./followerTalk";

/** "choosing" and "showing": one of the game's own screens is up (the player's party to choose from, the other's offered Pokémon) and the menu shows nothing; "ask": what to do with the
 *  Pokémon the player pressed A on in their party. "from": where the Pokémon to offer is (the party or a PC box); "boxes", "boxmons" and "askbox": choosing it from a box (the list of boxes,
 *  the Pokémon in one, what to do with the one chosen); "boxlook": the game's own summary screen is up for it. */
export type Stage = "closed" | "interact" | "look" | "choosing" | "ask" | "showing" | "trade" | "talk" | "from" | "boxes" | "boxmons" | "askbox" | "boxlook" | "battle";

export interface MenuState {
  stage: Stage;
  /** Which row or choice the cursor is on in the screen shown (for "talk": which of the things the Pokémon may do it shows). */
  cursor: number;
  /** For "talk": whose Pokémon it is, and what it does (picked when the player spoke to it, so the screen shows the same thing each time it is made). */
  who?: "self" | "partner";
  said?: Talk;
  /** For "look": what went wrong (the partner is away, their game did not answer...); absent while the partner is being asked. */
  note?: string;
  /** For "ask": the party place the player pressed A on, and its Pokémon's name. */
  place?: number;
  name?: string;
  /** For "boxmons", "askbox" and "boxlook": the box (from 0) and, for the last two, the place in it of the Pokémon. */
  box?: number;
  slot?: number;
}

/** A Pokémon in one of the player's PC boxes, as the menu lists it. */
export interface BoxedMon {
  /** The box, from 0, and the place in it, from 0. */
  box: number;
  slot: number;
  species: number;
  name: string;
  level: number | null;
  egg: boolean;
}

export interface ShownMon {
  name: string;
  level: number;
  species: number;
  /** Where it is: "Party", "Box 3"... */
  place: string;
  hp?: number | null;
  maxHp?: number | null;
}

export interface MenuContext {
  partner: string;
  /** The partner is in the game now. */
  online: boolean;
  /** The run's rules let the two of them trade. */
  allowed: boolean;
  /** There is a game to trade from. */
  canTrade: boolean;
  trade: TradeView;
  /** The Pokémon that follow the player and the partner. */
  leads: { self: Lead | null; partner: Lead | null };
  /** The hour of the day on the player's clock (0 to 23): what a Pokémon says depends on it. */
  hour: number;
  /** What is in the player's PC boxes (a game with none: nothing). */
  boxed?: readonly BoxedMon[];
  /** Battling the partner: how the challenge stands, and whether the run's rules let the two battle (and there is a game to battle from). Absent: no battles. */
  battle?: BattleView;
  battlesOn?: boolean;
}

export type Action =
  | { kind: "refresh" }
  /** Open the player's party screen to choose what to offer; say what was decided about a Pokémon there; show the other's offer in the game's summary screen. */
  | { kind: "choose" }
  | { kind: "answer"; choice: "summary" | "trade" | "cancel"; place: number }
  | { kind: "show" }
  /** Make the Pokémon in this place in a box whole, as the game does when it is taken out, to show in the game's summary screen or to offer. */
  | { kind: "boxOffer"; box: number; slot: number; then: "summary" | "trade" }
  | { kind: "confirm" }
  | { kind: "withdraw" }
  | { kind: "close" }
  | { kind: "look" }
  | { kind: "lookStop" }
  /** Challenge the partner to a battle; take their challenge; refuse it; take one's own back; the player has read a note about it. */
  | { kind: "challenge" }
  | { kind: "accept" }
  | { kind: "decline" }
  | { kind: "cancelBattle" }
  | { kind: "battleOk" };

export const CLOSED: MenuState = { stage: "closed", cursor: 0 };

const describe = (mon: { nickname?: unknown; species?: unknown; level?: unknown; is_egg?: unknown }) =>
  mon.is_egg ? "Egg" : `${String(mon.nickname ?? mon.species ?? "?")} Lv${String(mon.level ?? "?")}`;

/** The choices of the trade screen now, which depend on how far it has got. */
export function tradeChoices(trade: TradeView): string[] {
  if (trade.stage === "done") return ["OK"];
  if (trade.stage === "working" || trade.stage === "scene") return [];
  if (trade.iConfirmed) return ["TAKE BACK"];
  if (trade.mine && trade.theirs) return ["AGREE", "SUMMARY", "CHANGE", "CANCEL"];
  if (trade.theirs) return ["CHOOSE", "SUMMARY", "CANCEL"];
  return ["CHANGE", "CANCEL"];
}

/** What the dialog box says on the trade screen (two lines at most; the game's own box holds no more): where the trade has got to. */
export function tradeLines(trade: TradeView, partner: string): string[] {
  if (trade.stage === "done") {
    const note = trade.note ?? "Traded.";
    // The game saves after a trade by itself; when it could not, the player is asked to.
    const saved = / ?The game was saved\.$/;
    return saved.test(note) ? [note.replace(saved, ""), "The game was saved."] : [note.replace(/ ?Save the game now so it is kept\.$/, ""), "Save the game now so it is kept."];
  }
  if (trade.stage === "working") return ["Trading..."];
  if (!trade.idle) return ["Stand still in the game to trade."];
  if (trade.note) return [trade.note];
  if (trade.iConfirmed) return [trade.theyConfirmed ? "Both of you agreed." : `You agreed. Waiting for ${partner}.`];
  if (trade.theyConfirmed) return [`${partner} agreed. Do you?`];
  if (trade.mine && trade.theirs) return ["Both of you must agree."];
  return [trade.mine ? `Waiting for ${partner} to choose.` : `${partner} has offered. Choose yours.`];
}

/** The choices of the battle screen now, which depend on how the challenge stands. */
export function battleChoices(battle: BattleView): string[] {
  if (battle.busy) return [];
  if (battle.stage === "asked") return ["ACCEPT", "DECLINE"];
  if (battle.stage === "asking") return ["CANCEL"];
  return battle.note ? ["OK"] : [];
}

/** What the dialog box says on the battle screen. */
export function battleLines(battle: BattleView, partner: string): string[] {
  const note = battle.note?.replace("{partner}", partner);
  if (battle.busy) return [battle.stage === "asked" ? "Getting ready..." : `Asking ${partner} to battle...`];
  if (battle.stage === "asked") return note ? [note] : [`${partner} wants to battle!`];
  if (battle.stage === "asking") return [`Waiting for ${partner} to answer...`];
  return [note ?? "..."];
}

/** The icon of an offered Pokémon: none for an Egg (what is inside is not shown). */
const speciesOf = (mon: Record<string, unknown>) => (typeof mon.species_id === "number" && !mon.is_egg ? mon.species_id : null);

/** The two Pokémon in the trade, one row each, for the panel above the dialog box. */
export function tradeRows(trade: TradeView, partner: string): UiRow[] {
  const side = (offer: TradeView["mine"], whose: string, empty: string): UiRow =>
    offer ? { label: describe(offer.summary), sub: "place" in offer && offer.place ? `${whose} (${offer.place})` : whose, icon: speciesOf(offer.summary) } : { label: empty, sub: whose, dim: true };
  return [side(trade.mine, "You give", "Not chosen yet"), side(trade.theirs, `${partner} gives`, "Not chosen yet")];
}

/** The boxes that hold a Pokémon, in order. */
const boxesWithMons = (ctx: MenuContext): number[] => [...new Set((ctx.boxed ?? []).map((one) => one.box))].sort((a, b) => a - b);
/** The Pokémon in a box, in the order of their places. */
const inBox = (ctx: MenuContext, box: number): BoxedMon[] => (ctx.boxed ?? []).filter((one) => one.box === box).sort((a, b) => a.slot - b.slot);
const boxName = (box: number) => `BOX ${box + 1}`;

/** Where to take the Pokémon to offer from. */
export function fromItems(ctx: MenuContext): { label: string; enabled: boolean }[] {
  return [
    { label: "PARTY", enabled: true },
    { label: "BOXES", enabled: (ctx.boxed ?? []).length > 0 },
    { label: "CANCEL", enabled: true },
  ];
}

export function interactItems(ctx: MenuContext): { label: string; enabled: boolean }[] {
  const tradeOn = ctx.allowed && ctx.online && ctx.canTrade;
  return [
    { label: ctx.trade.theirs && !ctx.trade.mine ? "TRADE !" : "TRADE", enabled: tradeOn },
    // Their party is shown by the game's own Pokémon screens, which needs their game (it answers when asked) and the line to it.
    { label: "PARTY", enabled: ctx.online },
    { label: ctx.battle?.stage === "asked" ? "BATTLE !" : "BATTLE", enabled: !!ctx.battlesOn && ctx.online },
    { label: "CANCEL", enabled: true },
  ];
}

/** What the game should show for a place in the menu (null: nothing). */
export function screenFor(state: MenuState, ctx: MenuContext): UiScreen | null {
  switch (state.stage) {
    case "closed": return null;
    case "interact": return { kind: "menu", items: interactItems(ctx), cursor: state.cursor, prompt: [ctx.online ? `What would you like to do with ${ctx.partner}?` : `${ctx.partner} is not in the game right now.`] };
    // Waiting for the partner's game to show its party (then the game's own screens open and this goes away), or why that could not be done.
    case "look": return { kind: "message", lines: state.note ? [state.note] : [`Asking ${ctx.partner} to show their POKéMON...`], choices: state.note ? ["OK"] : [], cursor: 0 };
    // The game's own screen is up: nothing of ours over it, until the player presses A on a Pokémon there.
    case "choosing": case "showing": return null;
    // Over the party screen: low, where the game puts its own menu there.
    case "ask": return { kind: "menu", low: true, items: ASK.map((label) => ({ label, enabled: true })), cursor: state.cursor, prompt: [`What will you do with ${state.name ?? "this POKéMON"}?`] };
    case "from": return { kind: "menu", items: fromItems(ctx), cursor: state.cursor, prompt: ["Where is the POKéMON you will trade?"] };
    case "boxes": {
      const rows: UiRow[] = boxesWithMons(ctx).map((box) => {
        const here = inBox(ctx, box);
        return { label: boxName(box), sub: `${here.length} POKéMON`, icon: here.find((one) => !one.egg)?.species ?? null };
      });
      return { kind: "list", rows, cursor: state.cursor, empty: "Nothing is kept in your boxes.", prompt: ["Choose a box."] };
    }
    case "boxmons": {
      const rows: UiRow[] = inBox(ctx, state.box ?? 0).map((one) => (one.egg ? { label: "Egg", icon: null } : { label: one.name, sub: one.level === null ? undefined : `Lv${one.level}`, icon: one.species }));
      return { kind: "list", rows, cursor: state.cursor, empty: "Nothing is kept in this box.", prompt: [`${boxName(state.box ?? 0)}. Choose a POKéMON.`] };
    }
    case "askbox": return { kind: "menu", items: ASK.map((label) => ({ label, enabled: true })), cursor: state.cursor, prompt: [`What will you do with ${state.name ?? "this POKéMON"}?`] };
    // The game's own summary screen is up for a Pokémon of a box.
    case "boxlook": return null;
    // The challenge is out or has come; once the battle is set up or played the screen is the game's.
    case "battle": {
      const battle = ctx.battle;
      if (!battle || battle.stage === "starting" || battle.stage === "playing") return null;
      return { kind: "message", lines: battleLines(battle, ctx.partner), choices: battleChoices(battle), cursor: state.cursor };
    }
    // While the game plays the trade (and saves) the screen is the game's.
    case "trade": return ctx.trade.stage === "scene" ? null : { kind: "message", rows: ctx.trade.stage === "done" ? undefined : tradeRows(ctx.trade, ctx.partner), lines: tradeLines(ctx.trade, ctx.partner), choices: tradeChoices(ctx.trade), cursor: state.cursor };
    case "talk": {
      const lead = state.who ? ctx.leads[state.who] : null;
      if (!lead || !state.who) return null;
      const said = state.said ?? talkTo(lead, state.who, ctx.partner, state.cursor, ctx.hour);
      // Printed a letter at a time, as the game prints its own words, and nothing closes it until they are all out.
      return { kind: "message", more: true, lines: said.lines, emote: said.emote, typed: true };
    }
  }
}

/** What can be done with a Pokémon of one's own party in the middle of a trade, as the game offers it. */
const ASK = ["SUMMARY", "TRADE", "CANCEL"] as const;

const clamp = (value: number, count: number) => Math.max(0, Math.min(Math.max(0, count - 1), value));

/** A button pressed in the menu: where it goes, and what to ask for. */
export function press(state: MenuState, button: UiButton, ctx: MenuContext): { state: MenuState; actions: Action[] } {
  const stay = { state, actions: [] as Action[] };
  const move = (count: number) => {
    if (button === "up") return { state: { ...state, cursor: clamp(state.cursor - 1, count) }, actions: [] as Action[] };
    if (button === "down") return { state: { ...state, cursor: clamp(state.cursor + 1, count) }, actions: [] as Action[] };
    return null;
  };
  const go = (stage: Stage, cursor = 0, actions: Action[] = []) => ({ state: { stage, cursor }, actions });
  switch (state.stage) {
    case "closed": return stay;
    case "talk": return button === "a" || button === "b" ? go("closed", 0, [{ kind: "close" }]) : stay;
    case "interact": {
      const items = interactItems(ctx);
      const moved = move(items.length);
      if (moved) return moved;
      if (button === "b") return go("closed", 0, [{ kind: "close" }]);
      if (button !== "a") return stay;
      const item = items[state.cursor];
      if (!item?.enabled) return stay;
      if (state.cursor === 0) {
        // Something is already on the table (from either side): the trade screen. Otherwise the party screen, to choose what to give.
        return ctx.trade.mine || ctx.trade.theirs ? go("trade", 0, [{ kind: "refresh" }]) : go("from", 0, [{ kind: "refresh" }]);
      }
      if (state.cursor === 1) return go("look", 0, [{ kind: "look" }]);
      // Their challenge waits for an answer (the entry says so): the answer. Otherwise the player's own challenge goes up.
      if (state.cursor === 2) return go("battle", 0, ctx.battle?.stage === "asked" ? [] : [{ kind: "challenge" }]);
      return go("closed", 0, [{ kind: "close" }]);
    }
    case "look": {
      // Waiting: B takes back the question. After a failure: A or B go back to the choices.
      if (state.note) return button === "a" || button === "b" ? go("interact", 1) : stay;
      return button === "b" ? go("interact", 1, [{ kind: "lookStop" }]) : stay;
    }
    case "choosing": case "showing": case "boxlook": return stay;
    case "battle": {
      const battle = ctx.battle;
      if (!battle || battle.stage === "starting" || battle.stage === "playing") return stay;
      const choices = battleChoices(battle);
      const moved = move(choices.length);
      if (moved) return moved;
      if (button === "b") {
        // Back to the choices: a challenge of the player's own is taken back by it, one that came is left to be answered later (the entry says it is waiting).
        if (battle.busy) return stay;
        return go("interact", 2, battle.stage === "asking" ? [{ kind: "cancelBattle" }] : battle.note ? [{ kind: "battleOk" }] : []);
      }
      if (button !== "a") return stay;
      const choice = choices[state.cursor];
      if (choice === "ACCEPT") return { state: { ...state, cursor: 0 }, actions: [{ kind: "accept" }] };
      if (choice === "DECLINE") return go("interact", 2, [{ kind: "decline" }]);
      if (choice === "CANCEL") return go("interact", 2, [{ kind: "cancelBattle" }]);
      if (choice === "OK") return go("interact", 2, [{ kind: "battleOk" }]);
      return stay;
    }
    case "from": {
      const items = fromItems(ctx);
      const moved = move(items.length);
      if (moved) return moved;
      const back = () => (ctx.trade.mine || ctx.trade.theirs ? go("trade", 0) : go("interact", 0));
      if (button === "b") return back();
      if (button !== "a") return stay;
      if (!items[state.cursor]?.enabled) return stay;
      if (state.cursor === 0) return go("choosing", 0, [{ kind: "choose" }]);
      if (state.cursor === 1) return go("boxes", 0, [{ kind: "refresh" }]);
      return back();
    }
    case "boxes": {
      const boxes = boxesWithMons(ctx);
      const moved = move(boxes.length);
      if (moved) return moved;
      if (button === "b") return go("from", 1);
      if (button !== "a" || !boxes.length) return stay;
      return { state: { stage: "boxmons", cursor: 0, box: boxes[Math.min(state.cursor, boxes.length - 1)] }, actions: [] };
    }
    case "boxmons": {
      const box = state.box ?? 0;
      const here = inBox(ctx, box);
      const boxes = boxesWithMons(ctx);
      const moved = move(here.length);
      if (moved) return moved;
      if (button === "b") return { state: { stage: "boxes", cursor: Math.max(0, boxes.indexOf(box)) }, actions: [] };
      // Left and right go to the box before and the box after, as in the game's own PC.
      if (button === "left" || button === "right") {
        const now = boxes.indexOf(box);
        const next = boxes[(Math.max(0, now) + boxes.length + (button === "left" ? -1 : 1)) % boxes.length];
        return boxes.length > 1 ? { state: { stage: "boxmons", cursor: 0, box: next }, actions: [] } : stay;
      }
      const one = here[Math.min(state.cursor, here.length - 1)];
      if (button !== "a" || !one) return stay;
      return { state: { stage: "askbox", cursor: 0, box, slot: one.slot, name: one.egg ? "the Egg" : one.name }, actions: [] };
    }
    case "askbox": {
      const moved = move(ASK.length);
      if (moved) return moved;
      const box = state.box ?? 0;
      const slot = state.slot ?? 0;
      const backToTheBox = () => ({ state: { stage: "boxmons" as const, cursor: Math.max(0, inBox(ctx, box).findIndex((one) => one.slot === slot)), box }, actions: [] as Action[] });
      if (button === "b") return backToTheBox();
      if (button !== "a") return stay;
      if (state.cursor === 0) return { state: { stage: "boxlook", cursor: 0, box, slot, name: state.name }, actions: [{ kind: "boxOffer", box, slot, then: "summary" }] };
      if (state.cursor === 1) return { state: { stage: "trade", cursor: 0 }, actions: [{ kind: "boxOffer", box, slot, then: "trade" }] };
      return backToTheBox();
    }
    case "ask": {
      const moved = move(ASK.length);
      if (moved) return moved;
      const place = state.place ?? 0;
      const answer = (choice: "summary" | "trade" | "cancel") => go("choosing", 0, [{ kind: "answer", choice, place }]);
      if (button === "b") return answer("cancel");
      return button === "a" ? answer(state.cursor === 0 ? "summary" : state.cursor === 1 ? "trade" : "cancel") : stay;
    }
    case "trade": {
      const choices = tradeChoices(ctx.trade);
      const moved = move(choices.length);
      if (moved) return moved;
      if (ctx.trade.stage === "working" || ctx.trade.stage === "scene") return stay;
      if (button === "b") {
        if (ctx.trade.stage === "done") return go("closed", 0, [{ kind: "close" }]);
        return go("interact", 0, [{ kind: "withdraw" }]);
      }
      if (button !== "a") return stay;
      const choice = choices[state.cursor];
      if (choice === "AGREE") return { state, actions: [{ kind: "confirm" }] };
      if (choice === "TAKE BACK") return { state: { ...state, cursor: 0 }, actions: [{ kind: "withdraw" }] };
      if (choice === "CHANGE") return go("from", 0, [{ kind: "withdraw" }, { kind: "refresh" }]);
      if (choice === "CHOOSE") return go("from", 0, [{ kind: "refresh" }]);
      if (choice === "SUMMARY") return go("showing", state.cursor, [{ kind: "show" }]);
      if (choice === "CANCEL") return go("interact", 0, [{ kind: "withdraw" }]);
      if (choice === "OK") return go("closed", 0, [{ kind: "close" }]);
      return stay;
    }
  }
}
