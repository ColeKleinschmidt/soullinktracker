// What the owner's speakers are given while the other player's party is opened (the meet menu's first item: the game's own menus driven unseen behind a curtain, partyView.ts),
// recorded in a headless browser, since nobody can listen to it here. It says whether the sound keeps going through the black (the longest stretch of exact silence, whether the
// buffer ever ran short or dropped what it held: a drop is a jump in the wave, heard as a click) and how long the picture is black. Run `node tools/two_player/rig.mjs up` first.
//   SOULLINK_ROM          the game file (your own)
//   SOULLINK_OWNER_STATE  Ash's game: a packed .slstate (tools/two_player/make_states.mjs makes one)
//   node tools/two_player/owner_sound.mjs [<folder for what it records>]     (default: in the test folder)
// A pass is: no silence longer than 50 ms from the press to the end, no drop, no short block. (The picture is black for about 1.2 s: the game goes through its menus at its own
// pace, so that its music is not hurried.)
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DIR, config, connect, launchChrome, need, sleep, startPlaying, wipe } from "./lib.mjs";

const out = resolve(process.argv[2] ?? `${DIR}/owner_sound`).replaceAll("\\", "/");
mkdirSync(out, { recursive: true });
const cfg = config();
const rom = need("SOULLINK_ROM", "the game file");
const state = need("SOULLINK_OWNER_STATE", "Ash's saved game, a packed .slstate");
const port = 9700 + Math.floor(Math.random() * 90);
wipe(`${out}/profile`);
const chrome = launchChrome(port, `${out}/profile`);
const a = await connect(port);

// Put in before the page starts: a tap on what goes to the speakers (a script processor between the volume control and the destination, which keeps every block with the time
// the audio clock gives it) and on what the audio worklet says about itself once a second (blocks that were short of sound, what waits, what was dropped).
const recorder = `(() => {
  window.__rec = { blocks: [], rate: 0, health: [] };
  const Worklet = window.AudioWorkletNode;
  window.AudioWorkletNode = class extends Worklet {
    constructor(...args) {
      super(...args);
      this.port.addEventListener("message", ({ data }) => { if (data && data.buffered !== undefined) window.__rec.health.push([performance.now(), data.short, data.buffered, data.drops]); });
      this.port.start();
    }
  };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    const result = connect.call(this, dest, ...rest);
    if (dest instanceof AudioDestinationNode && !this.__tapped) {
      this.__tapped = true;
      const ctx = this.context;
      window.__rec.rate = ctx.sampleRate;
      const tap = ctx.createScriptProcessor(2048, 2, 2);
      tap.onaudioprocess = (e) => window.__rec.blocks.push({ t: performance.now(), at: e.playbackTime, l: new Float32Array(e.inputBuffer.getChannelData(0)), r: new Float32Array(e.inputBuffer.getChannelData(1)) });
      connect.call(this, tap);
      connect.call(tap, ctx.destination);
    }
    return result;
  };
})();`;

const marks = {};
const mark = async (name) => { marks[name] = await a.run("performance.now()"); };
const menuUp = () => a.run("(() => { const s = document.createElement('canvas'); s.width = 256; s.height = 192; const d = s.getContext('2d'); d.imageSmoothingEnabled = false; const c = document.querySelector('.emu-canvas'); d.drawImage(c, 0, 0, c.width, c.height / 2, 0, 0, 256, 192); const p = d.getImageData(157, 6, 1, 1).data; return Math.abs(p[0] - 165) < 12 && Math.abs(p[1] - 231) < 12; })()");

