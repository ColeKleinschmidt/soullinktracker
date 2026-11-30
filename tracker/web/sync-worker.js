"use strict";
// Reads the snapshot and uploads it from a background worker, which browsers
// slow down less than timers on a hidden page.

importScripts("sync.js");

const POLL_MS = 1000;
const REQUEST_TIMEOUT_MS = 15000;
let folder = null;
let player = null;
let sync = null;
let timer = null;
let generation = 0;

async function hash(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function gzip(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

async function send(path, { contentId, age, body }) {
  const headers = {
    "X-Soul-Link": "1",
    // The server refuses the data if this browser has since changed account or run.
    "X-Player": player,
    "X-Content-Id": contentId,
    "X-Snapshot-Age": age.toFixed(1),
  };
  const options = { method: "POST", headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers["Content-Encoding"] = "gzip";
    options.body = await gzip(body);
  }
  const response = await fetch(path, options);
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

async function poll(run) {
  const current = sync;
  let fileError = null;
  try {
    // Look the file up every time, because each write creates a new file.
    const handle = await folder.getFileHandle("snapshot.json");
    const file = await handle.getFile();
    await current.observe(await file.text(), file.lastModified);
  } catch (error) {
    // The file is briefly missing while the Lua script replaces it.
    if (error.name !== "NotFoundError" && error.name !== "NotReadableError") fileError = error.name;
  }
  await current.tick(Date.now());
  if (run !== generation) return;
  postMessage({ ...current.status(Date.now()), fileError });
  timer = setTimeout(poll, POLL_MS, run);
}

onmessage = ({ data }) => {
  if (data.type !== "start") return;
  clearTimeout(timer);
  generation += 1;
  folder = data.folder;
  player = data.player;
  sync = createSync({ send, hash });
  poll(generation);
};
