import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomClient, type LineSocket, type RoomPosition } from "./room";

class FakeLine implements LineSocket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  closed = false;
  send(text: string) { this.sent.push(text); }
  close() { this.closed = true; }
  // What the other end does.
  open() { this.onopen?.(); }
  say(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
  drop() { this.onclose?.(); }
}

function setup() {
  const lines: FakeLine[] = [];
  const log = { line: [] as boolean[], presence: [] as boolean[], partner: [] as RoomPosition[] };
  const room = new RoomClient("ws://test/api/ws?key=a", {
    line: (up) => log.line.push(up),
    presence: (online) => log.presence.push(online),
    partner: (position) => log.partner.push(position),
  }, { open: () => { const line = new FakeLine(); lines.push(line); return line; }, now: () => Date.now() });
  return { room, lines, log };
}

describe("the live line", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
  afterEach(() => vi.useRealTimers());

  it("says when it is up, and hears the partner's welcome, steps and leaving", () => {
    const { room, lines, log } = setup();
    room.start();
    lines[0].open();
    expect(log.line).toEqual([true]);
    lines[0].say({ t: "welcome", online: true, pos: { map: 3, x: 5, z: 6, facing: 1 } });
    lines[0].say({ t: "pos", map: 3, x: 6, z: 6, facing: 3 });
    lines[0].say({ t: "presence", online: false });
    expect(log.presence).toEqual([true, false]);
    expect(log.partner).toEqual([{ map: 3, x: 5, z: 6, facing: 1 }, { map: 3, x: 6, z: 6, facing: 3 }]);
  });

  it("ignores what it cannot make sense of", () => {
    const { room, lines, log } = setup();
    room.start();
    lines[0].open();
    lines[0].onmessage?.({ data: "not json" });
    lines[0].onmessage?.({ data: new ArrayBuffer(4) });
    lines[0].say({ t: "pos", map: "a", x: 1, z: 1, facing: 0 });
    lines[0].say({ t: "pos", map: 1, x: 1 });
    lines[0].say({ t: "unknown" });
    expect(log.partner).toEqual([]);
  });

  it("sends each step as it comes, the same place only now and then, and nothing while down", () => {
    const { room, lines } = setup();
    room.start();
    expect(room.sendPosition({ map: 3, x: 1, z: 1, facing: 0 })).toBe(false); // not up yet
    lines[0].open();
    expect(room.sendPosition({ map: 3, x: 1, z: 1, facing: 0 })).toBe(true);
    expect(room.sendPosition({ map: 3, x: 1, z: 1, facing: 0 })).toBe(false); // the same place
    vi.advanceTimersByTime(100);
    expect(room.sendPosition({ map: 3, x: 2, z: 1, facing: 3 })).toBe(true); // a step
    vi.advanceTimersByTime(10);
    expect(room.sendPosition({ map: 3, x: 3, z: 1, facing: 3 })).toBe(false); // too soon after the last
    vi.advanceTimersByTime(4000);
    expect(room.sendPosition({ map: 3, x: 2, z: 1, facing: 3 })).toBe(true); // a step back, long after
    vi.advanceTimersByTime(4100);
    expect(room.sendPosition({ map: 3, x: 2, z: 1, facing: 3 })).toBe(true); // the same, said again as a sign of life
    expect(lines[0].sent.map((text) => JSON.parse(text).x)).toEqual([1, 2, 2, 2]);
  });

  it("says at once that the player has gone into a door (hidden), and passes the partner's on", () => {
    const { room, lines, log } = setup();
    room.start();
    lines[0].open();
    expect(room.sendPosition({ map: 3, x: 1, z: 1, facing: 0, hid: 0 })).toBe(true);
    expect(room.sendPosition({ map: 3, x: 1, z: 1, facing: 0, hid: 0 })).toBe(false); // the same
    vi.advanceTimersByTime(100);
    expect(room.sendPosition({ map: 3, x: 1, z: 1, facing: 0, hid: 1 })).toBe(true); // the same place, now hidden
    expect(JSON.parse(lines[0].sent[1]).hid).toBe(1);
    lines[0].say({ t: "pos", map: 3, x: 5, z: 6, facing: 1, hid: 1 });
    expect(log.partner[0]).toEqual({ map: 3, x: 5, z: 6, facing: 1, hid: 1 });
    // How high they stand (a ramp): a change of height alone is a new position.
    vi.advanceTimersByTime(100);
    expect(room.sendPosition({ map: 3, x: 1, z: 1, facing: 0, hid: 1, hy: 4 })).toBe(true);
    lines[0].say({ t: "pos", map: 3, x: 5, z: 6, facing: 1, hy: 4.5 });
    expect(log.partner[1]).toEqual({ map: 3, x: 5, z: 6, facing: 1, hy: 4.5 });
  });

  it("pings to keep the line, and opens a new one when the old goes quiet", () => {
    const { room, lines, log } = setup();
    room.start();
    lines[0].open();
    vi.advanceTimersByTime(20_000);
    expect(lines[0].sent).toEqual(['{"t":"ping"}']);
    lines[0].say({ t: "pong" });
    vi.advanceTimersByTime(20_000);
    lines[0].say({ t: "pong" });
    vi.advanceTimersByTime(20_000);
    expect(lines).toHaveLength(1); // still heard from
    vi.advanceTimersByTime(60_000); // silence
    expect(log.line).toEqual([true, false]);
    expect(lines[0].closed).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(lines).toHaveLength(2);
  });

  it("opens the line again after a drop, a little later each time it fails, and says the partner is not known to be there", () => {
    const { room, lines, log } = setup();
    room.start();
    lines[0].open();
    lines[0].drop();
    expect(log.line).toEqual([true, false]);
    expect(log.presence).toEqual([false]);
    vi.advanceTimersByTime(999);
    expect(lines).toHaveLength(1);
    vi.advanceTimersByTime(2);
    expect(lines).toHaveLength(2);
    lines[1].drop(); // never opened
    vi.advanceTimersByTime(1999);
    expect(lines).toHaveLength(2);
    vi.advanceTimersByTime(2);
    expect(lines).toHaveLength(3);
    lines[2].open(); // mended: the wait starts over
    lines[2].drop();
    vi.advanceTimersByTime(1001);
    expect(lines).toHaveLength(4);
  });

  it("says its position afresh after a drop (the partner may have missed the last step)", () => {
    const { room, lines } = setup();
    room.start();
    lines[0].open();
    room.sendPosition({ map: 3, x: 1, z: 1, facing: 0 });
    lines[0].drop();
    vi.advanceTimersByTime(1100);
    lines[1].open();
    expect(room.sendPosition({ map: 3, x: 1, z: 1, facing: 0 })).toBe(true);
  });

  it("stops for good when told to", () => {
    const { room, lines, log } = setup();
    room.start();
    lines[0].open();
    room.stop();
    expect(log.line).toEqual([true, false]);
    expect(lines[0].closed).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(lines).toHaveLength(1);
    expect(room.sendPosition({ map: 3, x: 1, z: 1, facing: 0 })).toBe(false);
  });

  it("tries again when a line cannot even be made", () => {
    const events = { line: vi.fn(), presence: vi.fn(), partner: vi.fn() };
    let tries = 0;
    const room = new RoomClient("ws://x", events, { open: () => { tries += 1; throw new Error("blocked"); } });
    room.start();
    expect(tries).toBe(1);
    vi.advanceTimersByTime(1100);
    expect(tries).toBe(2);
    room.stop();
  });
});

