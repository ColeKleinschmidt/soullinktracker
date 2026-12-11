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
