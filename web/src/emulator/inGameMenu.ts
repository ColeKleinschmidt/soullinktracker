// What the menu inside the game says and does when its buttons are pressed (meeting the partner, trading). Pure: given where the menu is and what the page knows, `screenFor` is
// what the game's worker draws (ui.ts), and `press` is where a button takes it and what to ask the trade to do. The worker draws and reports buttons; this decides.
import type { TradeView } from "./tradeController";
import { talkTo, type Lead } from "./followerTalk";
import type { UiButton, UiRow, UiScreen } from "./ui";

export type { Lead } from "./followerTalk";

export type Stage = "closed" | "interact" | "look" | "pick" | "trade" | "talk";

export interface MenuState {
  stage: Stage;
  /** Which row or choice the cursor is on in the screen shown (for "talk": which of the things the Pokémon may do it shows). */
  cursor: number;
  /** For "talk": whose Pokémon it is. */
  who?: "self" | "partner";
  /** For "look": what went wrong (the partner is away, their game did not answer...); absent while the partner is being asked. */
  note?: string;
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
  /** What the player has that can be offered, with the key the trade knows each by. */
  owned: (ShownMon & { key: string })[];
  trade: TradeView;
  /** The Pokémon that follow the player and the partner. */
  leads: { self: Lead | null; partner: Lead | null };
  /** The hour of the day on the player's clock (0 to 23): what a Pokémon says depends on it. */
  hour: number;
}

export type Action = { kind: "refresh" } | { kind: "offer"; key: string } | { kind: "confirm" } | { kind: "withdraw" } | { kind: "close" } | { kind: "look" } | { kind: "lookStop" };

export const CLOSED: MenuState = { stage: "closed", cursor: 0 };

const describe = (mon: { nickname?: unknown; species?: unknown; level?: unknown }) => `${String(mon.nickname ?? mon.species ?? "?")} Lv${String(mon.level ?? "?")}`;

/** The choices of the trade screen now, which depend on how far it has got. */
export function tradeChoices(trade: TradeView): string[] {
  if (trade.stage === "done") return ["OK"];
  if (trade.stage === "working") return [];
  if (trade.iConfirmed) return ["TAKE BACK"];
  if (trade.mine && trade.theirs) return ["AGREE", "CHANGE", "CANCEL"];
  return ["CHANGE", "CANCEL"];
}

/** What the dialog box says on the trade screen (two lines at most; the game's own box holds no more): where the trade has got to. */
export function tradeLines(trade: TradeView, partner: string): string[] {
  if (trade.stage === "done") return [(trade.note ?? "Traded.").replace(/ ?Save the game now so it is kept\.$/, ""), "Save the game now so it is kept."];
  if (trade.stage === "working") return ["Trading..."];
  if (!trade.idle) return ["Stand still in the game to trade."];
  if (trade.note) return [trade.note];
  if (trade.iConfirmed) return [trade.theyConfirmed ? "Both of you agreed." : `You agreed. Waiting for ${partner}.`];
  if (trade.theyConfirmed) return [`${partner} agreed. Do you?`];
  if (trade.mine && trade.theirs) return ["Both of you must agree."];
  return [trade.mine ? `Waiting for ${partner} to choose.` : `${partner} has offered. Choose yours.`];
}

const speciesOf = (mon: Record<string, unknown>) => (typeof mon.species_id === "number" ? mon.species_id : null);

/** The two Pokémon in the trade, one row each, for the panel above the dialog box. */
export function tradeRows(trade: TradeView, partner: string): UiRow[] {
  const side = (offer: TradeView["mine"], whose: string, empty: string): UiRow =>
    offer ? { label: describe(offer.summary), sub: whose, icon: speciesOf(offer.summary) } : { label: empty, sub: whose, dim: true };
  return [side(trade.mine, "You give", "Not chosen yet"), side(trade.theirs, `${partner} gives`, "Not chosen yet")];
}

