// The live line to the site while a game is played (tracker/rooms.py is the other end). The player's steps go up it as they are taken and the partner's come down it, so the
// partner's figure in the game moves with no wait; who is playing right now is who is connected. It lives in the emulator's worker (the page is not in the way of a step) and
// mends itself: a line that drops is opened again, a line that goes quiet is closed and opened again.

export interface RoomPosition {
  map: number;
  x: number;
  z: number;
  facing: number;
  /** What they are doing: 0 walking or running, 1 on the bike, 2 surfing, more for fishing and the like (absent: not said). */
  state?: number;
  /** 1 while the game has their figure hidden (it has gone into a door: the Pokémon that follows them goes in after them), 0 when not (absent: not said). */
  hid?: number;
  /** How high their figure stands, in the game's units (a stair or a ramp rises): the partner is drawn at it. */
  hy?: number;
  /** Where they are exactly, their page's clock and their game's frame at that moment (partner.ts TimedTrack). */
  fx?: number;
  fz?: number;
  ms?: number;
  f?: number;
}

export interface RoomEvents {
  /** The line is up, or down (not yet, or dropped: it is tried again). */
  line(up: boolean): void;
  /** The partner is playing (connected) or not. */
  presence(online: boolean): void;
  /** The partner is here, or took a step. */
  partner(position: RoomPosition): void;
  /** A step of a trade came down the line (tracker/trades.py): offered, confirmed, prepare, commit, complete, failed, rollback... */
  trade?(message: Record<string, unknown>): void;
  /** The partner asked to see this player's party, or showed theirs (rooms.py `look`; partyView.ts). */
  look?(message: Record<string, unknown>): void;
  /** A step of a battle came down the line (tracker/battles.py): challenging, challenged, declined, cancelled, failed, start, answer, abort. */
  battle?(message: Record<string, unknown>): void;
}

/** What of a WebSocket this uses, so a test can stand one in. */
export interface LineSocket {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(text: string): void;
  close(): void;
}

export interface RoomOptions {
  open?: (url: string) => LineSocket;
  /** The clock, in milliseconds. */
  now?: () => number;
}

/** The server answers a ping, so some word comes at least this often from a line that is alive; after a lot longer the line is taken to be dead. */
const PING_MS = 20_000;
const DEAD_AFTER_MS = 50_000;
/** The same position is said again this often (nothing changed: the game is still being played), so the partner's page can tell a player standing still from one who left. */
const HEARTBEAT_MS = 4_000;
/** Positions are sent no faster than this: often enough for the walk to be played back smoothly (a running step is about 130 ms). */
const SEND_EVERY_MS = 45;
const RETRY_MS = [1000, 2000, 4000, 8000, 15000];

const isPosition = (value: unknown): value is RoomPosition => {
  const one = value as RoomPosition | null;
  return !!one && [one.map, one.x, one.z, one.facing].every((part) => Number.isFinite(part));
};

