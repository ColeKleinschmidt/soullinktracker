// Drives a headless Chrome over the DevTools protocol, to click through the preview app (dialogs, pop-ups, anything that needs a
// click or a hover) and take screenshots to look at. Needs Chrome, Node 22 and the preview running (vite on :5180 and
// tools/preview_server.py). Nothing here is part of the app.
//
//   node tools/browser_check/drive.mjs <scenarios file> <scenario> [width] [height]
//
// A scenarios file exports `scenarios`, an object of async functions that get { run, shot, click, move, type, key, go, sleep, send }:
//   go("pokemon")            opens preview.html#pokemon and waits for it
//   type("input[type=search]", "Munchlax")      fills a box
//   click("button", "Munchlax")                 clicks the first visible button with that text, with real mouse events
//   move(x, y)               moves the mouse (hover pop-ups, the gap between a Pokémon and its pop-up)
//   run("location.hash")     evaluates a script in the page
//   shot("name")             saves <name>.png in the folder in SHOTS (default: the system temp folder), for the Read tool to show
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const [, , file, scenario = "pokemon"] = process.argv;
const width = Number(process.argv[4] ?? 1400);
const height = Number(process.argv[5] ?? 1000);
const out = (process.env.SHOTS ?? tmpdir()).replaceAll("\\", "/");
const port = 9400 + Math.floor(Math.random() * 400);
mkdirSync(`${out}/profile-${port}`, { recursive: true });
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", "--mute-audio", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${port}`, `--user-data-dir=${out}/profile-${port}`,
  `--window-size=${width},${height}`, "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.find((t) => t.type === "page")) break; } catch {}
  await sleep(200);
}
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const waiting = new Map();
ws.onmessage = (event) => { const m = JSON.parse(event.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((resolve) => { const n = ++id; waiting.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
const run = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) console.log("EXC", JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text).slice(0, 300));
  return r.result?.result?.value;
};
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${out}/${name}.png`, Buffer.from(r.result.data, "base64"));
  console.log("shot", name);
};
// Finds a visible element by selector and text, scrolls to it and clicks it with real mouse events.
const click = async (selector, text) => {
  const at = await run(`(() => {
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => !${JSON.stringify(text)} || e.textContent.includes(${JSON.stringify(text)}));
    const el = els.find((e) => e.getBoundingClientRect().width > 0);
    if (!el) return null;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!at) { console.log("NOT FOUND", selector, text); return false; }
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x, y: at.y, button: "left", clickCount: 1 });
  await sleep(500);
  return true;
};
const move = async (x, y) => { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); };
const type = async (selector, value) => {
  await run(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await sleep(500);
};
const key = async (k) => {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: k === "ArrowRight" ? 39 : k === "ArrowLeft" ? 37 : 0 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: k === "ArrowRight" ? 39 : k === "ArrowLeft" ? 37 : 0 });
  await sleep(300);
};
const go = async (hash) => { await send("Page.navigate", { url: `${process.env.PREVIEW_URL ?? "http://localhost:5180"}/preview.html#${hash}` }); await sleep(5000); };
await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });

try {
  const { scenarios } = await import(pathToFileURL(resolve(file)).href);
  await scenarios[scenario]({ run, shot, click, move, type, key, go, sleep, send });
} catch (error) {
  console.log("FAILED", error);
}
ws.close();
chrome.kill();
await sleep(500);
try { rmSync(`${out}/profile-${port}`, { recursive: true, force: true }); } catch {}
process.exit(0);
