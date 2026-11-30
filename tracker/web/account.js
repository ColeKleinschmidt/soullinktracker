"use strict";
// Signing in, creating or joining a run, and choosing which screen to show.

(() => {
  const byId = (id) => document.getElementById(id);
  // How often to look for a partner joining, or the account changing in another tab.
  const REFRESH_MS = 5000;
  const SIGN_IN_PROBLEMS = {
    cancelled: "Sign-in was cancelled.",
    expired: "That sign-in attempt expired. Try again.",
    failed: "Discord sign-in failed. Try again in a moment.",
  };
  let shownPlayer = null;
  let shownRun = null;

  function notify(text) {
    byId("notice").textContent = text;
    byId("notice").hidden = !text;
  }

  async function post(path, body) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "X-Soul-Link": "1", "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.detail || `The server refused the request (${response.status}).`);
    }
  }

  // Reloading afterwards guarantees nothing from the old account or run remains.
  async function change(path, body) {
    notify("");
    try {
      await post(path, body);
      location.reload();
    } catch (error) {
      notify(error.message);
    }
  }

  async function getMe() {
    const response = await fetch("/api/me", { cache: "no-store" });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.detail || "The server is not responding.");
    }
    return response.json();
  }

  function drawRun(run) {
    const description = JSON.stringify(run);
    // Leave the page alone unless something changed, so the code stays selectable.
    if (description === shownRun) return;
    shownRun = description;
    byId("run-title").textContent = run.name;
    byId("players").replaceChildren(...run.players.map((player) => {
      const item = document.createElement("li");
      if (player.avatar_url) {
        const image = document.createElement("img");
        image.className = "avatar";
        image.alt = "";
        image.src = player.avatar_url;
        item.append(image);
      }
      item.append(player.you ? `${player.name} (you)` : player.name);
      return item;
    }));
    byId("invite").hidden = !run.invite;
    byId("invite-value").textContent = run.invite || "";
  }

  async function refresh() {
    try {
      const me = await getMe();
      if (me.player !== shownPlayer) {
        location.reload();
        return;
      }
      drawRun(me.run);
    } catch {
      // The dashboard's own status line reports an unreachable server.
    }
    setTimeout(refresh, REFRESH_MS);
  }

  async function load() {
    const problem = SIGN_IN_PROBLEMS[new URLSearchParams(location.search).get("signin")];
    if (location.search) history.replaceState(null, "", "/");
    if (problem) notify(problem);

    let me;
    try {
      me = await getMe();
    } catch (error) {
      notify(`${error.message} Retrying.`);
      setTimeout(load, REFRESH_MS);
      return;
    }
    if (!problem) notify("");
    if (!me.user) {
      byId("signed-out").hidden = false;
      return;
    }
    byId("account").hidden = false;
    byId("user-name").textContent = me.user.name;
    if (me.user.avatar_url) {
      byId("avatar").src = me.user.avatar_url;
      byId("avatar").hidden = false;
    }
    if (!me.run) {
      byId("no-run").hidden = false;
      return;
    }
    shownPlayer = me.player;
    byId("run").hidden = false;
    drawRun(me.run);
    window.startConnecting(me.player);
    window.startDashboard();
    setTimeout(refresh, REFRESH_MS);
  }

  byId("sign-out").addEventListener("click", () => change("/auth/logout"));
  byId("create-form").addEventListener("submit", (event) => {
    event.preventDefault();
    change("/api/runs", { name: byId("run-name").value });
  });
  byId("join-form").addEventListener("submit", (event) => {
    event.preventDefault();
    change("/api/runs/join", { code: byId("invite-code").value });
  });
  byId("leave-run").addEventListener("click", () => {
    const alone = byId("players").children.length === 1;
    const warning = alone
      ? "You are the only player, so leaving deletes this run. You cannot return to it."
      : "Leave this run? To come back you will need the new invite code from your partner.";
    if (confirm(warning)) change("/api/runs/leave");
  });
  byId("copy-invite").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(byId("invite-value").textContent);
      byId("copy-invite").textContent = "Copied";
      setTimeout(() => { byId("copy-invite").textContent = "Copy"; }, 2000);
    } catch {
      notify("Could not copy. Select the code and copy it yourself.");
    }
  });

  load();
})();
