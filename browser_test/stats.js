"use strict";
// Measurements, kept free of browser APIs so they can be tested with Node.

// Pass marks for a hidden tab.
const LIMITS = {
  hiddenMinutes: 30,
  maxReadGapSeconds: 10,
  typicalDelaySeconds: 5, // 95% of snapshots must be noticed within this
  longGapSeconds: 5,
};

function createStats(now) {
  const bucket = () => ({ ms: 0, snapshots: 0, delays: [], maxGapMs: 0, longGaps: 0, skipped: 0 });
  return {
    startedAt: now,
    lastPollAt: null,
    lastPollHidden: false,
    visible: bucket(),
    hidden: bucket(),
    errors: { missing: 0, partial: 0, denied: 0, other: 0 },
    lastErrorName: null,
    scriptRestarts: 0,
    changes: 0,
    changedBytes: 0,
    last: null, // { modified, sequence, content }
  };
}

// A stretch of time counts as hidden if the tab was hidden at either end.
function bucketFor(stats, hidden) {
  return hidden || stats.lastPollHidden ? stats.hidden : stats.visible;
}

// Call before each read. Returns the bucket this read belongs to.
function recordPoll(stats, now, hidden) {
  const bucket = bucketFor(stats, hidden);
  if (stats.lastPollAt !== null) {
    const gap = now - stats.lastPollAt;
    bucket.ms += gap;
    bucket.maxGapMs = Math.max(bucket.maxGapMs, gap);
    if (gap > LIMITS.longGapSeconds * 1000) bucket.longGaps += 1;
  }
  stats.lastPollAt = now;
  stats.lastPollHidden = hidden;
  return bucket;
}

// Returns the parsed snapshot if it is new, otherwise null.
function recordSnapshot(stats, bucket, text, modified, now) {
  if (stats.last && stats.last.modified === modified) return null;
  let snapshot;
  try {
    snapshot = JSON.parse(text);
  } catch {
    stats.errors.partial += 1;
    return null;
  }
  const { sequence, ...rest } = snapshot;
  const content = JSON.stringify(rest);
  const previous = stats.last;
  stats.last = { modified, sequence, content };

  // Count what a real site would upload: only data that differs.
  if (!previous || previous.content !== content) {
    stats.changes += 1;
    stats.changedBytes += text.length;
  }
  // The first file may be old, so it says nothing about the browser's speed.
  if (!previous) return snapshot;

  bucket.snapshots += 1;
  bucket.delays.push(Math.max(0, now - modified));
  if (sequence > previous.sequence) bucket.skipped += sequence - previous.sequence - 1;
  else stats.scriptRestarts += 1;
  return snapshot;
}

function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

function summarize(stats) {
  const seconds = (ms) => (ms === null ? null : Math.round(ms / 100) / 10);
  const describe = (bucket) => ({
    minutes: Math.round(bucket.ms / 6000) / 10,
    snapshots: bucket.snapshots,
    skipped: bucket.skipped,
    typicalDelaySeconds: seconds(percentile(bucket.delays, 0.5)),
    delay95Seconds: seconds(percentile(bucket.delays, 0.95)),
    worstDelaySeconds: seconds(percentile(bucket.delays, 1)),
    worstReadGapSeconds: seconds(bucket.maxGapMs),
    gapsOver5Seconds: bucket.longGaps,
  });
  const summary = {
    visible: describe(stats.visible),
    hidden: describe(stats.hidden),
    errors: { ...stats.errors },
    lastErrorName: stats.lastErrorName,
    scriptRestarts: stats.scriptRestarts,
    dataChanges: stats.changes,
    changedMegabytes: Math.round(stats.changedBytes / 10000) / 100,
  };
  summary.verdict = judge(stats, summary);
  return summary;
}

function judge(stats, summary) {
  const hidden = summary.hidden;
  const problems = [];
  if (hidden.worstReadGapSeconds > LIMITS.maxReadGapSeconds) {
    problems.push(`reading paused for ${hidden.worstReadGapSeconds}s while hidden`);
  }
  if (hidden.delay95Seconds > LIMITS.typicalDelaySeconds) {
    problems.push("hidden snapshots were often noticed late");
  }
  if (stats.errors.denied) problems.push("folder access was lost");
  if (problems.length) {
    return { result: "problem", text: `Needs a look: ${problems.join("; ")}.` };
  }
  if (stats.hidden.ms < LIMITS.hiddenMinutes * 60000) {
    return {
      result: "running",
      text: `No problems so far. ${hidden.minutes} of ${LIMITS.hiddenMinutes} hidden minutes tested.`,
    };
  }
  if (!hidden.snapshots) {
    return { result: "running", text: "No new snapshots arrived while hidden. Was the game running?" };
  }
  return { result: "pass", text: "Pass: reading kept up while the tab was hidden." };
}

if (typeof module !== "undefined") {
  module.exports = { LIMITS, createStats, recordPoll, recordSnapshot, percentile, summarize };
}
