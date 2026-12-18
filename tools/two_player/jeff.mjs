// Jeff, the second player of a local test: a headless Chrome that stays up (port 9801), signed in as player 2 of tools/two_player/server.py, playing his own game.
//   node tools/two_player/jeff.mjs start            starts it, loads the game file and his saved state (needs SOULLINK_ROM and SOULLINK_JEFF_STATE)
//   node tools/two_player/jeff.mjs stop             closes it
//   node tools/two_player/jeff.mjs eval "<js>"      runs a script in his page and prints the result
//   node tools/two_player/jeff.mjs key <code> [ms]  presses a key (KeyboardEvent.code: KeyX is the game's A, arrows move) for ms (default 130)
//   node tools/two_player/jeff.mjs shot <file>      a screenshot of his whole page
//   node tools/two_player/jeff.mjs dialogs          the open dialogs' text
//   SOULLINK_ROM         the game file (your own)
//   SOULLINK_JEFF_STATE  his game: a packed .slstate (tools/two_player/make_states.mjs makes one)
import { writeFileSync } from "node:fs";
import { DIR, JEFF_PORT, config, connect, isUp, launchChrome, need, sleep, startPlaying, wipe } from "./lib.mjs";

const [, , command, ...args] = process.argv;
const profile = `${DIR}/jeff-profile`;

if (command === "start") {
  const rom = need("SOULLINK_ROM", "the game file");
  const state = need("SOULLINK_JEFF_STATE", "Jeff's saved game, a packed .slstate (node --experimental-strip-types tools/two_player/make_states.mjs makes it)");
  const cfg = config();
  // A fresh browser every time: an old profile keeps the saved states of earlier runs, and "Load" would load the oldest of them, not the one imported now.
  if (!(await isUp(JEFF_PORT))) { wipe(profile); launchChrome(JEFF_PORT, profile, { detached: true }); }
  const b = await connect(JEFF_PORT);
  await startPlaying(b, { url: cfg.url, token: cfg.tokens[1], rom, state });
  console.log("panel:", await b.run("document.querySelector('.emu-panel')?.innerText.split(String.fromCharCode(10)).join(' | ').slice(-160)"));
  b.close();
} else if (command === "stop") {
  // The browser's own door: closes every page and the process, nothing else.
  const info = await fetch(`http://127.0.0.1:${JEFF_PORT}/json/version`).then((r) => r.json(), () => null);
  if (info) {
    const ws = new WebSocket(info.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.send(JSON.stringify({ id: 1, method: "Browser.close" }));
    await sleep(500);
  }
  console.log(info ? "closed" : "not running");
} else {
  const b = await connect(JEFF_PORT);
  if (command === "eval") console.log(await b.run(args.join(" ")));
  else if (command === "key") { await b.focusGame(); await b.tap(args[0], Number(args[1] ?? 130)); }
  else if (command === "shot") writeFileSync(args[0], await b.shot());
  else if (command === "dialogs") console.log(await b.run("JSON.stringify([...document.querySelectorAll('dialog')].filter((d) => d.open).map((d) => ({ label: d.getAttribute('aria-label'), text: d.innerText.split(String.fromCharCode(10)).join(' | ').slice(0, 500) })))"));
  else console.log("start | stop | eval <js> | key <code> [ms] | shot <file> | dialogs");
  b.close();
}
process.exit(0);
