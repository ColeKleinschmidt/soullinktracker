// Starts and stops the whole local two-player test with one command (tools/two_player/README.md): the server, Jeff's browser with his game, and the two scripts that move him
// about and answer trades. It stops only what it started, by the process ids it wrote down.
//   node tools/two_player/rig.mjs up        (re)starts everything; needs SOULLINK_ROM and SOULLINK_JEFF_STATE, and web/dist built
//   node tools/two_player/rig.mjs down      stops it
//   node tools/two_player/rig.mjs status    what is running
// After `up`, open  http://127.0.0.1:8803/e2e/login/1  in your own browser (the address is printed), pick your game file and play.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { fileURLToPath } from "node:url";
import { DIR, JEFF_PORT, config, isUp, need, sleep } from "./lib.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url)).replaceAll("\\", "/");
const ROOT = `${HERE}../..`;
const PIDS = `${DIR}/pids.json`;
const PORT = Number(process.env.SOULLINK_TWO_PORT ?? 8803);
const command = process.argv[2];

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const readPids = () => (existsSync(PIDS) ? JSON.parse(readFileSync(PIDS, "utf8")) : {});
const portTaken = () => new Promise((resolve) => { const c = createConnection({ port: PORT, host: "127.0.0.1" }); c.on("connect", () => { c.destroy(); resolve(true); }); c.on("error", () => resolve(false)); });
const python = process.env.PYTHON ?? (process.platform === "win32" ? `${ROOT}/.venv/Scripts/pythonw.exe` : `${ROOT}/.venv/bin/python`);

/** Starts a script in the background with its output in a log file in the test folder; gives its process id. It must be `detached` (a process that is not is ended with the command
 *  that started it), and a detached process on Windows has no console: the project's Python would make itself a visible console window, so the server runs under `pythonw`, which never has one. */
function background(name, file, args = []) {
  const log = openSync(`${DIR}/${name}.log`, "w");
  const child = spawn(file, args, { detached: true, windowsHide: true, stdio: ["ignore", log, log], env: process.env });
  child.unref();
  return child.pid;
}

async function down() {
  const pids = readPids();
  // The two scripts end themselves when their stop file appears; then the browser; then the server.
  for (const name of ["wander", "trader"]) if (pids[name] && alive(pids[name])) writeFileSync(`${DIR}/${name}.stop`, "");
  for (let i = 0; i < 20 && (alive(pids.wander ?? 0) || alive(pids.trader ?? 0)); i++) await sleep(250);
  for (const name of ["wander", "trader"]) { if (pids[name] && alive(pids[name])) process.kill(pids[name]); rmSync(`${DIR}/${name}.stop`, { force: true }); }
  spawnSync(process.execPath, [`${HERE}jeff.mjs`, "stop"], { stdio: "inherit" });
  for (let i = 0; i < 20 && (await isUp(JEFF_PORT)); i++) await sleep(250);
  for (const pid of [pids.serverReal, pids.server]) if (pid && alive(pid)) process.kill(pid);
  for (let i = 0; i < 24 && (await portTaken()); i++) await sleep(250); // the port is let go a moment after the server's end
  rmSync(`${DIR}/jeff.busy`, { force: true });
  rmSync(`${DIR}/config.json`, { force: true });
  rmSync(PIDS, { force: true });
  console.log("stopped");
}

if (command === "up") {
  need("SOULLINK_ROM", "the game file");
  need("SOULLINK_JEFF_STATE", "Jeff's saved game, a packed .slstate");
  if (!existsSync(`${ROOT}/web/dist/index.html`)) { console.error("Build the site first: cd web && npm run build"); process.exit(2); }
  mkdirSync(DIR, { recursive: true });
  await down(); // a restart: the old server keeps its old code and Jeff's page its old build
  if (await portTaken()) { console.error(`Port ${PORT} is already in use by something this script did not start. Stop it, or set SOULLINK_TWO_PORT.`); process.exit(2); }
  const pids = {};
  // The last run's config must be gone before the server starts: the wait below is for the NEW one (its tokens are not the old ones).
  rmSync(`${DIR}/config.json`, { force: true });
  pids.server = background("server", python, ["-X", "utf8", `${HERE}server.py`]);
  for (let i = 0; i < 120 && !existsSync(`${DIR}/config.json`); i++) await sleep(250);
  if (!existsSync(`${DIR}/config.json`)) { console.error(`The server did not come up: see ${DIR}/server.log`); writeFileSync(PIDS, JSON.stringify(pids)); await down(); process.exit(1); }
  const cfg = config();
  pids.serverReal = cfg.pid;
  writeFileSync(PIDS, JSON.stringify(pids));
  // Jeff's page loads his game (this takes a little while), then the scripts that move him and answer trades.
  const started = spawnSync(process.execPath, [`${HERE}jeff.mjs`, "start"], { stdio: "inherit", env: process.env });
  if (started.status !== 0) { console.error("Jeff's browser did not start"); await down(); process.exit(1); }
  for (const name of ["wander", "trader"]) rmSync(`${DIR}/${name}.stop`, { force: true });
  rmSync(`${DIR}/jeff.busy`, { force: true });
  pids.wander = background("wander", process.execPath, [`${HERE}wander.mjs`]);
  pids.trader = background("trader", process.execPath, [`${HERE}trader.mjs`]);
  writeFileSync(PIDS, JSON.stringify(pids));
  console.log(`Up. Sign in as the owner at ${cfg.url}/e2e/login/1 (logs and shots are in ${DIR}). The first time: pick the game file, then Saves, import the state and Load; after that the browser has the game kept, so press Continue.`);
} else if (command === "down") {
  await down();
} else if (command === "status") {
  const pids = readPids();
  const cfg = existsSync(`${DIR}/config.json`) ? config() : null;
  console.log(JSON.stringify({ dir: DIR, url: cfg?.url ?? null, server: !!pids.serverReal && alive(pids.serverReal), jeffBrowser: await isUp(JEFF_PORT), wander: !!pids.wander && alive(pids.wander), trader: !!pids.trader && alive(pids.trader) }, null, 2));
} else {
  console.log("up | down | status");
}
process.exit(0);