export class RoomClient {
  private socket: LineSocket | null = null;
  private stopped = false;
  private up = false;
  private failures = 0;
  private lastHeard = 0;
  /** Trade steps said while the line was down, said when it is up again (a step lost between "both wrote" and "I wrote" could leave a Pokémon in two games). */
  private queued: Record<string, unknown>[] = [];
  private lastSent: RoomPosition | null = null;
  private lastSentAt = -Infinity;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private ping: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly url: string, private readonly events: RoomEvents, private readonly options: RoomOptions = {}) {}

  private now() {
    return (this.options.now ?? Date.now)();
  }

  /** Whether positions sent now will go (the line is up). */
  get connected() {
    return this.up;
  }

  start() {
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retry);
    clearInterval(this.ping);
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try { socket.close(); } catch { /* already closed */ }
    }
    if (this.up) {
      this.up = false;
      this.events.line(false);
    }
  }

  private connect() {
    if (this.stopped) return;
    let socket: LineSocket;
    try {
      socket = (this.options.open ?? ((url) => new WebSocket(url) as unknown as LineSocket))(this.url);
    } catch {
      this.lost();
      return;
    }
    this.socket = socket;
    this.lastHeard = this.now();
    socket.onopen = () => {
      this.failures = 0;
      this.up = true;
      this.lastHeard = this.now();
      // What is said again after a drop starts afresh: the partner may have missed the last step.
      this.lastSent = null;
      this.events.line(true);
      for (const step of this.queued.splice(0)) this.sendTrade(step);
      clearInterval(this.ping);
      this.ping = setInterval(() => this.check(), PING_MS);
    };
    socket.onmessage = (event) => {
      this.lastHeard = this.now();
      this.heard(event.data);
    };
    socket.onclose = socket.onerror = () => {
      if (this.socket === socket) this.lost();
    };
  }

  /** Every PING_MS: a ping if the line is up, or a new line if it has been silent too long. */
  private check() {
    if (!this.socket) return;
    if (this.now() - this.lastHeard > DEAD_AFTER_MS) {
      this.lost();
      return;
    }
    try { this.socket.send('{"t":"ping"}'); } catch { this.lost(); }
  }

  private lost() {
    clearInterval(this.ping);
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try { socket.close(); } catch { /* already closed */ }
    }
    if (this.up) {
      this.up = false;
      this.events.line(false);
      // A partner we cannot hear is not known to be playing.
      this.events.presence(false);
    }
    if (this.stopped) return;
    const wait = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)];
    this.failures += 1;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), wait);
  }

  private heard(data: unknown) {
    if (typeof data !== "string") return;
    let message: { t?: string; online?: unknown; pos?: unknown } & Partial<RoomPosition> & Record<string, unknown>;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (message.t === "welcome") {
      this.events.presence(message.online === true);
      if (isPosition(message.pos)) this.events.partner(message.pos);
    } else if (message.t === "presence") {
      this.events.presence(message.online === true);
    } else if (message.t === "trade") {
      this.events.trade?.(message);
    } else if (message.t === "look") {
      this.events.look?.(message);
    } else if (message.t === "battle") {
      this.events.battle?.(message);
    } else if (message.t === "pos" && isPosition(message)) {
      const extra: Partial<RoomPosition> = {};
      for (const name of ["state", "hid", "hy", "fx", "fz", "ms", "f"] as const) if (typeof message[name] === "number") extra[name] = message[name];
      this.events.partner({ map: message.map, x: message.x, z: message.z, facing: message.facing, ...extra });
    }
  }

  /** Says a step of a trade to the site (it checks it and passes it on). Returns whether the line took it now; when it did not, the step is kept and said as soon as the line is up. */
  sendTrade(step: Record<string, unknown>): boolean {
    const keep = () => { if (this.queued.length < 20 && !this.stopped) this.queued.push(step); return false; };
    if (!this.up || !this.socket) return keep();
    try {
      this.socket.send(JSON.stringify({ t: "trade", ...step }));
    } catch {
      return keep();
    }
    return true;
  }

  /** Says a step of looking at the partner's party (ask, show, none). Not kept while the line is down: a look nobody waits for any more is no use. Returns whether the line took it. */
  sendLook(step: Record<string, unknown>): boolean {
    if (!this.up || !this.socket) return false;
    try {
      this.socket.send(JSON.stringify({ t: "look", ...step }));
    } catch {
      return false;
    }
    return true;
  }

  /** Says a step of a battle (challenge, accept, decline, cancel, answer, check, over, abort). Never kept: a battle is played in step with the other page, so a step that did not go means
   *  the battle cannot go on, and the caller calls it off. Returns whether the line took it. */
  sendBattle(step: Record<string, unknown>): boolean {
    if (!this.up || !this.socket) return false;
    try {
      this.socket.send(JSON.stringify({ t: "battle", ...step }));
    } catch {
      return false;
    }
    return true;
  }

  /** Says where the player is. A position that is the same as the last is said again only now and then (see HEARTBEAT_MS). Does nothing while the line is down: the page's
   *  own upload (the old way) carries the position then. Returns whether it was sent. */
  sendPosition(position: RoomPosition): boolean {
    if (!this.up || !this.socket) return false;
    const now = this.now();
    const last = this.lastSent;
    const same = !!last && last.map === position.map && last.x === position.x && last.z === position.z && last.facing === position.facing && last.state === position.state && last.hid === position.hid
      && Math.abs((last.hy ?? 0) - (position.hy ?? 0)) < 0.005 && Math.abs((last.fx ?? 0) - (position.fx ?? 0)) < 0.005 && Math.abs((last.fz ?? 0) - (position.fz ?? 0)) < 0.005;
    if (same ? now - this.lastSentAt < HEARTBEAT_MS : now - this.lastSentAt < SEND_EVERY_MS) return false;
    try {
      this.socket.send(JSON.stringify({ t: "pos", ...position }));
    } catch {
      return false;
    }
    this.lastSent = { ...position };
    this.lastSentAt = now;
    return true;
  }
}
