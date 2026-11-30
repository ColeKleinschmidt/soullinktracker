"use strict";
// Lets the player choose the folder the Lua script writes to.

(() => {
  const chooseButton = document.getElementById("choose");
  const reconnectButton = document.getElementById("reconnect");
  const line = document.getElementById("sync");
  let worker = null;
  let player = null;
  // Each account remembers its own folder.
  const folderKey = () => `runtime:${player.split("/")[1]}`;

  const say = (text) => { line.textContent = text; };

  // The folder handle is kept in IndexedDB so later visits can reuse it.
  function database(mode, action) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("soul-link", 1);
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

  function describe({ hasFile, fileAgeSeconds, pending, problem, fileError }) {
    if (fileError) return "Folder access was lost. Reload the page and reconnect.";
    if (problem) return problem;
    if (!hasFile) return "Folder connected. No snapshot.json yet: run the Lua script.";
    if (fileAgeSeconds > 15) return "Folder connected. Waiting for the game to write new data.";
    return pending ? "Folder connected. Sending changes…" : "Folder connected and up to date.";
  }

  function start(folder) {
    if (!worker) {
      worker = new Worker("sync-worker.js");
      worker.onmessage = ({ data }) => say(describe(data));
      worker.onerror = (event) => say(`Reading stopped: ${event.message}`);
    }
    worker.postMessage({ type: "start", folder, player });
    reconnectButton.hidden = true;
    chooseButton.textContent = "Change folder";
    say("Connecting…");
  }

  chooseButton.addEventListener("click", async () => {
    try {
      const picked = await showDirectoryPicker({ id: "soul-link-runtime", mode: "read" });
      const folder = await findRuntime(picked);
      start(folder);
      await database("readwrite", (store) => store.put(folder, folderKey()));
    } catch (error) {
      if (error.name !== "AbortError") say(`Could not open the folder: ${error.message}`);
    }
  });

  async function restore() {
    const folder = await database("readonly", (store) => store.get(folderKey()));
    if (!folder) return;
    if (await folder.queryPermission({ mode: "read" }) === "granted") {
      start(folder);
      return;
    }
    reconnectButton.hidden = false;
    reconnectButton.addEventListener("click", async () => {
      if (await folder.requestPermission({ mode: "read" }) === "granted") start(folder);
      else say("Access was not allowed.");
    });
    say("Click Reconnect to allow access to your game folder again.");
  }

  window.startConnecting = (playerKey) => {
    player = playerKey;
    if (!("showDirectoryPicker" in window)) {
      chooseButton.disabled = true;
      say("To send your game data, use desktop Chrome or Edge.");
    } else {
      restore().catch((error) => say(`Could not restore the folder: ${error.message}`));
    }
  };
})();
