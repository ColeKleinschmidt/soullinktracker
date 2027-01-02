#!/usr/bin/env node
// Takes the pictures of the app that the start page shows in its example window (web/src/site/shots/): the real app, signed out, showing the example run, one picture for each
// screen, in a wide layout and a narrow one. Run it again whenever the app's look or the example run changes (the owner, 2026-12-28: the window should show the application as it
// is, and fit its box, so it shows pictures and the real thing is one click away).
//
//   1. publish the example run into the MOCK database:   .venv/Scripts/python -X utf8 tools/publish_example.py --database soullink_mock
//   2. start, each in its own terminal:                  .venv/Scripts/python -X utf8 tools/example_server.py     (the real server over the mock database, port 8812)
//                                                        cd web && npx vite --port 5180 --strictPort
//                                                        .venv/Scripts/python -X utf8 tools/preview_server.py      (answers the app's other requests, port 8790)
//   3. node tools/landing_shots.mjs [--mode nuzlocke|soullink] [--profile <an absolute folder for the throw-away browser>]
//      The start page has two example windows, one for each way to play (a Nuzlocke on your own, a Soul Link of two): run it once for each, into shots/<mode>/. The Soul Link
//      window shows only the screens that differ from a Nuzlocke's (Party, PC, Team builder), so it takes three pictures where the Nuzlocke takes six.
//
// It starts its own little signed-out server (port 5182: nobody signed in, /api/example from 8812, other /api from 8790, the rest from vite) and a muted headless Chrome, and
// stops both. The pictures are WebP. `shots.json` lists them (tab, label, file, size) for ExampleWindow.tsx. The hotspot-free design: the window has its own tab buttons and the
// whole picture opens the real example run, so nothing here depends on where the app puts its tabs.
import http from "node:http";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const lib = await import(pathToFileURL(resolve(here, "two_player/lib.mjs")).href);
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const MODE = arg("mode", "nuzlocke");
if (!["nuzlocke", "soullink"].includes(MODE)) throw new Error("--mode is nuzlocke or soullink");
const out = resolve(arg("out", resolve(here, `../web/src/site/shots/${MODE}`))).replaceAll("\\", "/");
const profile = resolve(arg("profile", `${lib.DIR}/landing-shots-profile`)).replaceAll("\\", "/");
const STAND_IN = 5182;

/** The screens shown, in the order of the window's buttons: [the app's tile text, the window's label, the file's name]. */
const ALL_TABS = [["Home", "Home", "home"], ["Party", "Party", "party"], ["PC", "PC", "pc"], ["Pokémon", "Pokémon", "pokemon"], ["Map", "Map", "map"], ["Trainers", "Trainers", "trainers"], ["Team", "Team builder", "team"]];
const TABS = MODE === "soullink" ? ALL_TABS.filter(([, , slug]) => ["party", "pc", "team"].includes(slug)) : ALL_TABS;
// (Home is in the Nuzlocke's window only: what it shows is the same in a Soul Link. Its picture is the page before a game is chosen, with the stand-in card where the game plays, see site/ExampleGame.tsx.)
/** The layouts: the app's own window size when the picture is taken, and how sharp the file is (the device pixel ratio). The page shows a picture at most 1096 px wide (wide) or 700 (narrow). */
const LAYOUTS = [
  { name: "wide", width: 1200, height: 970, scale: 1.5 },
  // Not a real phone width: the app's own layout under about 640 px has no card text and overlaps its tab labels (TODO.md), which a picture on the start page must not show.
  { name: "narrow", width: 720, height: 900, scale: 1.5 },
];

const json = (res, body) => { res.writeHead(200, { "content-type": "application/json" }); res.end(body); };
const via = (req, res, port, path) => {
  const up = http.request({ host: port === 5180 ? "localhost" : "127.0.0.1", port, path, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on("error", () => { res.writeHead(502); res.end(); });
  req.pipe(up);
};
const standIn = http.createServer((req, res) => {
  if (req.url.startsWith("/api/me")) return json(res, '{"user":null}');
  if (req.url.startsWith("/api/site")) return json(res, '{"contact":null,"source":null,"version":null}');
  if (req.url.startsWith("/api/example")) return via(req, res, 8812, req.url);
  if (req.url.startsWith("/api/")) return via(req, res, 8790, `/preview-api/${req.url.slice(5)}`);
  via(req, res, 5180, req.url);
});
await new Promise((ok) => standIn.listen(STAND_IN, "127.0.0.1", ok));

const port = 9700 + Math.floor(Math.random() * 90);
const chrome = lib.launchChrome(port, profile, { width: 1300, height: 900 });
try {
  const page = await lib.connect(port);
  await page.send("Page.enable");
  // No scroll bars in the pictures: they would be a strip down the side of the app.
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: "document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = 'html{scrollbar-width:none}::-webkit-scrollbar{display:none}'; document.head.append(s); });" });
  mkdirSync(out, { recursive: true });
  // (The old pictures stay until the new ones are in: the start page imports them, and the page is what is being photographed.)
  const list = [];
  for (const layout of LAYOUTS) {
    await page.send("Emulation.setDeviceMetricsOverride", { width: layout.width, height: layout.height, deviceScaleFactor: layout.scale, mobile: false });
    for (const [tile, label, slug] of TABS) {
      await page.send("Page.navigate", { url: `http://127.0.0.1:${STAND_IN}/#example${MODE === "soullink" ? "-soullink" : ""}` });
      // The example run has loaded when the party's cards are there.
      for (let i = 0; i < 60 && !(await page.run("document.querySelectorAll('button').length > 8")); i++) await lib.sleep(250);
      const pressed = await page.run(`(() => { const b = [...document.querySelectorAll('button')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(tile)})); if (b) b.click(); return !!b; })()`);
      if (!pressed) throw new Error(`no tile "${tile}" in the ${layout.name} layout`);
      // Wait until the fonts are in and every picture has come (the Pokémon pictures come from PokeAPI, the map from the pack), then let the screen settle.
      for (let i = 0; i < 80; i++) {
        const ready = await page.run("document.fonts.ready.then(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0))");
        if (ready) break;
        await lib.sleep(250);
      }
      await lib.sleep(tile === "Map" ? 3500 : 2000);
      const text = await page.run("document.body.innerText.slice(0, 4000)");
      if (/Not Found|isn.t set up yet|Something went wrong/i.test(text)) throw new Error(`the ${tile} screen shows an error: ${text.slice(0, 120)}`);
      const shot = await page.send("Page.captureScreenshot", { format: "webp", quality: 80 });
      const file = `${layout.name}-${slug}.webp`;
      writeFileSync(`${out}/${file}`, Buffer.from(shot.result.data, "base64"));
      list.push({ layout: layout.name, tab: slug, label, file, width: layout.width, height: layout.height });
      console.log(file, Math.round(Buffer.from(shot.result.data, "base64").length / 1024), "KB");
    }
  }
  writeFileSync(`${out}/shots.json`, JSON.stringify(list, null, 2) + "\n");
  for (const old of readdirSync(out)) if (old.endsWith(".webp") && !list.some((one) => one.file === old)) rmSync(`${out}/${old}`);
  if (page.logs.length) console.log("the page reported:", page.logs.slice(0, 6));
  page.close();
} finally {
  chrome.kill();
  standIn.close();
  await lib.sleep(1500);
  try { lib.wipe(profile); } catch { /* Chrome has not let go of a file yet: the folder is a throw-away */ }
}
process.exit(0);
