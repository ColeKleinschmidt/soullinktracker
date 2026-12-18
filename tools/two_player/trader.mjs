// Jeff answers trades (test rig): when the owner offers a Pokémon, Jeff stops roaming, opens the meet menu by clicking the owner's figure, chooses the first Pokémon of the party in the
// game's party screen, offers it, agrees, presses A through the game's messages during the scene, closes the last box and goes back to roaming. It listens to what comes down Jeff's
// live line (a socket of its own as player 2: the page's socket is inside a worker, which DevTools' network list does not show), and drives his page with real keys and clicks.
//   node tools/two_player/trader.mjs     runs until stopped (create trader.stop in the test folder, or `node tools/two_player/rig.mjs down`)
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { DIR, JEFF_PORT, config, connect, positionOf, sleep } from "./lib.mjs";

const cfg = config();
const BUSY = `${DIR}/jeff.busy`;
const STOP = `${DIR}/trader.stop`;
const b = await connect(JEFF_PORT);
await b.send("Runtime.enable");

const heard = [];
/** Whether the owner has something offered now (the latest word about it). */
let ownerOffers = false;

function listen() {
  const key = encodeURIComponent(cfg.players[1]).replaceAll("%2F", "/").replaceAll("%3A", ":");
  const line = new WebSocket(`${cfg.url.replace("http", "ws")}/api/ws?key=${key}`, { headers: { Origin: cfg.url, Cookie: `soul_link_session=${cfg.tokens[1]}` } });
  line.onmessage = (event) => {
    try {
      const said = JSON.parse(String(event.data));
      if (said.t === "trade") {
        if (said.what === "offered") ownerOffers = true;
        if (said.what === "failed") console.log("[trader] why:", said.why);
        if ((said.what === "withdrawn" && said.by === "them") || said.what === "complete") ownerOffers = false;
        heard.push(said);
        console.log("[trader] heard", said.what);
      }
    } catch { /* not ours */ }
  };
  const alive = setInterval(() => { if (line.readyState === 1) line.send('{"t":"ping"}'); }, 20000);
  line.onclose = () => { clearInterval(alive); setTimeout(listen, 2000); };
}
listen();

async function press(code, after = 500) {
  await b.focusGame();
  await b.tap(code, 110, after);
}
/** Whether a menu of ours is up on Jeff's screen (the Start menu's green frame at the top right). */
const menuUp = () => b.run("(() => { const s = document.createElement('canvas'); s.width = 256; s.height = 192; const d = s.getContext('2d'); d.imageSmoothingEnabled = false; const c = document.querySelector('.emu-canvas'); d.drawImage(c, 0, 0, c.width, c.height / 2, 0, 0, 256, 192); const p = d.getImageData(157, 6, 1, 1).data; return Math.abs(p[0] - 165) < 12 && Math.abs(p[1] - 231) < 12; })()");
/** Opens the meet menu by clicking the owner's figure (anywhere it can be seen); walks toward them first when they are off the screen. True when the menu is up. */
async function meet() {
  for (let attempt = 0; attempt < 8; attempt++) {
    const [owner, me] = [await positionOf(cfg, cfg.tokens[1]), await positionOf(cfg, cfg.tokens[0])];
    if (!owner || !me || owner.map !== me.map) { console.log("[meet] no places", JSON.stringify(owner), JSON.stringify(me)); await sleep(1000); continue; }
    const dx = owner.x - me.x;
    const dz = owner.z - me.z;
    if (Math.abs(dx) > 7 || Math.abs(dz) > 5) {
      // Off the screen: a few steps toward them.
      const way = Math.abs(dx) > 7 ? (dx > 0 ? "ArrowRight" : "ArrowLeft") : dz > 0 ? "ArrowDown" : "ArrowUp";
      await b.focusGame();
      await b.tap(way, 700, 400);
      continue;
    }
    // The middle of the figure, kept on the top screen (at its edges only part of the figure shows); a second try aims a little higher or lower.
    const x = Math.min(252, Math.max(3, 128 + 16 * dx));
    const y = Math.min(188, Math.max(3, 96 + 16 * dz - 12 + [0, 7, -7][attempt % 3]));
    const rect = await b.canvasRect();
    const at = { x: rect[0] + (x / 256) * rect[2], y: rect[1] + (y / 384) * rect[3] };
    await b.click(at.x, at.y);
    await sleep(450);
    let up = await menuUp();
    if (!up) { await sleep(500); up = await menuUp(); }
    console.log("[meet] owner", owner.x, owner.z, "jeff", me.x, me.z, "click", x, y, "menu", up, await b.run("JSON.stringify([window.__emuStats?.fps, [...document.querySelectorAll('dialog')].filter((d) => d.open).map((d) => d.getAttribute('aria-label')), document.elementFromPoint(" + at.x + "," + at.y + ")?.className])"));
    if (up) return true;
    // A message of the game can be up (a person of the town walked up and spoke to him): it swallows the click, and A closes it.
    await b.focusGame();
    await b.tap("KeyX", 110, 700);
    if (attempt === 7) writeFileSync(`${DIR}/meet-fail.png`, await b.shot());
  }
  return false;
}
const next = async (what, ms) => {
  for (const start = Date.now(); Date.now() - start < ms; await sleep(150)) {
    const i = heard.findIndex((said) => said.what === what);
    if (i >= 0) return heard.splice(i, 1)[0];
  }
  return null;
};
const away = async () => { for (let i = 0; i < 4; i++) await press("KeyZ", 450); };

