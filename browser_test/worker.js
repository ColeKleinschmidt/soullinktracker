"use strict";
// Reads the snapshot from a background worker, which browsers slow down less
// than timers on a hidden page.

importScripts("stats.js");

const POLL_MS = 1000;
let folder = null;
let hidden = false;
let stats = null;
let timer = null;
let generation = 0;
let game = null;

function errorKind(error) {
  // The Lua script replaces the file, so it is briefly missing now and then.
  if (error.name === "NotFoundError" || error.name === "NotReadableError") return "missing";
  if (error.name === "NotAllowedError" || error.name === "SecurityError") return "denied";
  return "other";
}

async function poll(run) {
  const bucket = recordPoll(stats, Date.now(), hidden);
  let problem = null;
  try {
    // Look the file up every time, because each write creates a new file.
    const handle = await folder.getFileHandle("snapshot.json");
    const file = await handle.getFile();
    const text = await file.text();
    if (run !== generation) return;
    const snapshot = recordSnapshot(stats, bucket, text, file.lastModified, Date.now());
    if (snapshot) game = { code: snapshot.game_code, state: snapshot.state };
  } catch (error) {
    if (run !== generation) return;
    problem = errorKind(error);
    stats.errors[problem] += 1;
    stats.lastErrorName = error.name;
  }
  postMessage({
    summary: summarize(stats),
    game,
    problem,
    snapshotAgeMs: stats.last ? Date.now() - stats.last.modified : null,
  });
  timer = setTimeout(poll, POLL_MS, run);
}

onmessage = ({ data }) => {
  if (data.type === "visibility") {
    hidden = data.hidden;
  } else if (data.type === "start") {
    clearTimeout(timer);
    generation += 1;
    folder = data.folder;
    hidden = data.hidden;
    stats = createStats(Date.now());
    game = null;
    poll(generation);
  }
};
