// A battle between two real pages, played by scripts (docs/MULTIPLAYER_PLAN.md, Phase 4): Ash (a headless browser as player 1, his own game) challenges Jeff (the rig's browser, player 2)
// through the partner's menu in the game, Jeff accepts in his, and both press A through the game's own battle (the first menu choices are FIGHT and the first move). Then it checks that
// both games are back on the field (the partner's menu opens on each), and, with `abort`, that a battle called off by Jeff's page closing puts Ash's game back.
//   node tools/two_player/rig.mjs up     (then stop the roaming and trading scripts: Jeff must stand still; this script does it)
//   SOULLINK_ROM=<game file> SOULLINK_OWNER_STATE=<owner.slstate> node tools/two_player/battle_check.mjs [full | abort | both | idle | turn | turnhost | party | notice | noticetrade] [<folder for the pictures>]   (notice: Jeff's game is busy (the game's own Start menu is open) when Ash challenges him, so his game draws the notice's tab instead of opening the menu; turn: one player goes round the menus and never chooses, so the turn clock calls it off after 60 s; idle: nobody presses anything, the server calls the battle off; party: Ash alone opens the party menu in the battle and leaves it with B)
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DIR, JEFF_PORT, config, connect, launchChrome, need, sleep, startPlaying, wipe } from "./lib.mjs";

