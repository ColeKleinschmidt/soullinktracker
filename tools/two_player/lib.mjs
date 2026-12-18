// Shared by the scripts in this folder (tools/two_player/README.md): where things live, a headless Chrome, and a small DevTools client that presses keys, clicks, loads files and
// reads the page. Nothing here is part of the app.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Where the server's config.json, Jeff's browser profile, the stop files and the logs live. An ABSOLUTE folder: headless Chrome exits silently on a relative --user-data-dir. */
export const DIR = resolve(process.env.SOULLINK_TWO_DIR ?? `${tmpdir()}/soullink-two-player`).replaceAll("\\", "/");
/** The debugging port of Jeff's browser. */
export const JEFF_PORT = Number(process.env.JEFF_PORT ?? 9801);
export const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";

/** The server's own account of itself (url, the two sign-in tokens, the two players' keys, its process id): written by server.py when it is ready. */
export const config = () => JSON.parse(readFileSync(`${DIR}/config.json`, "utf8"));

/** An environment variable that must be set (a game file, a save), or the script says what it needs and stops. */
export function need(name, what) {
  const value = process.env[name];
  if (!value) { console.error(`Set ${name}: ${what}`); process.exit(2); }
  return value.replaceAll("\\", "/");
}

const VK = { Enter: 13, Tab: 9, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
const keyOf = (code) => (code.startsWith("Key") ? code.slice(3).toLowerCase() : code);
const vkOf = (code) => VK[code] ?? keyOf(code).toUpperCase().charCodeAt(0);

/** Starts a headless, muted Chrome (the game's sound would play out loud otherwise) with its own profile folder. */
export function launchChrome(port, profile, { detached = false, width = 1500, height = 1000 } = {}) {
  mkdirSync(profile, { recursive: true });
  const chrome = spawn(CHROME, ["--headless=new", "--mute-audio", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`,
    "--autoplay-policy=no-user-gesture-required", "about:blank"], { detached, windowsHide: true, stdio: "ignore" });
  if (detached) chrome.unref();
  return chrome;
}

/** Whether a Chrome is answering on the port. */
export const isUp = (port) => fetch(`http://127.0.0.1:${port}/json`).then(() => true, () => false);

/** Connects to the first page of the Chrome on `port`. */
export async function connect(port) {
  let targets = [];
  for (let i = 0; i < 60; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.find((t) => t.type === "page")) break; } catch { /* not up yet */ }
    await sleep(200);
  }
  const page = targets.find((t) => t.type === "page");
  if (!page) throw new Error(`no browser page on port ${port}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const waiting = new Map();
  /** What the page threw, newest last. */
  const logs = [];
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
    if (m.method === "Runtime.exceptionThrown") logs.push(`EXC ${(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text ?? "").slice(0, 200)}`);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") logs.push(`err ${m.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 200)}`);
  };
  const send = (method, params = {}) => new Promise((resolve) => { const n = ++id; waiting.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
  /** Runs a script in the page and gives back its value ("EXC ..." when it threw). */
  const run = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) return "EXC " + (r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  /** A key down or up. `code` is a KeyboardEvent.code (KeyX is the game's A, KeyZ its B, arrows move). */
  const key = (code, down) => send("Input.dispatchKeyEvent", { type: down ? "keyDown" : "keyUp", code, key: keyOf(code), windowsVirtualKeyCode: vkOf(code) });
  /** Presses a key for `hold` ms (a game needs 2+ frames) and waits `after` ms. */
  const tap = async (code, hold = 130, after = 0) => { await key(code, true); await sleep(hold); await key(code, false); if (after) await sleep(after); };
  const focusGame = () => run("document.querySelector('.emu-canvas')?.focus()");
  const click = async (x, y) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  };
  /** Clicks the first element of the selector whose text or aria-label has `text`. */
  const clickText = async (selector, text) => {
    const ok = await run(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.textContent.includes(${JSON.stringify(text)}) || (x.getAttribute('aria-label') || '').includes(${JSON.stringify(text)})); if (!e) return false; e.click(); return true; })()`);
    await sleep(300);
    return ok;
  };
  /** Gives a file input a file from disk (the page cannot be handed one any other way). */
  const setFile = async (selector, path) => {
    const doc = await send("DOM.getDocument", { depth: 0 });
    const node = await send("DOM.querySelector", { nodeId: doc.result.root.nodeId, selector });
    await send("DOM.setFileInputFiles", { nodeId: node.result.nodeId, files: [path] });
  };
  /** The game's canvas on the page: [left, top, width, height] (scrolled into view first). */
  const canvasRect = async () => JSON.parse(await run("(() => { const c = document.querySelector('.emu-canvas'); c.scrollIntoView({ block: 'center' }); const r = c.getBoundingClientRect(); return JSON.stringify([r.left, r.top, r.width, r.height]); })()"));
  /** A screenshot of the whole page as PNG bytes. */
  const shot = async () => Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64");
  return { send, run, key, tap, focusGame, click, clickText, setFile, canvasRect, shot, logs, close: () => ws.close() };
}

/**
 * Signs a page in as a player of the local server, loads the game file, then (when there is one) a saved state, so the page is playing. `rom` and `state` are absolute paths.
 * A fresh browser is needed for the state to be the one loaded: "Load" takes the oldest state a profile holds.
 */
export async function startPlaying(b, { url, token, rom, state }) {
  await b.send("Runtime.enable"); await b.send("Page.enable"); await b.send("Network.enable"); await b.send("DOM.enable");
  await b.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
  await b.send("Network.setCookie", { name: "soul_link_session", value: token, url, httpOnly: true });
  await b.send("Page.navigate", { url: url + "/" });
  await sleep(4500);
  // A new run asks for its rules first: put that aside, it is not what is being tried.
  await b.run("(() => { const d = document.querySelector('dialog[aria-label=\"Set your rules\"]'); d?.dispatchEvent(new Event('cancel', { cancelable: true })); return !!d; })()");
  await sleep(500);
  await b.setFile("input[type=file][accept*='.nds']", rom);
  for (let i = 0; i < 90 && (await b.run("document.querySelector('.emu-panel')?.dataset.playing")) !== "true"; i++) await sleep(500);
  await sleep(1500);
  if (state) {
    await b.clickText(".emu-panel button", "Saves"); await sleep(500);
    await b.setFile("input[type=file][accept='.slstate']", state); await sleep(2500);
    const loaded = await b.clickText("dialog button", "Load");
    await sleep(2500);
    if (!loaded) {
      const shown = await b.run("JSON.stringify([...document.querySelectorAll('dialog')].filter((d) => d.open).map((d) => d.innerText.split(String.fromCharCode(10)).join(' | ').slice(0, 400)))");
      writeFileSync(`${DIR}/saves-dialog.png`, await b.shot());
      throw new Error(`the Saves dialog had no Load button (shown: ${shown}; a picture is in ${DIR}/saves-dialog.png)`);
    }
  }
}

/** Removes a folder (a profile) that no browser is using. */
export const wipe = (path) => rmSync(path, { recursive: true, force: true });

/** Where the PARTNER of the player whose token it is given is, as the server last heard it: {map, x, z} or null. (tokens[0] gives Jeff's place, tokens[1] the owner's.) */
export async function positionOf(cfg, token) {
  try {
    const r = await fetch(`${cfg.url}/api/partner/position`, { headers: { cookie: `soul_link_session=${token}` } });
    return (await r.json()).location ?? null;
  } catch { return null; }
}