let verdict = "FAILED";
try {
  await a.send("Page.enable");
  await a.send("Page.addScriptToEvaluateOnNewDocument", { source: recorder });
  await startPlaying(a, { url: cfg.url, token: cfg.tokens[0], rom, state });
  await sleep(4000);
  const where = async (token) => (await (await fetch(`${cfg.url}/api/partner/position`, { headers: { cookie: `soul_link_session=${token}` } })).json()).location;
  // Click Jeff wherever he is on the screen (walking toward him when he is too far), as the owner would.
  let met = false;
  for (let n = 0; n < 40 && !met; n++) {
    const [me, jeff] = [await where(cfg.tokens[1]), await where(cfg.tokens[0])];
    if (me && jeff && me.map === jeff.map) {
      const dx = jeff.x - me.x, dz = jeff.z - me.z;
      if (Math.abs(dx) > 4 || Math.abs(dz) > 3) {
        await a.focusGame();
        await a.tap(Math.abs(dx) > 4 ? (dx > 0 ? "ArrowRight" : "ArrowLeft") : dz > 0 ? "ArrowDown" : "ArrowUp", 500, 700);
        continue;
      }
      const x = 128 + 16 * dx, y = 96 + 16 * dz - 12;
      if (x > 12 && x < 244 && y > 12 && y < 180) {
        const rect = await a.canvasRect();
        await a.click(rect[0] + (x / 256) * rect[2], rect[1] + (y / 384) * rect[3]);
        await sleep(1000);
        met = await menuUp();
        if (met) break;
      }
    }
    await sleep(1500);
  }
  if (!met) throw new Error("could not meet Jeff");
  await sleep(1500);
  // The picture's brightness every 16 ms from before the press, to find how long it is black.
  await a.run(`(() => { window.__bright = []; const s = document.createElement('canvas'); s.width = 64; s.height = 48; const d = s.getContext('2d'); const c = document.querySelector('.emu-canvas'); setInterval(() => { d.drawImage(c, 0, 0, c.width, c.height / 2, 0, 0, 64, 48); const px = d.getImageData(0, 0, 64, 48).data; let t = 0; for (let i = 0; i < px.length; i += 4) t += px[i] + px[i + 1] + px[i + 2]; window.__bright.push([performance.now(), t / (64 * 48 * 3)]); }, 16); return 1; })()`);
  await a.focusGame();
  await mark("press");
  await a.tap("KeyX", 110, 4000);
  const rate = await a.run("window.__rec.rate");
  const count = await a.run("window.__rec.blocks.length");
  const times = JSON.parse(await a.run("JSON.stringify(window.__rec.blocks.map((b) => [b.t, b.at]))"));
  const left = [];
  for (let i = 0; i < count; i += 20) {
    const part = JSON.parse(await a.run(`JSON.stringify(window.__rec.blocks.slice(${i}, ${i + 20}).map((b) => [Array.from(b.l), Array.from(b.r)]))`));
    for (const [l, r] of part) left.push([Float32Array.from(l), Float32Array.from(r)]);
  }
  const health = JSON.parse(await a.run("JSON.stringify(window.__rec.health)"));
  const bright = JSON.parse(await a.run("JSON.stringify(window.__bright)"));
  // Page time to audio time: the offset between the two clocks, from the middle of all the blocks.
  const offsets = times.map(([t, at]) => t - at * 1000).sort((p, q) => p - q);
  const offset = offsets[Math.floor(offsets.length / 2)];
  const first = times[0][1];
  const stream = new Float32Array(left.length * 2048 * 2);
  left.forEach(([l, r], k) => { for (let j = 0; j < 2048; j++) { stream[(k * 2048 + j) * 2] = l[j]; stream[(k * 2048 + j) * 2 + 1] = r[j]; } });
  writeFileSync(`${out}/stream.f32`, Buffer.from(stream.buffer));
  // From the press to the end: the longest run of exact zeros.
  const from = Math.floor(((marks.press - offset) / 1000 - first) * rate), to = stream.length / 2;
  let longest = 0, run = 0;
  for (let i = from; i < to; i++) { run = stream[2 * i] === 0 && stream[2 * i + 1] === 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  const silentMs = (longest / rate) * 1000;
  const pressed = health.filter(([t]) => t >= marks.press - 1500);
  const short = pressed.reduce((sum, h) => sum + h[1], 0);
  const drops = (health.at(-1)?.[3] ?? 0) - (health.find(([t]) => t >= marks.press - 1500)?.[3] ?? 0);
  // Black: from the first frame below a brightness of 5 to the first above it after.
  const after = bright.filter(([t]) => t >= marks.press);
  const blackAt = after.find(([, v]) => v < 5)?.[0];
  const backAt = blackAt === undefined ? undefined : after.find(([t, v]) => t > blackAt && v >= 5)?.[0];
  const black = blackAt !== undefined && backAt !== undefined ? Math.round(backAt - blackAt) : null;
  const pass = silentMs <= 50 && drops === 0 && short === 0;
  verdict = pass ? "PASS" : "FAIL";
  console.log(`longest silence ${silentMs.toFixed(0)} ms | blocks short of sound ${short} | drops ${drops} | buffered ${pressed.map((h) => h[2].toFixed(2)).join(" ")} s`);
  console.log(`picture black for ${black === null ? "?" : black} ms, back ${backAt === undefined ? "?" : Math.round(backAt - marks.press)} ms after the press`);
  console.log(verdict, `(the stream is in ${out}/stream.f32: 32-bit float, ${rate} Hz, left and right one after the other)`);
  console.log("errors:", JSON.stringify(a.logs.slice(0, 5)));
} catch (e) { console.log("FAILED", e); } finally { a.close(); chrome.kill(); }
process.exit(verdict === "PASS" ? 0 : 1);