describe("RoomClient trade steps", () => {
  it("hands a trade step that comes down the line to the page, and sends one up", () => {
    const sockets: { sent: string[]; onopen: (() => void) | null; onmessage: ((event: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; send(text: string): void; close(): void }[] = [];
    const heard: Record<string, unknown>[] = [];
    const client = new RoomClient("ws://x", { line() {}, presence() {}, partner() {}, trade: (message) => heard.push(message) }, {
      open: () => { const socket = { sent: [] as string[], onopen: null, onmessage: null, onclose: null, onerror: null, send(text: string) { this.sent.push(text); }, close() {} }; sockets.push(socket); return socket; },
    });
    client.start();
    expect(client.sendTrade({ what: "withdraw" })).toBe(false); // the line is not up yet: kept, and said when it is
    sockets[0].onopen!();
    expect(client.sendTrade({ what: "offer", mon: "ab" })).toBe(true);
    expect(sockets[0].sent.map((text) => JSON.parse(text))).toEqual([{ t: "trade", what: "withdraw" }, { t: "trade", what: "offer", mon: "ab" }]);
    sockets[0].onmessage!({ data: '{"t":"trade","what":"offered","id":4}' });
    expect(heard).toEqual([{ t: "trade", what: "offered", id: 4 }]);
    client.stop();
  });
});

describe("RoomClient keeps trade steps said while the line is down", () => {
  it("says them when it is up again", () => {
    const sockets: { sent: string[]; onopen: (() => void) | null; onmessage: ((event: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; send(text: string): void; close(): void }[] = [];
    const client = new RoomClient("ws://x", { line() {}, presence() {}, partner() {} }, {
      open: () => { const socket = { sent: [] as string[], onopen: null, onmessage: null, onclose: null, onerror: null, send(text: string) { this.sent.push(text); }, close() {} }; sockets.push(socket); return socket; },
    });
    client.start();
    expect(client.sendTrade({ what: "done", trade: 4, ok: true, why: "" })).toBe(false);
    sockets[0].onopen!();
    expect(sockets[0].sent.map((text) => JSON.parse(text))).toEqual([{ t: "trade", what: "done", trade: 4, ok: true, why: "" }]);
    client.stop();
  });
});

describe("RoomClient and battles", () => {
  const make = () => {
    const sockets: { sent: string[]; onopen: (() => void) | null; onmessage: ((event: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; send(text: string): void; close(): void }[] = [];
    const heard: unknown[] = [];
    const client = new RoomClient("ws://x", { line() {}, presence() {}, partner() {}, battle: (message) => heard.push(message) }, {
      open: () => { const socket = { sent: [] as string[], onopen: null, onmessage: null, onclose: null, onerror: null, send(text: string) { this.sent.push(text); }, close() {} }; sockets.push(socket); return socket; },
    });
    return { client, sockets, heard };
  };

  it("says a step of a battle as a battle message, and hands on what the other page says", () => {
    const { client, sockets, heard } = make();
    client.start();
    sockets[0].onopen!();
    expect(client.sendBattle({ what: "answer", battle: 3, ask: 2, word: 1 })).toBe(true);
    expect(JSON.parse(sockets[0].sent[0])).toEqual({ t: "battle", what: "answer", battle: 3, ask: 2, word: 1 });
    sockets[0].onmessage!({ data: '{"t":"battle","what":"answer","battle":3,"ask":1,"word":4}' });
    expect(heard).toEqual([{ t: "battle", what: "answer", battle: 3, ask: 1, word: 4 }]);
    client.stop();
  });

  it("never keeps a step while the line is down (a battle that missed one cannot go on): it says it did not go", () => {
    const { client, sockets } = make();
    client.start();
    expect(client.sendBattle({ what: "over", battle: 1 })).toBe(false);
    sockets[0].onopen!();
    expect(sockets[0].sent).toEqual([]);
    client.stop();
  });
});
