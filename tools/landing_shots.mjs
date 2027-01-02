#!/usr/bin/env node
// Takes the pictures of the app that the start page shows in its example window (web/src/site/shots/): the real app, signed out, showing the example run, one picture for each
// screen, in a wide layout and a narrow one. Run it again whenever the app's look or the example run changes (the owner, 2026-12-28: the window should show the application as it
// is, and fit its box, so it shows pictures and the real thing is one click away).
//
//   1. publish the example run into the MOCK database:   .venv/Scripts/python -X utf8 tools/publish_example.py --database soullink_mock
//   2. start, each in its own terminal:                  .venv/Scripts/python -X utf8 tools/example_server.py     (the real server over the mock database, port 8812)
//                                                        cd web && npx vite --port 5180 --strictPort
//                                                        .venv/Scripts/python -X utf8 tools/preview_server.py      (answers the app's other requests, port 8790)
//   3. node tools/landing_shots.mjs [--mode nuzlocke|soullink] [--profile <an absolute folder for the throw-away browser>] [--rom <your Platinum file> --state <a saved state of it>]
//      With --rom and --state the Home picture shows a real game: the tool plays the game in the design preview (port 8790 and vite must be running, as above), takes the picture of
//      the game's column, and puts it where the stand-in card is, and it gives the example player a place (Jubilife City) so that the right-hand card shows the map of where they
//      are, as it does in a real run. The state must be one the file can load (tools/two_player/make_states.mjs makes jeff.slstate, the made-up player, standing in Jubilife City).
//      Without them Home shows the stand-in card and the map card's words for "no game yet". The game's own picture is in the result: see the public-repo note in TODO.md.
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
// --only <screen>[,<screen>...] and --layout wide|narrow take only some of the pictures (the others, and shots.json, are left as they are).
const ONLY = arg("only", null)?.split(",") ?? null;
const LAYOUT = arg("layout", null);
// The map card beside the game opens on its Items list: the town has no wild Pokémon, and the list shows what the place holds.
const WHERE_TAB = arg("where-tab", "Items");
const ROM = arg("rom", null);
const STATE = arg("state", null);
if (!!ROM !== !!STATE) throw new Error("--rom and --state go together");
/** Where the example player is while Home is photographed with a game: Jubilife City (map 3), one step south of the Pokémon Center's door (pack coordinates 180, 615; the pack's origin is 0, 160). */
const PLACE = { map: 3, x: 180, z: 776, facing: 0 };
let place = null;

/** The screens shown, in the order of the window's buttons: [the app's tile name (the tile's accessible name), the window's label, the file's name]. */
const ALL_TABS = [["Home", "Home", "home"], ["Party", "Party", "party"], ["PC", "PC", "pc"], ["Pokémon", "Pokémon", "pokemon"], ["Map", "Map", "map"], ["Trainers", "Trainers", "trainers"], ["Team Builder", "Team builder", "team"]];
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
/** The example run's answer with the player's place put in (the example never has one: a place is only sent while a game is being read). */
const withPlace = (req, res, path) => {
  const up = http.request({ host: "127.0.0.1", port: 8812, path, method: req.method, headers: { ...req.headers, "accept-encoding": "identity" } }, (r) => {
    const chunks = [];
    r.on("data", (chunk) => chunks.push(chunk));
    r.on("end", () => {
      let body = Buffer.concat(chunks).toString("utf8");
      try { const data = JSON.parse(body); if (data.me) { data.me.location = place; body = JSON.stringify(data); } } catch { /* not the run */ }
      res.writeHead(r.statusCode, { "content-type": r.headers["content-type"] ?? "application/json" });
      res.end(body);
    });
  });
  up.on("error", () => { res.writeHead(502); res.end(); });
  req.pipe(up);
};
const standIn = http.createServer((req, res) => {
  if (req.url.startsWith("/api/me")) return json(res, '{"user":null}');
  if (req.url.startsWith("/api/site")) return json(res, '{"contact":null,"source":null,"version":null}');
  if (req.url.startsWith("/api/example")) return place ? withPlace(req, res, req.url) : via(req, res, 8812, req.url);
  if (req.url.startsWith("/api/")) return via(req, res, 8790, `/preview-api/${req.url.slice(5)}`);
  via(req, res, 5180, req.url);
});
await new Promise((ok) => standIn.listen(STAND_IN, "127.0.0.1", ok));

