"use strict";

const REPORT_KEY = "file-test-report";
const byId = (id) => document.getElementById(id);
let worker = null;
let latestReport = "";
let access = null; // how folder access was obtained
const events = [];

function logEvent(text) {
  events.push(`${new Date().toLocaleTimeString()} ${text}`);
  if (events.length > 100) events.shift();
}

// The folder handle is kept in IndexedDB so a reload can try to reuse it.
function database(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("file-test", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("handles");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const transaction = open.result.transaction("handles", mode);
      const request = action(transaction.objectStore("handles"));
      transaction.oncomplete = () => { open.result.close(); resolve(request.result); };
      transaction.onerror = () => reject(transaction.error);
    };
  });
}

function setStatus(text, kind = "") {
  byId("status").textContent = text;
  byId("status").className = `box ${kind}`;
}

// Accept either the runtime folder or the project folder containing it.
async function findRuntime(folder) {
  try {
    await folder.getFileHandle("snapshot.json");
    return folder;
  } catch {
    try {
      return await folder.getDirectoryHandle("runtime");
    } catch {
      return folder;
    }
  }
}

function start(folder) {
  worker ??= createWorker();
  logEvent(`started (${access})`);
  worker.postMessage({ type: "start", folder, hidden: document.hidden });
  setStatus("Connected. Waiting for snapshot.json…");
}

function createWorker() {
  const created = new Worker("worker.js");
  created.onmessage = ({ data }) => show(data);
  created.onerror = (event) => setStatus(`The test failed: ${event.message}`, "bad");
  return created;
}

function show({ summary, game, problem, snapshotAgeMs }) {
  if (problem === "denied") {
    setStatus("Folder access was lost. Reload the page and reconnect.", "bad");
  } else if (!game) {
    setStatus("Connected, but there is no snapshot.json yet. Run the Lua script.");
  } else {
    const age = Math.round(snapshotAgeMs / 1000);
    const fresh = age <= 15;
    setStatus(
      `Reading ${game.code} (${game.state}). Latest snapshot is ${age}s old.`
        + (fresh ? "" : " Is the game running and unpaused?"),
      fresh && game.state === "ok" ? "good" : "",
    );
  }

  const { verdict } = summary;
  byId("verdict").textContent = verdict.text;
  byId("verdict").className = `box ${{ pass: "good", problem: "bad" }[verdict.result] || ""}`;

  const rows = [
    ["Minutes tested", "minutes"],
    ["New snapshots seen", "snapshots"],
    ["Snapshots skipped", "skipped"],
    ["Typical delay (s)", "typicalDelaySeconds"],
    ["95% noticed within (s)", "delay95Seconds"],
    ["Worst delay (s)", "worstDelaySeconds"],
    ["Longest pause between reads (s)", "worstReadGapSeconds"],
    ["Pauses over 5s", "gapsOver5Seconds"],
  ];
  byId("results").replaceChildren(...rows.map(([label, key]) => {
    const row = document.createElement("tr");
    for (const value of [label, summary.visible[key] ?? "–", summary.hidden[key] ?? "–"]) {
      row.insertCell().textContent = value;
    }
    return row;
  }));
  const errors = summary.errors;
  byId("totals").textContent =
    `Data changed ${summary.dataChanges} times (${summary.changedMegabytes} MB if uploaded). `
    + `Read errors: ${errors.missing} file busy or missing, ${errors.partial} incomplete, `
    + `${errors.denied} access lost, ${errors.other} other.`;

  // The report holds no names, file paths or game data.
  latestReport = JSON.stringify(
    { savedAt: new Date().toISOString(), browser: navigator.userAgent, access, ...summary, events },
    null, 1,
  );
  byId("report").textContent = latestReport;
  localStorage.setItem(REPORT_KEY, latestReport);
}

byId("choose").addEventListener("click", async () => {
  try {
    const picked = await showDirectoryPicker({ id: "soul-link-runtime", mode: "read" });
    const folder = await findRuntime(picked);
    access = "chose the folder";
    start(folder);
    await database("readwrite", (store) => store.put(folder, "runtime"));
  } catch (error) {
    if (error.name !== "AbortError") setStatus(`Could not open the folder: ${error.message}`, "bad");
  }
});

async function offerReconnect() {
  const folder = await database("readonly", (store) => store.get("runtime"));
  if (!folder) return;
  const before = await folder.queryPermission({ mode: "read" });
  const button = byId("reconnect");
  button.hidden = false;
  setStatus(`A folder was used before. Access after loading: ${before}.`);
  button.addEventListener("click", async () => {
    const result = before === "granted" ? before : await folder.requestPermission({ mode: "read" });
    if (result !== "granted") {
      setStatus("Access was not allowed.", "bad");
      return;
    }
    access = before === "granted"
      ? "reconnected, access was already allowed"
      : "reconnected, browser asked for permission again";
    start(folder);
  });
}

document.addEventListener("visibilitychange", () => {
  logEvent(document.hidden ? "tab hidden" : "tab visible");
  worker?.postMessage({ type: "visibility", hidden: document.hidden });
});
// Browsers may freeze a hidden tab entirely, which stops the worker too.
document.addEventListener("freeze", () => logEvent("page frozen by the browser"));
document.addEventListener("resume", () => logEvent("page resumed"));

byId("copy").addEventListener("click", async () => {
  const text = [latestReport, byId("previous").textContent].filter(Boolean).join("\n\nPREVIOUS:\n");
  try {
    await navigator.clipboard.writeText(text);
    byId("copy").textContent = "Copied";
  } catch {
    byId("copy").textContent = "Copy failed. Select the text below.";
  }
});

const previous = localStorage.getItem(REPORT_KEY);
if (previous) {
  byId("previous-section").hidden = false;
  byId("previous").textContent =
    (document.wasDiscarded ? "The browser discarded this tab to save memory.\n" : "") + previous;
}

if (!("showDirectoryPicker" in window)) {
  byId("choose").disabled = true;
  setStatus("This browser cannot open folders. Use desktop Chrome or Edge.", "bad");
} else {
  offerReconnect().catch((error) => setStatus(`Could not restore the folder: ${error.message}`, "bad"));
}