/** Chooses and offers: click the owner, TRADE, CHOOSE, the first Pokémon of the party, TRADE. Stops as soon as the owner has nothing offered (their menu is not then what this expects). */
async function offer() {
  // TRADE, CHOOSE (the game's party screen comes up, with its fades), the first Pokémon, down to TRADE, TRADE.
  const steps = [["meet"], ["KeyX", 500], ["KeyX", 2200], ["KeyX", 600], ["ArrowDown", 250], ["KeyX", 300]];
  for (let attempt = 0; attempt < 3 && ownerOffers; attempt++) {
    let went = true;
    for (const [what, after] of steps) {
      if (!ownerOffers) { went = false; break; }
      if (what === "meet") {
        if (!(await meet())) { console.log("[trader] could not reach the owner"); went = false; break; }
      } else await press(what, after);
    }
    if (went && (await next("mine", 5000))) return true;
    await away();
  }
  return false;
}

async function answer() {
  console.log("[trader] the owner has offered");
  writeFileSync(BUSY, "trading");
  heard.length = 0;
  await sleep(300);
  if (!(await offer())) { console.log("[trader] could not offer"); rmSync(BUSY, { force: true }); return; }
  console.log("[trader] offered; agreeing");
  await sleep(1000);
  await press("KeyX", 500);                // AGREE
  for (const start = Date.now(); Date.now() - start < 300_000; await sleep(200)) {
    const said = heard.shift();
    if (!said) continue;
    // A new offer of theirs takes both agreements back: agree again.
    if (said.what === "offered") { await sleep(900); await press("KeyX", 500); }
    if (said.what === "withdrawn" && said.by === "them") {
      console.log("[trader] the owner took it back; waiting for the next");
      if (!(await next("offered", 90_000))) break;
      await sleep(900);
      await press("KeyX", 500);
    }
    if (said.what === "failed") { console.log("[trader] failed:", said.why); break; }
    if (said.what === "complete") {
      console.log("[trader] traded; the game plays it");
      for (let i = 0; i < 14; i++) await press("KeyX", 2500);
      await sleep(15000);
      break;
    }
  }
  await away();
  heard.length = 0;
  rmSync(BUSY, { force: true });
  console.log("[trader] back to roaming");
}

rmSync(BUSY, { force: true });
console.log("[trader] ready");
while (!existsSync(STOP)) {
  if (heard.shift()?.what === "offered" && ownerOffers) await answer();
  else await sleep(200);
}
rmSync(STOP, { force: true });
process.exit(0);