/**
 * The picture of the game's column of the Home page with a real game playing in it: the design preview (mock run, the real game player), the game file and state loaded, in a
 * window the size of the layout. Returns the PNG as base64 and the column's size. The two notes the preview and a slow computer add over the game ("Not connected to a run", "the
 * sound is breaking up") are taken out: a player's Home page for a run they are playing has neither.
 */
async function gameColumn(layout) {
  const gameProfile = `${profile}-game`;
  const gamePort = port + 1;
  const browser = lib.launchChrome(gamePort, gameProfile, { width: layout.width, height: layout.height });
  try {
    const b = await lib.connect(gamePort);
    for (const domain of ["Runtime", "Page", "Network", "DOM"]) await b.send(`${domain}.enable`);
    await b.send("Emulation.setDeviceMetricsOverride", { width: layout.width, height: layout.height, deviceScaleFactor: layout.scale, mobile: false });
    await b.send("Page.navigate", { url: "http://localhost:5180/preview.html" });
    for (let i = 0; i < 60 && !(await b.run("!!document.querySelector(\"input[type=file][accept*='.nds']\")")); i++) await lib.sleep(500);
    await b.setFile("input[type=file][accept*='.nds']", ROM.replaceAll("\\", "/"));
    for (let i = 0; i < 120 && (await b.run("document.querySelector('.emu-panel')?.dataset.playing")) !== "true"; i++) await lib.sleep(500);
    await lib.sleep(1500);
    await b.clickText(".emu-panel button", "Saves"); await lib.sleep(500);
    await b.setFile("input[type=file][accept='.slstate']", STATE.replaceAll("\\", "/")); await lib.sleep(2500);
    if (!(await b.clickText("dialog button", "Load"))) throw new Error("the state cannot be loaded with this game file (is it the same copy the state was made with?)");
    await lib.sleep(4000);
    await b.run(`(() => { const d = [...document.querySelectorAll("dialog")].find((x) => x.open); if (d) d.close(); })()`);
    await b.run(`(() => { const t = document.querySelector('nav[aria-label="Screens"] button[aria-label="Home"]'); if (t) t.click(); return !!t; })()`);
    await lib.sleep(3000);
    await b.run(`(() => { for (const e of document.querySelectorAll(".play-middle *")) if (e.children.length === 0 && /^(Not connected to a run|The sound is breaking up)/.test(e.textContent.trim())) (e.closest("[role=status], [role=alert]") ?? e).remove(); })()`);
    await lib.sleep(500);
    const box = JSON.parse(await b.run(`(() => { const r = document.querySelector(".play-middle").getBoundingClientRect(); return JSON.stringify({ x: r.left, y: r.top, width: r.width, height: r.height }); })()`));
    const shot = await b.send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 1 } });
    b.close();
    return { data: shot.result.data, ...box };
  } finally {
    browser.kill();
    await lib.sleep(1200);
    try { lib.wipe(gameProfile); } catch { /* still held: a throw-away folder */ }
  }
}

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
  for (const layout of LAYOUTS.filter((one) => !LAYOUT || one.name === LAYOUT)) {
    await page.send("Emulation.setDeviceMetricsOverride", { width: layout.width, height: layout.height, deviceScaleFactor: layout.scale, mobile: false });
    const column = ROM && TABS.some(([, , slug]) => slug === "home" && (!ONLY || ONLY.includes(slug))) ? await gameColumn(layout) : null;
    for (const [tile, label, slug] of TABS.filter(([, , one]) => !ONLY || ONLY.includes(one))) {
      place = column && slug === "home" ? PLACE : null;
      // A page of its own each time: going to the same address with a new ending would only change the ending, and leave the last picture's open menus and screen.
      await page.send("Page.navigate", { url: "about:blank" });
      await page.send("Page.navigate", { url: `http://127.0.0.1:${STAND_IN}/#example${MODE === "soullink" ? "-soullink" : ""}` });
      // The example run has loaded when its bar of screens is there.
      for (let i = 0; i < 60 && !(await page.run("document.querySelectorAll('nav[aria-label=\"Screens\"] button').length > 5")); i++) await lib.sleep(250);
      const pressed = await page.run(`(() => { const b = document.querySelector('nav[aria-label="Screens"] button[aria-label=' + ${JSON.stringify(JSON.stringify(tile))} + ']'); if (b) b.click(); return !!b; })()`);
      if (!pressed) throw new Error(`no tile "${tile}" in the ${layout.name} layout`);
      // Wait until the fonts are in and every picture has come (the Pokémon pictures come from PokeAPI, the map from the pack), then let the screen settle.
      for (let i = 0; i < 80; i++) {
        const ready = await page.run("document.fonts.ready.then(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0))");
        if (ready) break;
        await lib.sleep(250);
      }
      if (column && slug === "home") {
        // The game's column, as a picture, in the place of the stand-in card; it keeps the column's shape.
        const put = await page.run(`(() => { const card = document.querySelector('section[aria-label="Play the game"]'); if (!card) return false; const img = new Image(); img.alt = "The game"; img.style.cssText = "display:block;width:100%;height:auto"; img.src = "data:image/png;base64," + ${JSON.stringify(column.data)}; card.replaceWith(img); return true; })()`);
        if (!put) throw new Error(`the stand-in card is not on the Home page (${layout.name}); the page says: ${(await page.run("document.body.innerText.slice(0, 300)")).replaceAll("\n", " | ")}`);
      }
      if (column && slug === "home" && WHERE_TAB) await page.run(`(() => { const b = [...document.querySelectorAll(".play-where button")].find((e) => e.textContent.trim() === ${JSON.stringify(WHERE_TAB)}); if (b) b.click(); return !!b; })()`);
      await lib.sleep(tile === "Map" ? 3500 : 2000);
      const text = await page.run("document.body.innerText.slice(0, 4000)");
      if (/your runs/i.test(text)) throw new Error(`the run menu is open in the ${tile} picture`);
      if (/Not Found|isn.t set up yet|Something went wrong/i.test(text)) throw new Error(`the ${tile} screen shows an error: ${text.slice(0, 120)}`);
      const shot = await page.send("Page.captureScreenshot", { format: "webp", quality: 80 });
      const file = `${layout.name}-${slug}.webp`;
      writeFileSync(`${out}/${file}`, Buffer.from(shot.result.data, "base64"));
      list.push({ layout: layout.name, tab: slug, label, file, width: layout.width, height: layout.height });
      console.log(file, Math.round(Buffer.from(shot.result.data, "base64").length / 1024), "KB");
    }
  }
  if (!ONLY && !LAYOUT) {
    writeFileSync(`${out}/shots.json`, JSON.stringify(list, null, 2) + "\n");
    for (const old of readdirSync(out)) if (old.endsWith(".webp") && !list.some((one) => one.file === old)) rmSync(`${out}/${old}`);
  }
  if (page.logs.length) console.log("the page reported:", page.logs.slice(0, 6));
  page.close();
} finally {
  chrome.kill();
  standIn.close();
  await lib.sleep(1500);
  try { lib.wipe(profile); } catch { /* Chrome has not let go of a file yet: the folder is a throw-away */ }
}
process.exit(0);
