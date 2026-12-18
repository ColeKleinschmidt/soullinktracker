// The owner's side of a whole trade, played by a script: a headless browser signed in as player 1 (Ash, the owner's seat), playing his own game, finds Jeff, offers his SECOND
// Pokémon, waits for Jeff's offer (trader.mjs answers it), agrees, goes through the game's trade scene and the evolution, and saves screenshots of every step. Run it to check that a
// trade works end to end; run `node tools/two_player/rig.mjs up` first, and restart the rig after (the server keeps the trade, and this signs in as the owner's seat).
//   SOULLINK_ROM          the game file (your own)
//   SOULLINK_OWNER_STATE  Ash's game: a packed .slstate with two Pokémon in the party (tools/two_player/make_states.mjs makes one)
//   node tools/two_player/owner_trade.mjs [<folder for the screenshots>]     (default: shots in the test folder)
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DIR, config, connect, launchChrome, need, sleep, startPlaying, wipe } from "./lib.mjs";

const out = resolve(process.argv[2] ?? `${DIR}/owner_trade`).replaceAll("\\", "/");
mkdirSync(out, { recursive: true });
const cfg = config();
const rom = need("SOULLINK_ROM", "the game file");
const state = need("SOULLINK_OWNER_STATE", "Ash's saved game, a packed .slstate (node --experimental-strip-types tools/two_player/make_states.mjs makes it)");
const port = 9700 + Math.floor(Math.random() * 90);
// A fresh browser every time: an old profile keeps the saved states of earlier runs, and "Load" would load the oldest of them.
wipe(`${out}/profile`);
const chrome = launchChrome(port, `${out}/profile`);
const a = await connect(port);

/** The top screen of the game, as a picture. */
const cropShot = async (name) => {
  const clip = await a.run("(() => { document.querySelector('.emu-canvas').scrollIntoView({ block: 'center' }); const r = document.querySelector('.emu-canvas').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height / 2, scale: 1 }; })()");
  const r = await a.send("Page.captureScreenshot", { format: "png", clip });
  writeFileSync(`${out}/${name}.png`, Buffer.from(r.result.data, "base64"));
};
const tap = async (code, after = 500) => { await a.focusGame(); await a.tap(code, 110, after); };
/** The Start menu's green frame at the top right: a menu of ours (or the game's last message box) is up. */
const menuUp = () => a.run("(() => { const s = document.createElement('canvas'); s.width = 256; s.height = 192; const d = s.getContext('2d'); d.imageSmoothingEnabled = false; const c = document.querySelector('.emu-canvas'); d.drawImage(c, 0, 0, c.width, c.height / 2, 0, 0, 256, 192); const p = d.getImageData(157, 6, 1, 1).data; return Math.abs(p[0] - 165) < 12 && Math.abs(p[1] - 231) < 12; })()");

try {
  await startPlaying(a, { url: cfg.url, token: cfg.tokens[0], rom, state });
  await sleep(4000);
  const api = (path) => a.run(`fetch(${JSON.stringify(path)}, { cache: "no-store" }).then((r) => r.json()).then((j) => JSON.stringify(j), (e) => String(e))`);
  const party = async () => (JSON.parse(await api("/api/state")).pokemon ?? []).filter((p) => p.location === "party").map((p) => p.species_id).join(",");
  console.log("owner before:", await party());
  // What comes down the line to the owner, on a socket of its own: to wait for Jeff's offer as a person would, not for a fixed time.
  let jeffOffered = false;
  const line = new WebSocket(`${cfg.url.replace("http", "ws")}/api/ws?key=${cfg.players[0]}`, { headers: { Origin: cfg.url, Cookie: `soul_link_session=${cfg.tokens[0]}` } });
  line.onmessage = (event) => { const said = JSON.parse(String(event.data)); if (said.t === "trade" && said.what === "offered") jeffOffered = true; };
  const where = async (token) => (await (await fetch(`${cfg.url}/api/partner/position`, { headers: { cookie: `soul_link_session=${token}` } })).json()).location;
  // Click Jeff wherever he is on the screen (as the owner can).
  const meet = async () => {
    for (let n = 0; n < 40; n++) {
      const [me, jeff] = [await where(cfg.tokens[1]), await where(cfg.tokens[0])];
      if (me && jeff && me.map === jeff.map) {
        // Too far to click: a few steps toward him (as the owner would walk over).
        const dx = jeff.x - me.x, dz = jeff.z - me.z;
        if (Math.abs(dx) > 4 || Math.abs(dz) > 3) {
          const way = Math.abs(dx) > 4 ? (dx > 0 ? "ArrowRight" : "ArrowLeft") : dz > 0 ? "ArrowDown" : "ArrowUp";
          await a.focusGame();
          await a.tap(way, 500, 700);
          console.log("walking", way, "from", me.x, me.z, "to", jeff.x, jeff.z);
          continue;
        }
        const x = 128 + 16 * dx, y = 96 + 16 * dz - 12;
        if (x > 12 && x < 244 && y > 12 && y < 180) {
          const rect = await a.canvasRect();
          await a.click(rect[0] + (x / 256) * rect[2], rect[1] + (y / 384) * rect[3]);
          await sleep(1000);
          if (await menuUp()) return true;
        }
      }
      await sleep(1500);
    }
    return false;
  };
  console.log("met:", await meet());
  await cropShot("o1-menu");
  await tap("KeyX", 2500); await tap("ArrowRight", 500); await cropShot("o2-party");
  await tap("KeyX", 1000); await cropShot("o3-ask");
  await tap("ArrowDown", 300); await tap("KeyX", 2000); await cropShot("o4-offered");
  const asked = Date.now();
  while (!jeffOffered && Date.now() - asked < 90000) await sleep(300);
  console.log("Jeff offered:", jeffOffered, "after", Math.round((Date.now() - asked) / 1000), "s");
  await sleep(1200); await cropShot("o5-jeff");
  await tap("KeyX", 2000); await cropShot("o6-agreed");
  // Jeff's Pokémon is a Kadabra: it evolves when it arrives (a trade evolution), into Alakazam (65).
  const start = Date.now();
  while (Date.now() - start < 150000 && !(await party()).includes("65")) await tap("KeyX", 1200);
  console.log("evolved after", Math.round((Date.now() - start) / 1000), "s | owner party:", await party());
  // The last box ("... The game was saved." with OK) is up when the menu's green frame is back at the top right.
  const from = Date.now();
  while (Date.now() - from < 90000 && !(await menuUp())) await sleep(1000);
  console.log("final box after", Math.round((Date.now() - from) / 1000), "s");
  await sleep(800); await cropShot("o7-end");
  console.log("errors:", JSON.stringify(a.logs.slice(0, 5)));
  line.close();
} catch (e) { console.log("FAILED", e); } finally { a.close(); chrome.kill(); }
process.exit(0);
