// The page's half of challenging the partner to a battle (docs/MULTIPLAYER_PLAN.md, Phase 4; tracker/battles.py is the server's half, core.worker.ts plays the game's own battle). It follows what
// the site says of the challenge (it is out, it came, it was refused or taken back), asks the worker to make this player's party and say it, and keeps what the menu shows. It holds no
// game and no socket: the session is handed in, so a test can stand one in. The battle itself is the game's, drawn by the game: this only knows that one is being set up or played.

/** What the game's worker does for a battle (EmulatorSession). */
export interface BattleSession {
  /** Challenge the partner, or take their challenge (`battle` is its number): the worker says the player's party up the line. Resolves with whether it went, or why not. */
  battleOffer(what: "challenge" | "accept", battle?: number): Promise<{ ok: boolean; why: string }>;
  /** Refuse their challenge (decline), or take one's own back or call the battle off (cancel). */
  battleSay(what: "decline" | "cancel"): void;
}

export interface BattleView {
  /** "idle": nothing; "asking": the player's challenge is out; "asked": the partner's waits for the player; "starting": the site started the battle and the game is getting ready for it;
   *  "playing": the game's battle is on. */
  stage: "idle" | "asking" | "asked" | "starting" | "playing";
  /** The number of the challenge or battle the site gave it (0: not yet). */
  battle: number;
  /** Something to tell the player (why a challenge failed, a refusal). `{partner}` stands for the partner's name. */
  note: string | null;
  /** A call to the worker is out: the buttons do nothing twice. */
  busy: boolean;
}

export const NO_BATTLE: BattleView = { stage: "idle", battle: 0, note: null, busy: false };

/** How long the player's acceptance waits for the site's start before the player is told the other game did not answer (the site says nothing to an acceptance that came too late). */
export const ACCEPT_WAIT_MS = 15_000;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const whole = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0);

export class BattleController {
  private view: BattleView = NO_BATTLE;
  private readonly listeners = new Set<() => void>();
  private wait: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly session: BattleSession) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  snapshot = () => this.view;

  private set(next: Partial<BattleView>) {
    this.view = { ...this.view, ...next };
    this.listeners.forEach((listener) => listener());
  }

  /** The player challenges the partner. */
  async challenge() {
    if (this.view.stage !== "idle" || this.view.busy) return;
    this.set({ busy: true, note: null });
    const result = await this.session.battleOffer("challenge");
    if (!result.ok) return this.set({ busy: false, note: result.why || "The challenge could not be made." });
    // (The site's word that it is out may already have come.)
    this.set({ busy: false, ...(this.view.stage === "idle" ? { stage: "asking" as const } : {}) });
  }

  /** The player takes the partner's challenge: their party goes up, and the site starts the battle for both. */
  async accept() {
    if (this.view.stage !== "asked" || this.view.busy) return;
    this.set({ busy: true, note: null });
    const result = await this.session.battleOffer("accept", this.view.battle || undefined);
    // The site's start (or a refusal of the party) ends the waiting; if neither comes (the challenge ran out as the party went up) the player is told.
    if (!result.ok) return this.set({ busy: false, note: result.why || "The challenge could not be taken." });
    clearTimeout(this.wait);
    this.wait = setTimeout(() => {
      if (this.view.busy && this.view.stage === "asked") this.set({ busy: false, note: "Your partner's game did not answer." });
    }, ACCEPT_WAIT_MS);
  }

  decline() {
    if (this.view.stage !== "asked") return;
    this.session.battleSay("decline");
    this.set({ ...NO_BATTLE });
  }

  /** The player takes their challenge back. */
  cancel() {
    if (this.view.stage !== "asking") return;
    this.session.battleSay("cancel");
    this.set({ ...NO_BATTLE });
  }

  /** The player has read the note. */
  acknowledge() {
    if (this.view.note) this.set({ note: null });
  }

  /** What the site said of the challenge (the worker passes on what is the page's to show). */
  handle(message: Record<string, unknown>) {
    clearTimeout(this.wait);
    const battle = whole(message.battle);
    switch (message.what) {
      case "challenging": this.set({ stage: "asking", battle, busy: false, note: null }); break;
      case "challenged": this.set({ stage: "asked", battle, busy: false, note: null }); break;
      case "declined": this.set({ ...NO_BATTLE, note: text(message.why) || "{partner} declined the battle." }); break;
      case "cancelled": this.set({ ...NO_BATTLE, note: text(message.why) || "The challenge was taken back." }); break;
      // A refusal of what this player sent (a party not whole, a rule that says no): the challenge, if it was theirs, is over; one that came is still there to answer.
      case "failed": this.set({ stage: this.view.stage === "asked" ? "asked" : "idle", busy: false, note: text(message.why) || "The battle could not be set up." }); break;
      case "start": this.set({ stage: "starting", battle: battle || this.view.battle, busy: false, note: null }); break;
    }
  }

  /** The game's battle began. */
  began(battle: number) {
    clearTimeout(this.wait);
    this.set({ stage: "playing", battle, busy: false, note: null });
  }

  /** The battle is over, played out (`ok`) or called off (`why` says why: kept as the note, for the screen that is up to show). The worker has the game back on the field either way. */
  ended(_battle: number, ok: boolean, why: string) {
    clearTimeout(this.wait);
    this.set({ ...NO_BATTLE, note: ok ? null : why || null });
  }
}
