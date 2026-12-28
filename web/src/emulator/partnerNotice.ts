// The tab that tells a player in their game that the partner is waiting on them: a battle challenge, or an offer to trade. It is drawn by the game's worker in the game's own look
// (ui.ts `drawNotice`), with the sound of the game's own (table: sounds.notice); this file decides when there is one, what it says, and how it slides in and out. Nothing here touches
// the game, and nothing here runs at a frame: the page works it out when the controllers change, and the worker only reads the time when it draws.
import type { BattleView } from "./battleController";
import type { TradeView } from "./tradeController";

/** The word of the menu icon the tab shows (the same pictures as the partner menu's entries). */
export type NoticeIcon = "TRADE" | "BATTLE";

export interface Notice {
  /** Tells one notice from the next: a new key is a new notice (it slides in and rings), the same key is the same one with new words. */
  key: string;
  icon: NoticeIcon;
  /** The first line: who wants what. */
  text: string;
  /** The second line: which key answers (the tab is drawn only while the game is free to be answered at once). */
  hint: string;
}

export interface NoticeInput {
  playing: boolean;
  partner: string;
  battle: Pick<BattleView, "stage" | "battle">;
  battlesOn: boolean;
  trade: Pick<TradeView, "stage" | "mine" | "theirs">;
  tradesOn: boolean;
  /** The name of the key that opens the partner menu, or null when none is set. */
  hotkey: string | null;
}

/** What the partner is waiting on, or null: a challenge that has come and not been answered, else an offer of theirs that is not met by an offer of ours. */
export function noticeFor(input: NoticeInput): Notice | null {
  const { playing, partner, battle, trade, hotkey } = input;
  if (!playing || !partner) return null;
  const press = hotkey ? `Press ${hotkey}` : "Open the partner menu";
  if (input.battlesOn && battle.stage === "asked") {
    return { key: `battle:${battle.battle}`, icon: "BATTLE", text: `${partner} wants to battle!`, hint: `${press} to answer` };
  }
  if (input.tradesOn && trade.theirs && !trade.mine && (trade.stage === "choosing" || trade.stage === "working")) {
    return { key: `trade:${trade.theirs.id}`, icon: "TRADE", text: `${partner} offers a trade!`, hint: `${press} to look` };
  }
  return null;
}

/** The notices the player has seen (opened the menu while they waited), most recent last, so that one is not shown again after another has come and gone. */
export const SEEN_KEPT = 20;
export const markSeen = (seen: readonly string[], key: string): readonly string[] => (seen.includes(key) ? seen : [...seen.slice(1 - SEEN_KEPT), key]);
/** The notice, unless the player has seen it. */
export const unseen = (notice: Notice | null, seen: readonly string[]): Notice | null => (notice && !seen.includes(notice.key) ? notice : null);

/** How long the tab takes to come in and to go out. */
export const SLIDE_MS = 150;
/** Two notices closer than this ring once (a partner who changes their offer again and again is not a bell). */
export const RING_GAP_MS = 2500;

/** The tab's own time: when it came, whether it rang, and how far in it is at a moment. Times are the page's clock in milliseconds (the worker's `performance.now()`). It is on show only
 *  while the player's game is free (nothing open, no battle: the game never puts a pop-up over its own windows); a notice that comes while it is not rings at once and slides in when the game
 *  is free. */
export class NoticeTab {
  private current: Notice | null = null;
  private free = false;
  private since = 0;
  private leaving: { notice: Notice; at: number; from: number; since: number } | null = null;
  private rang = -Infinity;

  /** A new state of the notice; true when its sound is to be played now. */
  set(next: Notice | null, now: number): boolean {
    const was = this.current;
    if (!next) {
      if (was && this.free) this.leaving = { notice: was, at: now, from: this.fraction(now), since: this.since };
      this.current = null;
      return false;
    }
    this.current = next;
    if (was?.key === next.key) return false;
    this.since = now;
    this.leaving = null;
    if (now - this.rang < RING_GAP_MS) return false;
    this.rang = now;
    return true;
  }

  /** Whether the notice is waiting (on show or not). */
  waiting(): boolean {
    return this.current !== null;
  }

  /** The game is free (true) or not (false) at `now`; true when what is on show changed with it (a tab comes in when the game becomes free, and goes at once when it does not). */
  allow(free: boolean, now: number): boolean {
    if (free === this.free) return false;
    this.free = free;
    if (free) this.since = now;
    else this.leaving = null;
    return this.current !== null;
  }

  /** How far in the tab is while it stays (0 at the edge of the screen, 1 in its place), slowing as it arrives. */
  private fraction(now: number): number {
    const t = Math.min(1, Math.max(0, (now - this.since) / SLIDE_MS));
    return 1 - (1 - t) ** 2;
  }

  /** What to draw at `now`: the notice, how far in it is, and how long (ms) it has been up (the icon's animation runs from that); null when nothing is on show. */
  view(now: number): { notice: Notice; shown: number; age: number } | null {
    if (!this.free) return null;
    if (this.current) return { notice: this.current, shown: this.fraction(now), age: now - this.since };
    const out = this.leaving;
    if (!out) return null;
    const shown = out.from * (1 - (now - out.at) / SLIDE_MS);
    if (shown <= 0) {
      this.leaving = null;
      return null;
    }
    return { notice: out.notice, shown, age: now - out.since };
  }

  /** Whether anything is still moving (the worker draws on at its own pace when the game runs; when it is paused it draws once more after this long). */
  settling(now: number): boolean {
    if (!this.free) return false;
    return this.current ? now - this.since < SLIDE_MS : !!this.leaving;
  }
}
