// Turns a screen recording into pictures that can be looked at frame by frame (the Read tool shows pictures, not video): contact sheets of frames with their times, or single frames.
// It plays the file in a headless Chrome (nothing to install: Chrome already decodes mp4, webm and mov) and copies frames out of the <video> onto a canvas. The file is handed to Chrome by a tiny
// server that listens only on this computer for the length of the run (Chrome will not let a page copy frames out of a video opened straight from a file). Nothing here is part of the app.
//
//   node tools/video_frames.mjs <video file | --latest> [options]
//     --info            only say how long it is and how big (no pictures)
//     --fps 5           frames per second of video to take (default 5; use 20-30 to go step by step through a short stretch)
//     --from 3.0 --to 8.5   the stretch to look at, in seconds (default: all of it)
//     --crop x,y,w,h    only this part of each frame, as fractions of the frame: 0.25,0,0.5,0.5 is the top middle quarter (zoom in on the game's top screen, a shadow, a sprite)
//     --scale 2         make each frame this many times bigger (kept sharp, not smoothed) before it is put on the sheet
//     --cols 4 --rows 3 frames per sheet (default 4 by 3; a sheet is at most 1800 pixels wide, the frames shrink to fit)
//     --single          write every frame as its own picture instead of sheets
//     --out <folder>    where the pictures go (default: soullink-video-frames in the system temp folder; an absolute folder)
//   --latest looks for the newest recording made in the last 6 hours in the usual places (Videos, Videos/Captures, Videos/Screen Recordings, Downloads, Desktop) and uses it.
//
// To record: Windows key + Alt + R (Xbox Game Bar) or the Snipping Tool's record button; keep it short (10-30 seconds of the glitch), then give the file's path (or say "latest").
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { connect, launchChrome, sleep, wipe } from "./two_player/lib.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
const VIDEO = /\.(mp4|m4v|mov|webm|mkv)$/i;

/** The newest recording of the usual folders, made in the last 6 hours (so that an old video of something else is never picked by mistake). */
function latest() {
  const home = homedir();
  const since = Date.now() - 6 * 3600 * 1000;
  let best = null;
  for (const folder of ["Videos", "Videos/Captures", "Videos/Screen Recordings", "Downloads", "Desktop"].map((f) => join(home, f))) {
    if (!existsSync(folder)) continue;
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      try { const s = statSync(path); if (s.isFile() && VIDEO.test(name) && s.mtimeMs > since && (!best || s.mtimeMs > best.time)) best = { path, time: s.mtimeMs }; } catch { /* unreadable */ }
    }
  }
  return best?.path ?? null;
}

