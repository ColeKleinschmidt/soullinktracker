"use strict";
// Run with: node --test browser_test/stats.test.js

const test = require("node:test");
const assert = require("node:assert");
const { createStats, recordPoll, recordSnapshot, percentile, summarize } = require("./stats.js");

const snapshot = (sequence, party = "aa") => JSON.stringify({ sequence, party });

function read(stats, now, hidden, sequence, modified, party) {
  const bucket = recordPoll(stats, now, hidden);
  return recordSnapshot(stats, bucket, snapshot(sequence, party), modified, now);
}

test("delay and skips are measured, ignoring the first file", () => {
  const stats = createStats(0);
  read(stats, 1000, false, 1, -60000);
  read(stats, 4000, false, 2, 3500);
  read(stats, 10000, false, 5, 9000);
  const { visible } = summarize(stats);
  assert.strictEqual(visible.snapshots, 2);
  assert.strictEqual(visible.skipped, 2);
  assert.strictEqual(visible.worstDelaySeconds, 1);
});

test("an unchanged file is counted once", () => {
  const stats = createStats(0);
  assert.ok(read(stats, 1000, false, 1, 500));
  assert.strictEqual(read(stats, 2000, false, 1, 500), null);
});

test("only changed data counts as an upload", () => {
  const stats = createStats(0);
  read(stats, 1000, false, 1, 900, "aa");
  read(stats, 4000, false, 2, 3900, "aa");
  read(stats, 7000, false, 3, 6900, "bb");
  assert.strictEqual(stats.changes, 2);
});

test("a pause that ends or starts hidden counts as hidden", () => {
  const stats = createStats(0);
  recordPoll(stats, 0, false);
  recordPoll(stats, 60000, true);
  recordPoll(stats, 80000, false);
  assert.strictEqual(stats.hidden.maxGapMs, 60000);
  assert.strictEqual(stats.hidden.ms, 80000);
  assert.strictEqual(stats.visible.ms, 0);
  assert.strictEqual(summarize(stats).verdict.result, "problem");
});

test("passing needs enough hidden time with new snapshots", () => {
  const stats = createStats(0);
  for (let second = 0; second <= 1801; second += 1) {
    read(stats, second * 1000, true, Math.floor(second / 3), Math.floor(second / 3) * 3000);
    if (second === 600) assert.strictEqual(summarize(stats).verdict.result, "running");
  }
  assert.strictEqual(summarize(stats).verdict.result, "pass");
});

test("a restarted script and an incomplete file are noted", () => {
  const stats = createStats(0);
  read(stats, 1000, false, 9, 900);
  read(stats, 4000, false, 1, 3900);
  recordSnapshot(stats, recordPoll(stats, 5000, false), '{"seq', 4900, 5000);
  assert.strictEqual(stats.scriptRestarts, 1);
  assert.strictEqual(stats.errors.partial, 1);
});

test("percentiles", () => {
  assert.strictEqual(percentile([], 0.95), null);
  assert.strictEqual(percentile([3, 1, 2, 4], 0.5), 2);
  assert.strictEqual(percentile([3, 1, 2, 4], 1), 4);
});
