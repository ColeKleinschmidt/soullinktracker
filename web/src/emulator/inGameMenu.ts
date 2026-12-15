// What the menu inside the game says and does when its buttons are pressed (meeting the partner, trading). Pure: given where the menu is and what the page knows, `screenFor` is
// what the game's worker draws (ui.ts), and `press` is where a button takes it and what to ask the trade to do. The worker draws and reports buttons; this decides.
import type { TradeView } from "./tradeController";
import type { UiButton, UiRow, UiScreen } from "./ui";

export type Stage = "closed" | "interact" | "party" | "pick" | "trade" | "talk";

export interface MenuState {
  stage: Stage;
  /** Which row or choice the cursor is on in the screen shown (for "talk": which of the things the Pokémon may do it shows). */
  cursor: number;
  /** For "talk": whose Pokémon it is. */
  who?: "self" | "partner";
}

/** A Pokémon that follows a player, as far as what it says needs. */
export interface Lead {
  name: string;
  friendship: number | null;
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
  /** The partner's party as their game last reported it. */
  theirParty: ShownMon[];
  /** What the player has that can be offered, with the key the trade knows each by. */
  owned: (ShownMon & { key: string })[];
  trade: TradeView;
  /** The Pokémon that follow the player and the partner. */
  leads: { self: Lead | null; partner: Lead | null };
}

export type Action = { kind: "refresh" } | { kind: "offer"; key: string } | { kind: "confirm" } | { kind: "withdraw" } | { kind: "close" };

export const CLOSED: MenuState = { stage: "closed", cursor: 0 };

/** What a Pokémon that follows a player does when they talk to it: one of a few, by how fond it is of them (`variant` picks which, so tests can say). */
export function talkLines(lead: Lead, whose: "self" | "partner", partner: string, variant: number): string[] {
  const n = lead.name;
  const own = lead.friendship === null ? 1 : lead.friendship >= 200 ? 2 : lead.friendship >= 100 ? 1 : 0;
  const mine = [
    [`${n} is keeping an eye on you.`, `${n} is staying close.`, `${n} looks around.`],
    [`${n} is walking along with you.`, `${n} seems to be enjoying the walk.`, `${n} looks at you and waits.`],
    [`${n} is looking up at you happily!`, `${n} is so happy to be with you!`, `${n} nuzzles up to you.`],
  ][own];
  const theirs = [`${partner}'s ${n} looks at you.`, `${partner}'s ${n} seems happy to see you.`, `${partner}'s ${n} stays close to ${partner}.`];
  const pool = whose === "self" ? mine : theirs;
  return [pool[Math.abs(variant) % pool.length]];
}

const describe = (mon: { nickname?: unknown; species?: unknown; level?: unknown }) => `${String(mon.nickname ?? mon.species ?? "?")} Lv${String(mon.level ?? "?")}`;

/** The choices of the trade screen now, which depend on how far it has got. */
export function tradeChoices(trade: TradeView): string[] {
  if (trade.stage === "done") return ["OK"];
  if (trade.stage === "working") return [];
  if (trade.iConfirmed) return ["TAKE BACK"];
  if (trade.mine && trade.theirs) return ["AGREE", "CHANGE", "CANCEL"];
  return ["CHANGE", "CANCEL"];
}

export function tradeLines(trade: TradeView, partner: string): string[] {
  if (trade.stage === "done") return [(trade.note ?? "Traded.").replace(/ ?Save the game now so it is kept\.$/, ""), "Save the game now so it is kept."];
  const lines = [
    `You give: ${trade.mine ? describe(trade.mine.summary) : "..."}`,
    `${partner} gives: ${trade.theirs ? describe(trade.theirs.summary) : "not chosen yet"}`,
  ];
  if (trade.stage === "working") lines.push("Trading...");
  else if (trade.note) lines.push(trade.note);
  else if (trade.iConfirmed) lines.push(trade.theyConfirmed ? "Both of you agreed." : `You agreed. Waiting for ${partner}.`);
  else if (trade.theyConfirmed) lines.push(`${partner} agreed. Do you?`);
  else if (trade.mine && trade.theirs) lines.push("Both of you must agree.");
  if (!trade.idle && trade.stage !== "working") lines.push("Stand still in the game to trade.");
  return lines;
}

export function interactItems(ctx: MenuContext): { label: string; enabled: boolean }[] {
  const tradeOn = ctx.allowed && ctx.online && ctx.canTrade;
  return [
    { label: ctx.trade.theirs && !ctx.trade.mine ? "TRADE !" : "TRADE", enabled: tradeOn },
    { label: "PARTY", enabled: true },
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
    case "interact": return { kind: "menu", title: ctx.partner, items: interactItems(ctx), cursor: state.cursor };
    case "party": return { kind: "list", title: `${ctx.partner}'s party`, rows: ctx.theirParty.map(row), cursor: state.cursor, empty: `${ctx.partner} has no Pokemon reported yet.`, hint: "B: back" };
    case "pick": return { kind: "list", title: "Offer which Pokemon?", rows: ctx.owned.map(row), cursor: state.cursor, empty: "Your game has not reported any Pokemon yet.", hint: "A: offer" };
    case "trade": return { kind: "message", title: `Trade with ${ctx.partner}`, lines: tradeLines(ctx.trade, ctx.partner), choices: tradeChoices(ctx.trade), cursor: state.cursor };
    case "talk": {
      const lead = state.who ? ctx.leads[state.who] : null;
      return lead && state.who ? { kind: "message", lines: talkLines(lead, state.who, ctx.partner, state.cursor) } : null;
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
      if (state.cursor === 1) return go("party");
      return go("closed", 0, [{ kind: "close" }]);
    }
    case "party": {
      const moved = move(ctx.theirParty.length);
      if (moved) return moved;
      return button === "a" || button === "b" ? go("interact", 1) : stay;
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
