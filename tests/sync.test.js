"use strict";
// Run with: node --test tests/sync.test.js

const test = require("node:test");
const assert = require("node:assert");
const { createSync } = require("../tracker/web/sync.js");

function setup() {
  const sent = [];
  const server = { fail: false, resend: false };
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
  const step = async (now, party, modified = now) => {
    await sync.observe(JSON.stringify({ sequence: ++sequence, party }), modified);
    await sync.tick(now);
  };
  return { sync, sent, server, step };
}

test("unchanged data is sent once, then only heartbeats", async () => {
  const { sent, step } = setup();
  for (let second = 0; second <= 11; second += 1) await step(second * 1000, "aa");
  assert.deepStrictEqual(sent, ["snapshot", "heartbeat", "heartbeat"]);
});

test("changes are uploaded no more than every 3 seconds, newest first", async () => {
  const { sent, sync, step } = setup();
  await step(0, "a");
  await step(1000, "b");
  await step(2000, "c");
  assert.strictEqual(sent.length, 1);
  assert.ok(sync.status(2000).pending);
  await step(3000, "d");
  assert.deepStrictEqual(sent, ["snapshot", "snapshot"]);
  assert.ok(!sync.status(3000).pending);
});

test("a failed upload is retried until it works", async () => {
  for (const failure of [true, "offline"]) {
    const { sent, sync, server, step } = setup();
    server.fail = failure;
    await step(0, "a");
    assert.ok(sync.status(0).pending);
    assert.ok(sync.status(0).problem);
    server.fail = false;
    await step(3000, "a");
    assert.deepStrictEqual(sent, ["snapshot", "snapshot"]);
    assert.strictEqual(sync.status(3000).problem, null);
    assert.ok(!sync.status(3000).pending);
  }
});

test("an old file is not uploaded", async () => {
  const { sent, step } = setup();
  await step(100000, "a", 1000);
  assert.deepStrictEqual(sent, ["heartbeat"]);
});

test("data is sent again when the server asks", async () => {
  const { sent, server, step } = setup();
  await step(0, "a");
  server.resend = true;
  await step(5000, "a");
  server.resend = false;
  await step(6000, "a");
  assert.deepStrictEqual(sent, ["snapshot", "heartbeat", "snapshot"]);
});

test("a half written file is skipped", async () => {
  const { sent, sync } = setup();
  await sync.observe('{"sequence":', 0);
  await sync.tick(0);
  assert.deepStrictEqual(sent, []);
});
