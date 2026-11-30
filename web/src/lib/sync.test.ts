import { describe, expect, test } from "vitest";
import { createSync } from "./sync";

function setup() {
  const sent: string[] = [];
  const server: { fail: boolean | "offline"; resend: boolean } = { fail: false, resend: false };
  const sync = createSync({
    hash: async (text) => text,
    send: async (path) => {
      sent.push(path.replace("/api/", ""));
      if (server.fail === "offline") throw new Error("offline");
      if (server.fail) return { ok: false, status: 503, data: { detail: "database down" } };
      const data = path.endsWith("snapshot") ? { accepted: true } : { resend: server.resend };
      return { ok: true, status: 200, data };
    },
  });
  // Simulates the Lua script writing a file just before it is read.
  let sequence = 0;
  const step = async (now: number, party: string, modified = now) => {
    await sync.observe(JSON.stringify({ sequence: ++sequence, party }), modified);
    await sync.tick(now);
  };
  return { sync, sent, server, step };
}

describe("sync", () => {
  test("unchanged data is sent once, then only heartbeats", async () => {
    const { sent, step } = setup();
    for (let second = 0; second <= 11; second += 1) await step(second * 1000, "aa");
    expect(sent).toEqual(["snapshot", "heartbeat", "heartbeat"]);
  });

  test("changes are uploaded no more than every 3 seconds, newest first", async () => {
    const { sent, sync, step } = setup();
    await step(0, "a");
    await step(1000, "b");
    await step(2000, "c");
    expect(sent).toHaveLength(1);
    expect(sync.status(2000).pending).toBe(true);
    await step(3000, "d");
    expect(sent).toEqual(["snapshot", "snapshot"]);
    expect(sync.status(3000).pending).toBe(false);
  });

  test.each([true, "offline"] as const)("a failed upload is retried (%s)", async (failure) => {
    const { sent, sync, server, step } = setup();
    server.fail = failure;
    await step(0, "a");
    expect(sync.status(0).pending).toBe(true);
    expect(sync.status(0).problem).toBeTruthy();
    server.fail = false;
    await step(3000, "a");
    expect(sent).toEqual(["snapshot", "snapshot"]);
    expect(sync.status(3000)).toMatchObject({ problem: null, pending: false });
  });

  test("an old file is not uploaded", async () => {
    const { sent, step } = setup();
    await step(100000, "a", 1000);
    expect(sent).toEqual(["heartbeat"]);
  });

  test("data is sent again when the server asks", async () => {
    const { sent, server, step } = setup();
    await step(0, "a");
    server.resend = true;
    await step(5000, "a");
    server.resend = false;
    await step(6000, "a");
    expect(sent).toEqual(["snapshot", "heartbeat", "snapshot"]);
  });

  test("a half written file is skipped", async () => {
    const { sent, sync } = setup();
    await sync.observe('{"sequence":', 0);
    await sync.tick(0);
    expect(sent).toEqual([]);
  });
});
