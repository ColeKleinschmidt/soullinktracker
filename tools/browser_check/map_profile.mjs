// Measures what the map costs while it is used: a CPU profile and the browser's own counters (script, style, layout and all main-thread time) over a drag, a
// run of wheel turns, a sweep of the pointer and a choice of places, at the zoom of a town and of the whole map. Run it before and after a change to the
// map and compare.
//
//   node tools/browser_check/drive.mjs tools/browser_check/map_profile.mjs map 1500 1000      the drag, wheel and hover phases (PLACE=<name> to start elsewhere)
//   node tools/browser_check/drive.mjs tools/browser_check/map_profile.mjs idle 1500 1000     the page left alone, then eight places chosen
//
// The dev server (the default, localhost:5180) runs React's development checks, which are most of what a profile of it shows: use it to find what is hot,
// not to say how fast the page is. For numbers that mean something, measure a production build of the preview page: put the config below in web/
// (vite.perf.config.ts, not to be kept), `npx vite build --config vite.perf.config.ts`, `npx vite preview --config vite.perf.config.ts --outDir <dir> --port 5181
// --strictPort`, and run this with PREVIEW_URL=http://localhost:5181. To compare with the code before a change, build that too (a `git worktree`, with
// node_modules linked: remove it with `git worktree remove` only after the link is gone, or the removal deletes the linked node_modules).
//
//   import tailwindcss from "@tailwindcss/vite"; import react from "@vitejs/plugin-react"; import { defineConfig } from "vite";
//   export default defineConfig({ plugins: [react(), tailwindcss()], build: { assetsInlineLimit: 0, outDir: "<dir>", emptyOutDir: true, rollupOptions: { input: "preview.html" } },
//     worker: { format: "es" }, server: { proxy: { "/preview-api": "http://127.0.0.1:8790" } } });
export const scenarios = {};
const metrics = async (send) => Object.fromEntries((await send("Performance.getMetrics")).result.metrics.map((m) => [m.name, m.value]));
const diff = (a, b) => Object.fromEntries(["ScriptDuration", "LayoutDuration", "RecalcStyleDuration", "TaskDuration", "LayoutCount", "RecalcStyleCount", "Nodes"].map((k) => [k, +(b[k] - a[k]).toFixed(3)]));
const top = (profile, n = 14) => {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const self = new Map();
  profile.samples.forEach((id, i) => {
    const node = nodes.get(id), dt = (profile.timeDeltas[i] ?? 0) / 1000;
    const cf = node.callFrame, key = `${cf.functionName || "(anon)"} ${cf.url.split("/").pop().split("?")[0]}:${cf.lineNumber}`;
    self.set(key, (self.get(key) ?? 0) + dt);
  });
  return [...self].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${k}`);
};
const wheel = (send, x, y, deltaY) => send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY });
const drag = async (send, sleep, x, y, dx, dy, steps) => {
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  for (let i = 1; i <= steps; i++) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + (dx * i) / steps, y: y + (dy * i) / steps, button: "left", buttons: 1 }); await sleep(8); }
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + dx, y: y + dy, button: "left", buttons: 0, clickCount: 1 });
};
const search = async (type, click, sleep, text) => {
  await type("input[aria-label='Search the map']", text); await sleep(700);
  await click("button", text); await sleep(900);
  await type("input[aria-label='Search the map']", ""); await sleep(900);
};
const phase = async (send, name, work) => {
  await send("Profiler.start");
  const before = await metrics(send), t0 = Date.now();
  await work();
  const wall = Date.now() - t0, after = await metrics(send);
  const { result: { profile } } = await send("Profiler.stop");
  console.log(`\n== ${name}: ${wall} ms wall`, JSON.stringify(diff(before, after)));
  top(profile).forEach((line) => console.log("  " + line));
};
scenarios.map = async ({ run, click, type, go, sleep, send }) => {
  await go("map"); await sleep(1500);
  await send("Performance.enable"); await send("Profiler.enable");
  await send("Profiler.setSamplingInterval", { interval: 200 });
  await search(type, click, sleep, process.env.PLACE ?? "Jubilife City");
  console.log("markers in DOM:", await run(`document.querySelectorAll(".map-spot").length`), "buttons:", await run(`document.querySelectorAll(".map-frame button").length`));
  await phase(send, "drag at town zoom (80 moves)", async () => { await drag(send, sleep, 500, 600, -300, -200, 40); await drag(send, sleep, 300, 400, 300, 200, 40); });
  await phase(send, "wheel zoom (30 steps)", async () => { for (let i = 0; i < 15; i++) { await wheel(send, 500, 600, -120); await sleep(16); } for (let i = 0; i < 15; i++) { await wheel(send, 500, 600, 120); await sleep(16); } });
  await phase(send, "hover sweep (60 moves)", async () => { for (let i = 0; i < 60; i++) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 100 + i * 12, y: 500 + (i % 5) * 20 }); await sleep(8); } });
  // zoomed right out: the whole map at once
  await click("button[aria-label='Show the whole map']", ""); await sleep(800);
  console.log("markers in DOM (whole map):", await run(`document.querySelectorAll(".map-spot").length`), "buttons:", await run(`document.querySelectorAll(".map-frame button").length`));
  await phase(send, "drag, whole map zoom (80 moves)", async () => { await drag(send, sleep, 500, 600, -100, -100, 40); await drag(send, sleep, 400, 500, 100, 100, 40); });
  await phase(send, "wheel zoom, from whole map (30)", async () => { for (let i = 0; i < 15; i++) { await wheel(send, 500, 600, -120); await sleep(16); } for (let i = 0; i < 15; i++) { await wheel(send, 500, 600, 120); await sleep(16); } });
};
scenarios.idle = async ({ run, click, type, go, sleep, send }) => {
  await go("map"); await sleep(1500);
  await send("Performance.enable"); await send("Profiler.enable");
  await search(type, click, sleep, "Jubilife City");
  await phase(send, "idle for 6 s", async () => { await sleep(6000); });
  await phase(send, "choose 8 places from the search", async () => { for (const name of ["Route 201", "Oreburgh City", "Mt. Coronet", "Eterna City", "Route 210", "Hearthome City", "Great Marsh", "Veilstone City"]) { await search(type, click, sleep, name); } });
};
