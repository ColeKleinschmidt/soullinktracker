#!/usr/bin/env node
// Draws an SVG as PNG files with a TRANSPARENT background, one for each size, in a headless Chrome (the same one tools/two_player uses; muted). tools/make_icons.py calls it.
//
//   node tools/render_svg.mjs <svg file> <output folder> <size> [<size> ...]       writes <output folder>/<size>.png
//
// The SVG has a viewBox and no fixed size, so it fills a window of the size asked for.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const lib = await import(pathToFileURL(resolve(here, "two_player/lib.mjs")).href);
const [file, out, ...sizes] = process.argv.slice(2);
if (!file || !out || !sizes.length) { console.error("usage: node tools/render_svg.mjs <svg file> <output folder> <size> [<size> ...]"); process.exit(2); }
const profile = `${lib.DIR}/render-svg-profile`;
const port = 9700 + Math.floor(Math.random() * 90);
const chrome = lib.launchChrome(port, profile, { width: 600, height: 600 });
try {
  const page = await lib.connect(port);
  await page.send("Page.enable");
  await page.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  mkdirSync(out, { recursive: true });
  for (const size of sizes.map(Number)) {
    await page.send("Emulation.setDeviceMetricsOverride", { width: size, height: size, deviceScaleFactor: 1, mobile: false });
    await page.send("Page.navigate", { url: pathToFileURL(resolve(file)).href });
    await lib.sleep(400);
    const shot = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    writeFileSync(`${out}/${size}.png`, Buffer.from(shot.result.data, "base64"));
  }
  page.close();
} finally {
  chrome.kill();
  await lib.sleep(1000);
  try { lib.wipe(profile); } catch { /* Chrome has not let go of a file yet: the folder is a throw-away */ }
}
process.exit(0);