const target = flag("--latest") ? latest() : args.find((a) => !a.startsWith("--") && !/^[\d.,]+$/.test(a) && VIDEO.test(a));
if (!target || !existsSync(target)) {
  console.error(flag("--latest") ? "No recording from the last 6 hours in Videos, Downloads or Desktop: give the file's path." : "Give a video file (or --latest). See the top of tools/video_frames.mjs.");
  process.exit(2);
}
const out = resolve(value("--out", `${tmpdir()}/soullink-video-frames`)).replaceAll("\\", "/");
mkdirSync(out, { recursive: true });
const MIME = { ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska" };
const size = statSync(target).size;
const server = createServer((req, res) => {
  if (req.url === "/") { res.writeHead(200, { "content-type": "text/html" }); res.end('<!doctype html><video src="/v" muted playsinline preload="auto"></video>'); return; }
  // A video needs byte ranges to be seeked in.
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
  const start = range?.[1] ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  res.writeHead(range ? 206 : 200, { "content-type": MIME[extname(target).toLowerCase()] ?? "video/mp4", "accept-ranges": "bytes", "content-length": end - start + 1, ...(range ? { "content-range": `bytes ${start}-${end}/${size}` } : {}) });
  createReadStream(target, { start, end }).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const profile = `${out}/chrome-profile`;
wipe(profile);
const port = 9800 + Math.floor(Math.random() * 90);
const chrome = launchChrome(port, profile, { width: 800, height: 600 });
let code = 0;
try {
  const page = await connect(port);
  await page.send("Page.enable");
  await page.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  // The page is the video itself; wait for it to know its size and length.
  let info = null;
  for (let i = 0; i < 100 && !info; i++) {
    await sleep(200);
    info = await page.run("(() => { const v = document.querySelector('video'); return v && v.readyState >= 1 && v.videoWidth ? { duration: v.duration, width: v.videoWidth, height: v.videoHeight } : null; })()");
  }
  if (!info || typeof info !== "object") throw new Error("Chrome could not play this file (a format it does not know, or a file that is cut short)");
  console.log(`${target}\n${info.width}x${info.height}, ${info.duration.toFixed(2)} seconds`);
  if (!flag("--info")) {
    const options = {
      fps: Number(value("--fps", 5)), from: Number(value("--from", 0)), to: Number(value("--to", info.duration)),
      crop: value("--crop", "0,0,1,1").split(",").map(Number), scale: Number(value("--scale", 1)),
      cols: Number(value("--cols", 4)), rows: Number(value("--rows", 3)), single: flag("--single"),
    };
    // The frames are taken inside the page, one picture (a sheet or a frame) at a time handed back as base64 PNG.
    const taken = await page.run(`(async (o) => {
      const v = document.querySelector('video');
      v.muted = true; v.pause();
      const seek = (t) => new Promise((resolve) => {
        const done = () => { v.removeEventListener('seeked', done); requestAnimationFrame(() => requestAnimationFrame(resolve)); };
        v.addEventListener('seeked', done);
        v.currentTime = t === v.currentTime ? t + 0.0001 : t;
      });
      const [cx, cy, cw, ch] = o.crop;
      const sx = Math.round(cx * v.videoWidth), sy = Math.round(cy * v.videoHeight), sw = Math.max(1, Math.round(cw * v.videoWidth)), sh = Math.max(1, Math.round(ch * v.videoHeight));
      const perSheet = o.single ? 1 : o.cols * o.rows;
      const cols = o.single ? 1 : o.cols;
      // A sheet is at most 1800 pixels wide: past that the frames are made smaller to fit.
      const fit = o.single ? 1 : Math.min(1, 1800 / (cols * sw * o.scale));
      const tw = Math.round(sw * o.scale * fit), th = Math.round(sh * o.scale * fit);
      const sheetW = cols * tw, sheetH = Math.ceil(perSheet / cols) * th;
      const times = [];
      for (let t = Math.max(0, o.from); t <= Math.min(o.to, v.duration - 0.001); t += 1 / o.fps) times.push(Math.round(t * 1000) / 1000);
      const pictures = [];
      let canvas = null, g = null, used = 0, firstTime = 0, lastTime = 0;
      const flush = () => { if (canvas && used) pictures.push({ from: firstTime, to: lastTime, count: used, data: canvas.toDataURL('image/png').split(',')[1] }); canvas = null; used = 0; };
      for (const t of times) {
        await seek(t);
        if (!canvas) { canvas = document.createElement('canvas'); canvas.width = sheetW; canvas.height = sheetH; g = canvas.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#000'; g.fillRect(0, 0, sheetW, sheetH); firstTime = t; }
        const x = (used % cols) * tw, y = Math.floor(used / cols) * th;
        g.drawImage(v, sx, sy, sw, sh, x, y, tw, th);
        if (!o.single) { const label = t.toFixed(2) + 's'; g.font = 'bold 14px monospace'; const w = g.measureText(label).width + 8; g.fillStyle = 'rgba(0,0,0,0.75)'; g.fillRect(x, y, w, 20); g.fillStyle = '#ff0'; g.fillText(label, x + 4, y + 15); }
        used++; lastTime = t;
        if (used === perSheet) flush();
      }
      flush();
      return { pictures };
    })(${JSON.stringify(options)})`);
    if (!taken || taken.error || !taken.pictures) throw new Error(taken?.error ?? `the page gave no pictures: ${JSON.stringify(taken)}`);
    taken.pictures.forEach((p, i) => {
      const name = options.single ? `frame-${p.from.toFixed(3)}s.png` : `sheet-${String(i + 1).padStart(3, "0")}.png`;
      writeFileSync(`${out}/${name}`, Buffer.from(p.data, "base64"));
      console.log(`${out}/${name}  (${options.single ? "" : `${p.count} frames, `}${p.from.toFixed(2)}s to ${p.to.toFixed(2)}s)`);
    });
    if (!taken.pictures.length) console.log("No frames in that stretch.");
  }
  page.close();
} catch (error) {
  console.error(String(error.message ?? error));
  code = 1;
} finally {
  chrome.kill();
  server.close();
}
process.exit(code);
