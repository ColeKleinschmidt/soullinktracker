// The turn clock of a battle against the partner (docs/MULTIPLAYER_PLAN.md, Phase 4). A turn gives each player TURN_MS to choose, counted from the moment the game first asks them, and not from
// each menu: a player who goes FIGHT, B, FIGHT, B has answered every menu the game showed and is still choosing, so the clock runs on through it. A side is done when its answer is final (a
// move, or a Pokémon to send out); the turn is over when every side that was asked is done, and the game's next question starts the next. A faint's replacement is such a turn for the one side
// that is asked.
//
// The two players are timed one after the other, the guest first and the host after (measured in the lab: on the host's page the game sometimes asks the host only once the guest has chosen,
// and sometimes both together, and on the guest's page always together; a clock that started when a page saw a menu would start the host's earlier on the guest's page than on the host's own,
// and one page would call off a player whose own page had not yet begun counting). So the second side's clock starts when the first has chosen, or when the second is asked, whichever is later,
// and every page computes the same.
//
// Pure (the times are the caller's, in wall-clock milliseconds: a fast-forwarded game must not run it out sooner, nor a paused page never). Each page runs both sides' clocks from its own
// game's questions. A player's own page calls the battle off when their own clock is out; the partner's page does it GRACE_MS later for a side that has not, so that a page that is paused,
// hidden or changed cannot hold the other player (the two pages' games reach a turn a little apart, and that is what the extra time is for).

/** What a player has to choose a turn. One number: the owner can ask for another. */
export const TURN_MS = 60_000;
/** How much longer the other page waits than the player's own before it calls a battle off for them. */
export const GRACE_MS = 5_000;

export type Side = "own" | "their";

export class TurnClock {
  /** When each side was first asked this turn, and when each chose finally. */
  private round: { asked: Map<Side, number>; done: Map<Side, number> } | null = null;
  private stopped = false;

  /** `order`: the side that is timed first, then the other (on the guest's page [own, their], on the host's [their, own]). */
  constructor(private readonly limit = TURN_MS, private readonly grace = GRACE_MS, private readonly order: readonly [Side, Side] = ["own", "their"]) {}

  /** The game asked a side a menu. */
  asked(side: Side, now: number): void {
    if (this.stopped) return;
    if (!this.round) this.round = { asked: new Map(), done: new Map() };
    // The first question of a side starts its turn; a side that is done is not asked again before the turn is over (if it is, that is not a new turn).
    if (!this.round.asked.has(side)) this.round.asked.set(side, now);
  }

  /** A side answered a menu; `final` when that ends its choice for the turn. */
  decided(side: Side, final: boolean, now: number): void {
    const round = this.round;
    if (this.stopped || !round || !final || !round.asked.has(side)) return;
    if (!round.done.has(side)) round.done.set(side, now);
    if ([...round.asked.keys()].every((asked) => round.done.has(asked))) this.round = null;
  }

  /** The battle has its result (or is called off): nothing is counted any more. */
  stop(): void {
    this.stopped = true;
    this.round = null;
  }

  /** When a side's time began: when it was asked, or later when the side timed before it is still choosing (then not yet: null). */
  private began(side: Side): number | null {
    const round = this.round;
    const at = round?.asked.get(side);
    if (!round || at === undefined) return null;
    const first = this.order[0];
    if (side === first || !round.asked.has(first)) return at;
    const before = round.done.get(first);
    return before === undefined ? null : Math.max(at, before);
  }

  /** How many milliseconds a side has left to choose (negative when it is late), or null when it is not on the clock: not asked this turn, not its turn to choose yet, or chosen. */
  left(side: Side, now: number): number | null {
    if (this.stopped || !this.round || this.round.done.has(side)) return null;
    const began = this.began(side);
    return began === null ? null : this.limit - (now - began);
  }

  /** The side whose time is out, if any: the player's own at once, the partner's after the grace. */
  expired(now: number): Side | null {
    const own = this.left("own", now);
    if (own !== null && own <= 0) return "own";
    const their = this.left("their", now);
    if (their !== null && their <= -this.grace) return "their";
    return null;
  }

  /** What the player is shown: their own clock while they are choosing, else the partner's while they are waited for, else nothing. Whole seconds, rounded up, never below 0. */
  shown(now: number): { side: Side; seconds: number } | null {
    for (const side of ["own", "their"] as const) {
      const left = this.left(side, now);
      if (left !== null) return { side, seconds: Math.max(0, Math.ceil(left / 1000)) };
    }
    return null;
  }
}

/** Seconds as the clock shows them: 0:45, 1:00. */
export function clockText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** The words of a call-off for a turn that ran out, from the code that goes up the line (`turn:` and the side's number, host 0 and guest 1) and which side this player is. */
export const TURN_CODE = "turn:";
export function turnWhy(code: string, mine: number): string | null {
  if (!code.startsWith(TURN_CODE)) return null;
  const who = Number(code.slice(TURN_CODE.length));
  if (who !== 0 && who !== 1) return null;
  return who === mine ? "You took too long to choose, so the battle was called off." : "{partner} took too long to choose, so the battle was called off.";
}