export function interactItems(ctx: MenuContext): { label: string; enabled: boolean }[] {
  const tradeOn = ctx.allowed && ctx.online && ctx.canTrade;
  return [
    { label: ctx.trade.theirs && !ctx.trade.mine ? "TRADE !" : "TRADE", enabled: tradeOn },
    // Their party is shown by the game's own Pokémon screens, which needs their game (it answers when asked) and the line to it.
    { label: "PARTY", enabled: ctx.online },
    { label: "CANCEL", enabled: true },
  ];
}

const row = (mon: ShownMon): UiRow => ({
  label: mon.name,
  sub: `Lv ${mon.level}  ${mon.place}${mon.maxHp ? `  HP ${mon.hp ?? 0}/${mon.maxHp}` : ""}`,
  icon: mon.species,
  dim: mon.maxHp ? (mon.hp ?? 0) === 0 : false,
});

/** What the game should show for a place in the menu (null: nothing). */
export function screenFor(state: MenuState, ctx: MenuContext): UiScreen | null {
  switch (state.stage) {
    case "closed": return null;
    case "interact": return { kind: "menu", items: interactItems(ctx), cursor: state.cursor, prompt: [`What would you like to do with ${ctx.partner}?`] };
    // Waiting for the partner's game to show its party (then the game's own screens open and this goes away), or why that could not be done.
    case "look": return { kind: "message", lines: state.note ? [state.note] : [`Asking ${ctx.partner} to show their POKéMON...`], choices: state.note ? ["OK"] : [], cursor: 0 };
    case "pick": return { kind: "list", rows: ctx.owned.map(row), cursor: state.cursor, empty: "Your game has not reported any POKéMON yet.", prompt: [`Which POKéMON will you offer ${ctx.partner}?`] };
    case "trade": return { kind: "message", rows: ctx.trade.stage === "done" ? undefined : tradeRows(ctx.trade, ctx.partner), lines: tradeLines(ctx.trade, ctx.partner), choices: tradeChoices(ctx.trade), cursor: state.cursor };
    case "talk": {
      const lead = state.who ? ctx.leads[state.who] : null;
      if (!lead || !state.who) return null;
      const said = talkTo(lead, state.who, ctx.partner, state.cursor, ctx.hour);
      return { kind: "message", more: true, lines: said.lines, emote: said.emote };
    }
  }
}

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
        // If the partner has already offered something, the trade screen is where it is: otherwise pick what to give.
        return ctx.trade.mine ? go("trade", 0, [{ kind: "refresh" }]) : go("pick", 0, [{ kind: "refresh" }]);
      }
      if (state.cursor === 1) return go("look", 0, [{ kind: "look" }]);
      return go("closed", 0, [{ kind: "close" }]);
    }
    case "look": {
      // Waiting: B takes back the question. After a failure: A or B go back to the choices.
      if (state.note) return button === "a" || button === "b" ? go("interact", 1) : stay;
      return button === "b" ? go("interact", 1, [{ kind: "lookStop" }]) : stay;
    }
    case "pick": {
      const moved = move(ctx.owned.length);
      if (moved) return moved;
      if (button === "b") return go("interact", 0);
      if (button === "a" && ctx.owned[state.cursor]) return go("trade", 0, [{ kind: "offer", key: ctx.owned[state.cursor].key }]);
      return stay;
    }
    case "trade": {
      const choices = tradeChoices(ctx.trade);
      const moved = move(choices.length);
      if (moved) return moved;
      if (ctx.trade.stage === "working") return stay;
      if (button === "b") {
        if (ctx.trade.stage === "done") return go("closed", 0, [{ kind: "close" }]);
        return go("interact", 0, [{ kind: "withdraw" }]);
      }
      if (button !== "a") return stay;
      const choice = choices[state.cursor];
      if (choice === "AGREE") return { state, actions: [{ kind: "confirm" }] };
      if (choice === "TAKE BACK") return { state: { ...state, cursor: 0 }, actions: [{ kind: "withdraw" }] };
      if (choice === "CHANGE") return go("pick", 0, [{ kind: "withdraw" }, { kind: "refresh" }]);
      if (choice === "CANCEL") return go("interact", 0, [{ kind: "withdraw" }]);
      if (choice === "OK") return go("closed", 0, [{ kind: "close" }]);
      return stay;
    }
  }
}