const mode = process.argv[2] ?? "both";
const out = resolve(process.argv[3] ?? `${DIR}/battle_check`).replaceAll("\\", "/");
mkdirSync(out, { recursive: true });
const cfg = config();
const rom = need("SOULLINK_ROM", "the game file");
const state = need("SOULLINK_OWNER_STATE", "Ash's saved game, a packed .slstate (tools/two_player/make_states.mjs makes one)");
const say = (...parts) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0).padStart(4)}s]`, ...parts);
const T0 = Date.now();

// Jeff must stand still: the scripts that roam and trade for him stop.
for (const name of ["wander", "trader"]) writeFileSync(`${DIR}/${name}.stop`, "");
await sleep(3000);

const port = 9700 + Math.floor(Math.random() * 90);
wipe(`${out}/profile`);
const chrome = launchChrome(port, `${out}/profile`);
const ash = await connect(port);
const jeff = await connect(JEFF_PORT);
await jeff.send("Runtime.enable");

/** What came down each player's line, on sockets of their own (a socket is a page to the server: they are closed before a page is, so that the server sees the player leave). */
const heard = { ash: [], jeff: [] };
const sockets = [];
function listen(name, index) {
  const key = encodeURIComponent(cfg.players[index]).replaceAll("%2F", "/").replaceAll("%3A", ":");
  const line = new WebSocket(`${cfg.url.replace("http", "ws")}/api/ws?key=${key}`, { headers: { Origin: cfg.url, Cookie: `soul_link_session=${cfg.tokens[index]}` } });
  line.onmessage = (event) => { try { const said = JSON.parse(String(event.data)); if (said.t === "battle") { heard[name].push({ ...said, at: Date.now() }); if (said.what !== "answer") say(name, "heard", said.what, said.why ?? ""); } } catch { /* not ours */ } };
  // The server closes a line that says nothing for a while: a ping now and then keeps it (as the page's own does).
  const alive = setInterval(() => { if (line.readyState === 1) line.send('{"t":"ping"}'); }, 20000);
  line.onclose = () => clearInterval(alive);
  sockets.push(line);
}
const closeListeners = () => { for (const line of sockets.splice(0)) { line.onmessage = null; line.close(); } };

/** A picture of both screens of the game. */
const shotGame = async (page, name) => {
  const clip = await page.run("(() => { document.querySelector('.emu-canvas').scrollIntoView({ block: 'center' }); const r = document.querySelector('.emu-canvas').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, scale: 1 }; })()");
  const r = await page.send("Page.captureScreenshot", { format: "png", clip });
  writeFileSync(`${out}/${name}.png`, Buffer.from(r.result.data, "base64"));
};
/** The Start menu's green frame at the top right: a menu of ours (or a message box of the game's) is up. */
const menuUp = (page) => page.run("(() => { const s = document.createElement('canvas'); s.width = 256; s.height = 192; const d = s.getContext('2d'); d.imageSmoothingEnabled = false; const c = document.querySelector('.emu-canvas'); d.drawImage(c, 0, 0, c.width, c.height / 2, 0, 0, 256, 192); const p = d.getImageData(157, 6, 1, 1).data; return Math.abs(p[0] - 165) < 12 && Math.abs(p[1] - 231) < 12; })()");
/** The notice's tab is up on the top screen's top right: its white window covers the left part of the screen at the top, where the game's own Start menu (from x 154) is not (a share of near-white pixels in a patch of it). */
const tabUp = (page) => page.run("(() => { const s = document.createElement('canvas'); s.width = 256; s.height = 192; const d = s.getContext('2d', { willReadFrequently: true }); d.imageSmoothingEnabled = false; const c = document.querySelector('.emu-canvas'); d.drawImage(c, 0, 0, c.width, c.height / 2, 0, 0, 256, 192); const p = d.getImageData(100, 6, 48, 34).data; let white = 0; for (let i = 0; i < p.length; i += 4) if (Math.min(p[i], p[i + 1], p[i + 2]) > 225) white++; return white / (p.length / 4) > 0.45; })()");
const press = async (page, code, hold = 120, after = 350) => { await page.focusGame(); await page.tap(code, hold, after); };
/** The bottom screen is the green party panel (the party menu is up). */
const green = (page) => page.run("(() => { const s = document.createElement('canvas'); s.width = 256; s.height = 192; const d = s.getContext('2d'); d.imageSmoothingEnabled = false; const c = document.querySelector('.emu-canvas'); d.drawImage(c, 0, c.height / 2, c.width, c.height / 2, 0, 0, 256, 192); const p = d.getImageData(128, 96, 1, 1).data; return p[1] > p[0] * 1.4 && p[1] > p[2] * 1.2 && p[1] > 80; })()");
/** The party list is up on the bottom screen (its message box, "Choose a Pokémon.", is white at this point; the command menu has a blue button there and the waiting screen is black). */
const partyList = (page) => page.run("(() => { const s = document.createElement('canvas'); s.width = 256; s.height = 192; const d = s.getContext('2d'); d.imageSmoothingEnabled = false; const c = document.querySelector('.emu-canvas'); d.drawImage(c, 0, c.height / 2, c.width, c.height / 2, 0, 0, 256, 192); const p = d.getImageData(150, 178, 1, 1).data; return p[0] > 215 && p[1] > 215 && p[2] > 215; })()");
const openMenu = (page) => page.clickText(".emu-panel button", "their party and trading");
const waitFor = async (what, check, ms) => { for (const start = Date.now(); Date.now() - start < ms; await sleep(250)) if (await check()) return true; say("gave up waiting for", what); return false; };
const results = [];
const check = (name, ok, more = "") => { results.push({ name, ok }); say(ok ? "PASS" : "FAIL", name, more); };

try {
  await startPlaying(ash, { url: cfg.url, token: cfg.tokens[0], rom, state });
  await sleep(3000);
  say("Ash is playing; Jeff's page:", await jeff.run("document.querySelector('.emu-panel')?.dataset.playing"));
  listen("ash", 0);
  listen("jeff", 1);

  /** Ash opens the partner's menu, goes to BATTLE and presses A; Jeff's menu opens by itself on the challenge and he accepts. Resolves when the battle is on (a `start` came to both). */
  async function challenge(tag) {
    heard.ash.length = 0; heard.jeff.length = 0;
    await openMenu(ash);
    check(`${tag}: the partner's menu opens`, await waitFor("Ash's menu", () => menuUp(ash), 6000));
    await shotGame(ash, `${tag}-1-ash-menu`);
    await press(ash, "ArrowDown"); await press(ash, "ArrowDown");
    await shotGame(ash, `${tag}-2-ash-battle-entry`);
    await press(ash, "KeyX", 120, 1500);
    await shotGame(ash, `${tag}-3-ash-asking`);
    check(`${tag}: Jeff's menu opens on the challenge by itself`, await waitFor("Jeff's menu", () => menuUp(jeff), 8000));
    await shotGame(jeff, `${tag}-4-jeff-asked`);
    await press(jeff, "KeyX", 120, 800); // ACCEPT
    const began = await waitFor("start", () => heard.ash.some((s) => s.what === "start") && heard.jeff.some((s) => s.what === "start"), 12000);
    check(`${tag}: the battle starts for both`, began);
    return began;
  }

  /** Both press A through the battle (and, now and then, Right then A, which sends out the next Pokémon of a party menu). Ends when nothing has been answered for `quiet` seconds. */
  async function play(tag, { seconds, quiet = 30, between } = {}) {
    const began = Date.now();
    let last = Date.now();
    let lastUnstick = 0;
    let unsticks = 0;
    let seen = 0;
    for (let n = 0; Date.now() - began < seconds * 1000; n++) {
      for (const [page, name] of [[ash, "ash"], [jeff, "jeff"]]) {
        // Right only in a party menu that cannot be left (a faint's replacement): in the command menu it would move the cursor to POKéMON, and the A after it would go round the party menu for ever.
        if (n % 14 === 13 && await partyList(page)) { await press(page, "ArrowRight", 110, 150); }
        // B backs out of a menu that A and Right wandered into (the party menu opened on purpose: nothing there is a faint's replacement, which cannot be left).
        if (n % 14 === 5 || n % 14 === 9) await press(page, "KeyZ", 110, 120);
        await press(page, "KeyX", 110, 120);
        void name;
      }
      const answered = heard.ash.filter((s) => s.what === "answer").length + heard.jeff.filter((s) => s.what === "answer").length;
      if (answered !== seen) { seen = answered; last = Date.now(); }
      // A mash of A cannot leave a party menu (B backs out one level, then the next A goes in again), and the battle waits for that player as a real one would: three B presses a second apart leave it (a faint's replacement cannot be left, and nothing happens there).
      if (seen >= 2 && Date.now() - last > 8000 && Date.now() - lastUnstick > 8000) {
        lastUnstick = Date.now();
        unsticks++;
        // A second apart: the party menu takes about half a second to change screens and a press in between is lost (a person waits for the screen too).
        for (const page of [ash, jeff]) { for (let i = 0; i < 3; i++) { await press(page, "KeyZ", 110, 1000); if (unsticks <= 2) await shotGame(page, `${tag}-unstick${unsticks}-${page === ash ? "ash" : "jeff"}-B${i + 1}`); } }
        say(tag, "no answer for 8 s: B pressed three times, a second apart, on both pages");
      }
      if (heard.ash.some((s) => s.what === "abort") || heard.jeff.some((s) => s.what === "abort")) { say("an abort came"); break; }
      if (n % 30 === 0) {
        await shotGame(ash, `${tag}-ash-${String(n).padStart(4, "0")}`); await shotGame(jeff, `${tag}-jeff-${String(n).padStart(4, "0")}`);
        // How the game is running (two browsers, a server and these scripts share one computer, so this is the worst case): frames a second against 60, and the cost of a frame.
        const stats = (page) => page.run("JSON.stringify((() => { const s = window.__emuStats; return s && { fps: Math.round(s.fps), ratio: Math.round(s.ratio * 100) / 100, lagging: s.lagging, frameMs: s.cost && Math.round(s.cost.frame * 100) / 100 }; })())");
        say(tag, "speed: Ash", await stats(ash), "Jeff", await stats(jeff));
      }
      if (between) await between(n, Date.now() - began);
      if (seen >= 4 && Date.now() - last > quiet * 1000) { say("quiet for", quiet, "s after", seen, "answers"); break; }
    }
    say(tag, "answers: ash", heard.ash.filter((s) => s.what === "answer").length, "heard by Ash;", heard.jeff.filter((s) => s.what === "answer").length, "heard by Jeff");
    return seen;
  }

  /** The field is alive on a page: the partner's menu opens again (the game is idle on the field), and closes. */
  async function fieldAlive(page, tag, settle = 4) {
    // (`settle` presses of A first clear a message box; beside the partner an extra A opens the partner's menu, so a page already past its box passes 0.)
    for (let i = 0; i < settle; i++) { await press(page, "KeyX", 110, 500); }
    await sleep(500);
    await openMenu(page);
    const up = await waitFor(`${tag}'s menu after the battle`, () => menuUp(page), 6000);
    await shotGame(page, `${tag}-field`);
    if (up) await press(page, "KeyZ", 110, 600);
    return up;
  }

  if (mode === "turn" || mode === "turnhost") {
    // `turnhost`: the other way round (Ash, the host, goes round the menus and Jeff chooses): the host's time begins when the guest has chosen, on both pages.
    const hostStalls = mode === "turnhost";
    const bouncer = hostStalls ? ash : jeff;
    const chooser = hostStalls ? jeff : ash;
    // The turn clock: Ash chooses (A, A: FIGHT and the first move) and waits; Jeff goes round the menus (A to FIGHT, B back out, a second apart) and never chooses. Each page shows the clock
    // (Ash's: Jeff's move, Jeff's: Your move), and when Jeff's 60 seconds are out his page calls the battle off for both, each in their own words, and both games are put back.
    if (!(await challenge("turn"))) throw new Error("the battle did not start");
    const began = Date.now();
    let shot = false;
    for (let n = 0; Date.now() - began < 130000; n++) {
      if (heard.ash.some((s) => s.what === "abort") && heard.jeff.some((s) => s.what === "abort")) break;
      await press(chooser, "KeyX", 110, 150);
      await press(bouncer, n % 2 === 0 ? "KeyX" : "KeyZ", 110, 750);
      if (!shot && Date.now() - began > 30000) { shot = true; await shotGame(ash, "turn-ash-30s"); await shotGame(jeff, "turn-jeff-30s"); }
      if (n % 20 === 19) { await shotGame(ash, `turn-ash-n${n}`); }
    }
    const took = Math.round((Date.now() - began) / 1000);
    const why = heard.ash.find((s) => s.what === "abort")?.why;
    say("called off after", took, "s:", why);
    check(`${mode}: the battle is called off for both once a turn ran out`, heard.ash.some((s) => s.what === "abort") && heard.jeff.some((s) => s.what === "abort"));
    check(`${mode}: the code names the side that did not choose (${hostStalls ? "Ash, battler 0" : "Jeff, battler 1"})`, why === (hostStalls ? "turn:0" : "turn:1"));
    check(`${mode}: it took about the turn's 60 seconds`, took >= 55 && took <= 110, `(${took} s)`);
    await sleep(2500);
    await shotGame(ash, "turn-ash-after"); await shotGame(jeff, "turn-jeff-after");
    await press(ash, "KeyX", 110, 800); await press(jeff, "KeyX", 110, 800);
    check("turn: Ash's game is on the field again", await fieldAlive(ash, "turn-ash", 0));
    check("turn: Jeff's game is on the field again", await fieldAlive(jeff, "turn-jeff", 0));
  }

  if (mode === "idle") {
    // A partner who walks away: the battle begins and nobody presses anything. The server calls it off for both once nothing has come for IDLE_SECONDS (150), on the next ping.
    if (!(await challenge("idle"))) throw new Error("the battle did not start");
    const began = Date.now();
    const called = await waitFor("the server to call the battle off", () => heard.ash.some((s) => s.what === "abort") && heard.jeff.some((s) => s.what === "abort"), 240000);
    say("called off after", Math.round((Date.now() - began) / 1000), "s:", heard.ash.find((s) => s.what === "abort")?.why);
    check("idle: a battle nobody plays is called off for both", called);
    await sleep(3000);
    await shotGame(ash, "idle-ash-after"); await shotGame(jeff, "idle-jeff-after");
    await press(ash, "KeyX", 110, 800); await press(jeff, "KeyX", 110, 800);
    check("idle: Ash's game is on the field again", await fieldAlive(ash, "idle-ash", 0));
    check("idle: Jeff's game is on the field again", await fieldAlive(jeff, "idle-jeff", 0));
  }

  if (mode === "notice") {
    // The notice's tab (partnerNotice.ts, ui.ts drawNotice): Jeff's game is busy (the game's own Start menu is open: the field is not free), Ash challenges him, and Jeff's game must not open the
    // partner menu by itself but draw a tab saying so; when his game is free again the tab's second line says which key answers; the key opens the menu on the challenge and the tab goes.
    await press(jeff, "KeyS", 120, 1200);
    await shotGame(jeff, "notice-0-jeff-start-menu");
    heard.ash.length = 0; heard.jeff.length = 0;
    await openMenu(ash);
    check("notice: Ash's partner menu opens", await waitFor("Ash's menu", () => menuUp(ash), 6000));
    await press(ash, "ArrowDown"); await press(ash, "ArrowDown");
    await press(ash, "KeyX", 120, 1500);
    await sleep(500);
    await shotGame(jeff, "notice-1-jeff-busy-0.5s");
    const early = await tabUp(jeff);
    await sleep(1500);
    await shotGame(jeff, "notice-2-jeff-busy-2s");
    check("notice: the challenge came to Jeff's page", heard.jeff.some((s) => s.what === "challenged"));
    check("notice: no tab over the game's own Start menu while it is open", !early && !(await tabUp(jeff)));
    // The game is free again (B closes the Start menu): the tab slides in, with the key that answers.
    await press(jeff, "KeyZ", 120, 300);
    check("notice: the tab comes in when the game is free", await waitFor("the tab", () => tabUp(jeff), 3000));
    await sleep(500);
    await shotGame(jeff, "notice-3-jeff-free");
    // The key opens the partner menu on the challenge, and the tab goes under it.
    await press(jeff, "KeyT", 120, 1200);
    await shotGame(jeff, "notice-4-jeff-menu");
    check("notice: the key opens the menu on the challenge", await waitFor("Jeff's menu", () => menuUp(jeff), 4000) && !(await tabUp(jeff)));
    // DECLINE: Ash is told, the tab does not come back.
    await press(jeff, "ArrowDown"); await press(jeff, "KeyX", 120, 1500);
    await shotGame(jeff, "notice-5-jeff-declined");
    await shotGame(ash, "notice-6-ash-told");
    check("notice: Ash was told it was declined", heard.ash.some((s) => s.what === "declined"));
    // The player has answered it: closing the menu leaves no tab.
    await press(jeff, "KeyZ", 120, 1500);
    check("notice: no tab after the challenge was answered", !(await tabUp(jeff)));
  }

  if (mode === "noticetrade") {
    // The same for an offer to trade: Ash offers his second Pokémon while Jeff's game is busy (his Start menu is open); Jeff's game draws the tab (the trade's icon) and does not open the menu.
    await press(jeff, "KeyS", 120, 1200);
    await openMenu(ash);
    check("noticetrade: Ash's partner menu opens", await waitFor("Ash's menu", () => menuUp(ash), 6000));
    await press(ash, "KeyX", 120, 1200); // TRADE: where is the Pokémon (PARTY, BOXES)
    await press(ash, "KeyX", 120, 3500); // PARTY: the game's own party screen
    await shotGame(ash, "nt-1-ash-party");
    await press(ash, "ArrowRight", 120, 800); // the second Pokémon (the first, with its flags, is one the game keeps)
    await press(ash, "KeyX", 120, 2500);
    await shotGame(ash, "nt-2-ash-chosen");
    await press(ash, "ArrowDown", 120, 500); // SUMMARY, TRADE, CANCEL: TRADE
    await press(ash, "KeyX", 120, 2500); // offer it
    await shotGame(ash, "nt-3-ash-offered");
    await sleep(1000);
    await shotGame(jeff, "nt-4-jeff-busy");
    check("noticetrade: no tab over the game's own Start menu while it is open, and the offer did not open our menu", !(await tabUp(jeff)));
    await press(jeff, "KeyZ", 120, 300);
    check("noticetrade: the tab comes in when the game is free", await waitFor("the tab", () => tabUp(jeff), 3000));
    await sleep(500);
    await shotGame(jeff, "nt-5-jeff-free");
    await press(jeff, "KeyT", 120, 1500);
    await shotGame(jeff, "nt-6-jeff-menu");
    check("noticetrade: the key opens the menu on the offer and the tab goes", (await menuUp(jeff)) && !(await tabUp(jeff)));
  }

  if (mode === "party") {
    // Diagnosis: Ash alone goes into the party menu (Right, then A, until the bottom screen is the green party panel) and presses B there, a picture after each press.
    await challenge("party");
    let inParty = false;
    for (let i = 0; i < 60 && !inParty; i++) {
      await press(jeff, "KeyX", 110, 200); // Jeff goes through his own intro and his first menus, which Ash's game seems to wait for
      await press(ash, "KeyX", 110, 500);
      if (i % 3 === 2) await press(ash, "ArrowRight", 110, 300);
      inParty = await green(ash);
      if (i % 4 === 0) await shotGame(ash, `party-find-${String(i).padStart(2, "0")}`);
    }
    say("the party menu is up on Ash:", inParty);
    await shotGame(ash, "party-A-menu");
    for (let i = 1; i <= 6; i++) {
      await press(ash, "KeyZ", i <= 3 ? 110 : 300, 900);
      await shotGame(ash, `party-B${i}`);
      say("after B", i, "party panel still up:", await green(ash));
    }
    check("party: B leaves the party menu", !(await green(ash)));
  }

  if (mode === "full" || mode === "both") {
    await challenge("full");
    await sleep(2000);
    await shotGame(ash, "full-5-ash-begun"); await shotGame(jeff, "full-5-jeff-begun");
    let tried = false;
    const answered = await play("full", {
      seconds: Number(process.env.BATTLE_SECONDS) || 480,
      between: async (n, ms) => {
        // A save state loaded in the middle of a battle is refused (the game goes on).
        if (!tried && ms > 25000) {
          tried = true;
          await ash.clickText(".emu-panel button", "Saves");
          await sleep(800);
          await shotGame(ash, "full-6-ash-saves");
          const loaded = await ash.clickText("dialog button", "Load");
          await sleep(1500);
          say("tried to load a state in the battle: clicked", loaded, "| dialogs:", await ash.run("JSON.stringify([...document.querySelectorAll('dialog')].filter((d) => d.open).map((d) => d.innerText.split(String.fromCharCode(10)).join(' | ').slice(0, 200)))"));
          // Closed as a person closes it (Escape): the page holds the game while a dialog is open and lets it go when it closes.
          await ash.tap("Escape", 100, 800);
          say("dialogs after Escape:", await ash.run("[...document.querySelectorAll('dialog')].filter((d) => d.open).length"), "| the page says:", await ash.run("document.querySelector('.emu-panel')?.innerText.split(String.fromCharCode(10)).join(' | ').slice(-200)"));
          await shotGame(ash, "full-7-ash-after-load");
        }
      },
    });
    check("full: answers went both ways", heard.ash.some((s) => s.what === "answer") && heard.jeff.some((s) => s.what === "answer"), `(${answered})`);
    check("full: no abort", !heard.ash.some((s) => s.what === "abort") && !heard.jeff.some((s) => s.what === "abort"));
    await sleep(6000);
    check("full: Ash's game is on the field again", await fieldAlive(ash, "full-ash"));
    check("full: Jeff's game is on the field again", await fieldAlive(jeff, "full-jeff"));
  }

  if (mode === "abort" || mode === "both") {
    // Judged only when a battle really began (a box that says "Waiting for Jeff" lights the same pixel as a message does, and the server's word that a player left reads the same).
    if (!(await challenge("abort"))) throw new Error("the second battle did not start, so nothing was called off");
    await sleep(2000);
    const answered = await play("abort", { seconds: 14, quiet: 999 });
    check("abort: the battle was being played when it was called off", answered >= 2, `(${answered} answers)`);
    // Jeff's page goes away in the middle of it: the sockets of this script first (a socket is a page to the server), then the page.
    closeListeners();
    await jeff.send("Page.navigate", { url: "about:blank" });
    say("Jeff's page closed");
    await sleep(6000);
    await shotGame(ash, "abort-7-ash-after");
    // Ash's game is put back to the moment before the battle began: a message says why, and the field is alive.
    check("abort: Ash is told in the game's message box", await waitFor("Ash's message", () => menuUp(ash), 8000));
    await press(ash, "KeyX", 110, 800);
    await sleep(500);
    check("abort: Ash's game is on the field again", await fieldAlive(ash, "abort-ash"));
  }
} catch (problem) {
  say("FAILED", problem);
  results.push({ name: "the script ran", ok: false });
} finally {
  say("errors Ash:", JSON.stringify(ash.logs.slice(0, 6)));
  say("errors Jeff:", JSON.stringify(jeff.logs.slice(0, 6)));
  closeListeners();
  ash.close();
  jeff.close();
  chrome.kill();
  say(results.every((r) => r.ok) && results.length ? "ALL PASS" : "NOT ALL PASS", `${results.filter((r) => r.ok).length}/${results.length}`);
}
process.exit(0);
