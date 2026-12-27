// The page's half of a trade (docs/MULTIPLAYER_PLAN.md, Phase 3; tracker/trades.py is the server's half). It follows the steps that come down the live line, asks the game to check and
// to write when the server says so, and keeps what the trade window shows. It holds no game and no socket: the session is handed in, so a test can stand one in.
import type { OwnedMon, TradeOffer, TradeTerms } from "./protocol";

/** What the game's worker does for a trade (EmulatorSession). */
export interface TradeSession {
  tradeList(): Promise<{ idle: boolean; mons: OwnedMon[] }>;
  tradeSay(step: Record<string, unknown>): void;
  tradeCheck(terms: TradeTerms): Promise<{ ok: boolean; why: string }>;
  tradeApply(terms: TradeTerms): Promise<{ ok: boolean; why: string; gave: string | null; got: string | null }>;
  tradeRollback(): Promise<boolean>;
  tradeRelease(): void;
  /** The game's own trade animation and evolution for what was just written; resolves when it is over (`changed`: the Pokémon came out of it different, so it is worth saving again). */
  tradeScene(): Promise<{ ok: boolean; why: string; changed?: boolean }>;
  /** The game saved through its own menu. */
  tradeSave(): Promise<{ ok: boolean; why: string }>;
}

/** What the server made of an offered Pokémon (tracker/trades.py SUMMARY_FIELDS): shown, never trusted for anything else. */
export type Summary = Record<string, unknown> & { key?: string; species?: string; nickname?: string; level?: number };

export interface TradeView {
  /** "choosing": offers on the table (or none); "working": both agreed and the games are checking and writing; "scene": the game is playing the trade (and saving); "done": it happened. */
  stage: "choosing" | "working" | "scene" | "done";
  /** The player's own offer, and the other player's (with their Pokémon as its 236 bytes, to show in the game's own summary screen). */
  mine: { id: number; summary: Summary; /** Where it is in the player's game: "Party" or "Box 3". */ place?: string } | null;
  theirs: { id: number; summary: Summary; party?: string } | null;
  iConfirmed: boolean;
  theyConfirmed: boolean;
  /** Something to tell the player: why a step failed, or what happened. */
  note: string | null;
  /** What the player has, and whether the game is in a state to trade now. */
  owned: OwnedMon[];
  idle: boolean;
}

const EMPTY: TradeView = { stage: "choosing", mine: null, theirs: null, iConfirmed: false, theyConfirmed: false, note: null, owned: [], idle: false };

const text = (value: unknown) => (typeof value === "string" ? value : "");
const whole = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : -1);

export class TradeController {
  private view: TradeView = EMPTY;
  private readonly listeners = new Set<() => void>();
  /** The player's offered Pokémon as the game gave it (where it is, and its bytes), and the other's bytes and trainer block once the trade is agreed. */
  private offered: TradeOffer | null = null;
  private incoming: { party: string; trainer: string } | null = null;

  constructor(private readonly session: TradeSession) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  snapshot = () => this.view;

  private set(next: Partial<TradeView>) {
    this.view = { ...this.view, ...next };
    this.listeners.forEach((listener) => listener());
  }

  /** Looks at the game: what the player has and whether this is a moment to trade. */
  async refresh() {
    const { idle, mons } = await this.session.tradeList();
    this.set({ idle, owned: mons });
  }

  /** The player has read how it ended: the next trade starts clean. */
  acknowledge() {
    if (this.view.stage === "done") this.set({ stage: "choosing", note: null });
  }

  offer(mon: TradeOffer) {
    this.offered = mon;
    this.set({ note: null, ...(this.view.stage === "done" ? { stage: "choosing" as const } : {}) });
    this.session.tradeSay({ what: "offer", mon: mon.hex, party: mon.party, trainer: mon.trainer });
  }

  withdraw() {
    this.session.tradeSay({ what: "withdraw" });
  }

  confirm() {
    const { mine, theirs } = this.view;
    if (!mine || !theirs) return;
    this.session.tradeSay({ what: "confirm", mine: mine.id, theirs: theirs.id });
  }

  /** A step that came down the live line. */
  handle(message: Record<string, unknown>) {
    const summary = (message.summary ?? {}) as Summary;
    switch (message.what) {
      case "mine": this.set({ mine: { id: whole(message.id), summary, place: this.offered ? (this.offered.spot.kind === "box" ? `Box ${this.offered.spot.box + 1}` : "Party") : undefined }, iConfirmed: false, theyConfirmed: false, note: null }); break;
      case "offered": this.set({ theirs: { id: whole(message.id), summary, party: text(message.party) || undefined }, iConfirmed: false, theyConfirmed: false, note: null }); break;
      case "withdrawn":
        if (message.by === "you") { this.offered = null; this.set({ mine: null }); } else this.set({ theirs: null });
        this.set({ iConfirmed: false, theyConfirmed: false, stage: "choosing" });
        this.session.tradeRelease();
        break;
      case "confirmed": this.set(message.by === "you" ? { iConfirmed: true } : { theyConfirmed: true }); break;
      case "prepare": void this.prepare(whole(message.trade), { party: text(message.get), trainer: text(message.trainer) }); break;
      case "commit": void this.commit(whole(message.trade)); break;
      case "rollback": void this.session.tradeRollback().then(() => this.refresh()); break;
      case "complete": {
        this.offered = null;
        this.incoming = null;
        this.session.tradeRelease();
        this.set({ stage: "scene", mine: null, theirs: null, iConfirmed: false, theyConfirmed: false, note: null });
        void this.finishTrade(`Traded ${text((message.gave as Summary | undefined)?.nickname)} for ${text((message.got as Summary | undefined)?.nickname)}.`);
        break;
      }
      case "failed":
        this.session.tradeRelease();
        this.set({ stage: "choosing", iConfirmed: false, theyConfirmed: false, note: text(message.why) || "The trade did not go through." });
        break;
    }
  }

  /** Both games have the trade written. The game saves at once (so that closing the page during the animation cannot lose the trade, with the other player's game already holding
   *  theirs), plays the trade and any evolution, and saves again if the Pokémon came out changed: the game's own trades save on either side too. */
  private async finishTrade(said: string) {
    let saved = await this.session.tradeSave();
    const shown = await this.session.tradeScene();
    if (shown.changed || !saved.ok) saved = await this.session.tradeSave();
    this.set({ stage: "done", note: saved.ok ? `${said} The game was saved.` : `${said} Save the game now so it is kept.` });
    await this.refresh();
  }

  private terms(): TradeTerms | null {
    return this.offered && this.incoming ? { give: { spot: this.offered.spot, hex: this.offered.hex }, incoming: this.incoming.party, trainer: this.incoming.trainer } : null;
  }

  private async prepare(trade: number, incoming: { party: string; trainer: string }) {
    this.incoming = incoming;
    this.set({ stage: "working", note: null });
    const terms = this.terms();
    const result = terms ? await this.session.tradeCheck(terms) : { ok: false, why: "you have not offered a Pokémon" };
    this.session.tradeSay({ what: "ready", trade, ok: result.ok, why: result.ok ? "" : result.why });
  }

  private async commit(trade: number) {
    const terms = this.terms();
    const result = terms ? await this.session.tradeApply(terms) : { ok: false, why: "you have not offered a Pokémon", gave: null, got: null };
    this.session.tradeSay({ what: "done", trade, ok: result.ok, why: result.ok ? "" : result.why });
  }
}
