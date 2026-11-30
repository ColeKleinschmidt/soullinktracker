"use strict";
// Decides what to send to the server. Reading files and making requests are
// passed in, so this can be tested with Node.

const TIMING = {
  minUploadGapMs: 3000,
  heartbeatMs: 5000,
  // Older files are left over from an earlier session or a paused game.
  freshSeconds: 15,
};

// `send(path, report)` resolves to { ok, status, data }. `hash(text)` resolves
// to a short identifier for the text.
function createSync({ send, hash }) {
  let latest = null; // { text, modified, id }
  let acknowledged = null; // id of the data the server has
  let lastUploadAt = -Infinity;
  let lastContactAt = -Infinity;
  let problem = null;
  let uploads = 0;

  async function observe(text, modified) {
    if (latest && latest.modified === modified) return;
    let snapshot;
    try {
      snapshot = JSON.parse(text);
    } catch {
      return; // Half written. The next read will get it.
    }
    // The sequence number always changes, so it is not part of the content.
    const { sequence, ...content } = snapshot;
    latest = { text, modified, id: await hash(JSON.stringify(content)) };
  }

  async function request(path, report, now) {
    lastContactAt = now;
    try {
      const reply = await send(path, report);
      if (reply.ok) {
        problem = null;
        return reply.data;
      }
      problem = reply.data?.detail || `The server refused the data (${reply.status}).`;
    } catch {
      problem = "Cannot reach the server. Retrying.";
    }
    return null;
  }

  async function tick(now) {
    if (!latest) return;
    const current = latest;
    const age = Math.max(0, (now - current.modified) / 1000);
    const report = { contentId: current.id, age };
    if (age <= TIMING.freshSeconds && current.id !== acknowledged
        && now - lastUploadAt >= TIMING.minUploadGapMs) {
      lastUploadAt = now;
      const reply = await request("/api/snapshot", { ...report, body: current.text }, now);
      if (reply?.accepted) {
        acknowledged = current.id;
        uploads += 1;
      }
    } else if (now - lastContactAt >= TIMING.heartbeatMs) {
      const reply = await request("/api/heartbeat", report, now);
      // For example, the server restarted and no longer has our data.
      if (reply?.resend) acknowledged = null;
    }
  }

  function status(now) {
    return {
      hasFile: latest !== null,
      fileAgeSeconds: latest ? Math.max(0, (now - latest.modified) / 1000) : null,
      pending: latest !== null && latest.id !== acknowledged,
      problem,
      uploads,
    };
  }

  return { observe, tick, status };
}

if (typeof module !== "undefined") module.exports = { TIMING, createSync };
