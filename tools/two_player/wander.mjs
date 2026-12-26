// Makes Jeff (the headless player 2 of jeff.mjs, port 9801) move about so that you can see how a partner looks in your game: he walks a few tiles, stops, sometimes runs, and (when
// asked) goes into a building and comes out again. He is steered with real key presses and checked against where the server says he is (the owner's /api/partner/position).
//   node tools/two_player/wander.mjs            wanders until stopped (Ctrl+C, or `node tools/two_player/rig.mjs down`, or create wander.stop in the test folder)
//   node tools/two_player/wander.mjs visit      one visit to the building and back, then wanders
//   WANDER_VISITS=1                             goes into the building now and then (off by default)
//   WANDER_SPOT=<file>                          where he may roam (default spots/platinum.json: the town, its outdoor maps, the doors he keeps out of)
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { DIR, JEFF_PORT, config, connect, positionOf, sleep } from "./lib.mjs";

const cfg = config();
const spot = JSON.parse(readFileSync(process.env.WANDER_SPOT ?? new URL("./spots/platinum.json", import.meta.url), "utf8"));
const STOP = `${DIR}/wander.stop`;
// Jeff stands still while trader.mjs is trading for him.
const BUSY = `${DIR}/jeff.busy`;
const arg = process.argv[2];

const b = await connect(JEFF_PORT);
await b.send("Runtime.enable");
await b.focusGame();

// Outdoors: the town and the route under it (walking between the two is not going into a building).
const OUT = new Set(spot.outdoors);

/** Where Jeff is, as the server last heard (the owner's partner endpoint), or null. */
async function where() {
  try {
    const r = await fetch(`${cfg.url}/api/partner/position`, { headers: { cookie: `soul_link_session=${cfg.tokens[0]}` } });
    const j = await r.json();
    if (!j.location) return null;
    // The first tile on a new map is the way in (the doorway): remembered, so that he can find his way back out (the transition reports 0,0 for a moment).
    // Gone from the town into somewhere: the door he went through is kept out of from now on.
    if (OUT.has(lastMap) && !OUT.has(j.location.map) && lastTile) DOORS.push({ front: [lastTile.x, lastTile.z], into: "up" });
    if (OUT.has(j.location.map) && !(j.location.x === 0 && j.location.z === 0)) lastTile = { x: j.location.x, z: j.location.z };
    if (j.location.map !== lastMap && !(j.location.x === 0 && j.location.z === 0)) { entry = lastMap === null || !OUT.has(lastMap) ? entry : { map: j.location.map, x: j.location.x, z: j.location.z }; lastMap = j.location.map; }
    return { ...j.location, age: j.age };
  } catch { return null; }
}
let lastMap = null;
let lastTile = null;
let entry = null;

/** Where the owner is (what Jeff's partner endpoint says: the other player), so that Jeff stays near them and in their view. */
const ownerWhere = () => positionOf(cfg, cfg.tokens[1]);

const KEYS = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" };
const DELTA = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const key = (code, down) => b.key(code, down);
const stopped = () => existsSync(STOP);
/** On the line of approach to a door (the tile in front of it and the six before), when heading for it: a held key at a run takes a step or two more than it was meant to, and one of them is through the door. */
function towardDoor(at, dir) {
  // And never down off the bottom of the town: the ledge there cannot be climbed back.
  if (at && dir === "down" && spot.ledgeBelow !== undefined && at.z >= spot.ledgeBelow) return true;
  // Only a deliberate visit (visit(), below) may go toward a door: a dash along a line must not take him through one, visits on or not.
  if (visiting || !at || at.map !== ROUTE.map) return false;
  return DOORS.some((door) => {
    if (dir !== door.into) return false;
    const [ux, uz] = DELTA[door.into];
    const along = (at.x - door.front[0]) * ux + (at.z - door.front[1]) * uz;
    const across = (at.x - door.front[0]) * uz - (at.z - door.front[1]) * ux;
    return across === 0 && along >= -6 && along <= 0;
  });
}

/** One tile in a direction: the key is held until the server says he is on another tile, then let go (the step finishes by itself). Returns whether he moved. */
async function step(dir, run = false) {
  if (existsSync(BUSY)) { await sleep(500); return false; }
  const from = await where();
  if (!from) return false;
  // The door of the building: not through it (unless visits are on).
  if (towardDoor(from, dir)) return false;
  if (run) await key("KeyZ", true);
  await key(KEYS[dir], true);
  let moved = false;
  for (let t = 0; t < 20 && !stopped(); t++) {
    await sleep(40);
    const now = await where();
    if (now && (now.x !== from.x || now.z !== from.z || now.map !== from.map)) { moved = true; break; }
  }
  await key(KEYS[dir], false);
  if (run) await key("KeyZ", false);
  await sleep(run ? 110 : 250);
  return moved;
}

async function walk(dir, tiles, run = false) {
  if (existsSync(BUSY)) { await sleep(500); return 0; }
  // The key is held for the whole stretch (a person does not let go after every tile): let go once the last tile has been set off for. Returns how many tiles he went.
  const from = await where();
  if (!from || tiles < 1 || towardDoor(from, dir)) return 0;
  const [dx, dz] = DELTA[dir];
  if (run) await key("KeyZ", true);
  await key(KEYS[dir], true);
  let done = 0;
  let movedAt = Date.now();
  while (!stopped() && !existsSync(BUSY) && done < tiles && Date.now() - movedAt < (done ? 420 : 800)) {
    await sleep(25);
    const now = await where();
    if (!now || now.map !== from.map) { done = Math.max(done, 1); break; }
    const gone = (now.x - from.x) * dx + (now.z - from.z) * dz;
    if (gone > done) { done = gone; movedAt = Date.now(); }
  }
  await key(KEYS[dir], false);
  if (run) await key("KeyZ", false);
  await sleep(run ? 90 : 160);
  return done;
}

// What he has learned of the ground: a step that did not work (a wall, a fence, a tree, a person) is remembered for a minute, together with the way back across it. A path is searched over what is not known to be blocked
// (the unknown counts as open), and its first step is taken, so a dead end teaches him to turn round instead of pushing at it.
const walls = new Map();
const OPPOSITE = { up: "down", down: "up", left: "right", right: "left" };
const wallKey = (map, x, z, dir) => `${map}:${x},${z},${dir}`;
const isWall = (map, x, z, dir) => { const t = walls.get(wallKey(map, x, z, dir)); return t !== undefined && Date.now() - t < 60000; };
function markWall(me, dir) {
  const [dx, dz] = DELTA[dir];
  const now = Date.now();
  walls.set(wallKey(me.map, me.x, me.z, dir), now);
  walls.set(wallKey(me.map, me.x + dx, me.z + dz, OPPOSITE[dir]), now);
}

/** The first direction of the shortest path from `me` to (x, z) over what is not known to be blocked (and not towards a door he keeps out of), or null. */
function firstStep(me, x, z) {
  const lowX = Math.min(me.x, x) - 8, highX = Math.max(me.x, x) + 8, lowZ = Math.min(me.z, z) - 8, highZ = Math.max(me.z, z) + 8;
  const parent = new Map([[`${me.x},${me.z}`, null]]);
  const queue = [[me.x, me.z]];
  for (let head = 0; head < queue.length; head++) {
    const [cx, cz] = queue[head];
    if (cx === x && cz === z) {
      const path = [];
      for (let node = parent.get(`${cx},${cz}`); node; node = parent.get(`${node[0]},${node[1]}`)) path.unshift(node[2]);
      let tiles = 1;
      while (tiles < path.length && path[tiles] === path[0]) tiles++;
      return path.length ? { dir: path[0], tiles } : null;
    }
    for (const dir of ["up", "down", "left", "right"]) {
      const [dx, dz] = DELTA[dir];
      const nx = cx + dx, nz = cz + dz;
      if (nx < lowX || nx > highX || nz < lowZ || nz > highZ || parent.has(`${nx},${nz}`)) continue;
      if (isWall(me.map, cx, cz, dir) || towardDoor({ map: me.map, x: cx, z: cz }, dir)) continue;
      parent.set(`${nx},${nz}`, [cx, cz, dir]);
      queue.push([nx, nz]);
    }
  }
  return null;
}

/** Walks to a tile of the same map, a step at a time along the path of firstStep, giving up after about `attempts` times four steps. */
async function goTo(x, z, run = false, attempts = 24) {
  for (let attempt = 0; attempt < attempts * 4 && !stopped(); attempt++) {
    const me = await where();
    if (!me) return false;
    if (me.x === x && me.z === z) return true;
    const stretch = firstStep(me, x, z);
    // Boxed in by what he took for walls (a person had stood there): forget them and look again.
    if (!stretch) { walls.clear(); await sleep(300); continue; }
    const went = await walk(stretch.dir, stretch.tiles, run);
    // Stopped short: what is in the way is just beyond where he got to.
    if (went < stretch.tiles) {
      const now = await where();
      if (now) markWall(now, stretch.dir);
    }
  }
  return false;
}

// The building and the way to it. From the road: to the tile in front of the door, then up through it.
const ROUTE = spot.route;
// The doors he keeps out of (the tile in front of each, and the way in), and any other he is ever found to have gone through.
const DOORS = spot.keepOut.map((door) => ({ ...door }));

let visiting = false;
async function visit() {
  visiting = true;
  try { await visitDoor(); } finally { visiting = false; }
}

async function visitDoor() {
  console.log("[wander] going to the door");
  const me0 = await where();
  if (!me0 || me0.map !== ROUTE.map) { console.log("[wander] not on the town map"); return; }
  const ok = await goTo(ROUTE.front[0], ROUTE.front[1]);
  if (!ok) { console.log("[wander] could not reach the door"); return; }
  await walk(ROUTE.into, 2);
  // The door takes a moment (the step onto it, the fade, the new map) and the server's last word of him is old until the new map says its first tile: wait for it, or he is taken to be
  // still outside and the walk out below never happens (he was then found inside by the loop and sent to the nearest stairs).
  let me = null;
  for (let t = 0; t < 40 && !stopped(); t++) {
    await sleep(500);
    me = await where();
    if (me && me.map !== ROUTE.map && me.age < 1.5 && !(me.x === 0 && me.z === 0)) break;
  }
  await sleep(800);
  me = await where();
  console.log("[wander] inside?", JSON.stringify(me));
  if (me && me.map !== ROUTE.map) {
    // Look about a little in there, then out the way he came (the door is straight behind him).
    await walk("up", 2); await sleep(1500); await walk("left", 1); await sleep(1200); await walk("right", 1); await sleep(1500);
    const out = ROUTE.into === "up" ? "down" : ROUTE.into === "down" ? "up" : ROUTE.into === "left" ? "right" : "left";
    for (let t = 0; t < 12 && !stopped(); t++) {
      await walk(out, 1);
      me = await where();
      if (me && me.map === ROUTE.map) break;
    }
    await sleep(1500);
    console.log("[wander] back outside?", JSON.stringify(await where()));
  }
}

// Visits to the building are off unless asked for (WANDER_VISITS=1 or the "visit" argument): he stays out in the town. If he ends up inside anyway (a door stepped on by accident), he walks straight out.
const VISITS = process.env.WANDER_VISITS === "1" || arg === "visit";
for (const code of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyZ"]) await key(code, false);

/** Out of a building by the door straight below (the inside of the Pokémon Center: door at the bottom, in line with where he comes in). */
async function leave() {
  console.log("[wander] inside, leaving");
  for (let t = 0, blocked = 0; t < 40 && !stopped(); t++) {
    const now = await where();
    if (now && now.map === ROUTE.map) break;
    // On another floor of the building (the stairs took him up): down the stairs first, the way out is on the floor below.
    const upstairs = spot.upstairs;
    if (upstairs && now && now.map === upstairs.map) {
      await goTo(upstairs.stairs[0], upstairs.stairs[1], false, 8);
      await walk(upstairs.into, 3);
      await sleep(1500);
      continue;
    }
    // Back to the doorway he came in by (or the one the spot file names, when he was already in), then straight down and out.
    const doorway = (now && spot.doorways?.[now.map]) || (entry && now && entry.map === now.map ? entry : spot.insideDoorway);
    if (now && (now.x !== doorway.x || now.z !== doorway.z)) { await goTo(doorway.x, doorway.z, false, 8); continue; }
    if (!(await step("down", false))) { blocked++; await sleep(300 * blocked); }
  }
  await sleep(1200);
  console.log("[wander] outside again?", JSON.stringify(await where()));
}

// Where he stays when the owner is not on this map (inside a building, in another town): in the town, by the door.
const home = { map: ROUTE.map, x: ROUTE.front[0] + spot.homeOffset[0], z: ROUTE.front[1] + spot.homeOffset[1] };
console.log("[wander] starting at", JSON.stringify(home));
let lastVisit = Date.now() - 20000;
if (arg === "visit") { await visit(); lastVisit = Date.now(); }

const pick = (a, c) => a + Math.floor(Math.random() * (c - a + 1));
/** Turns on the spot (a short press: the game turns before it walks). */
async function turn(dir) {
  if (existsSync(BUSY)) return;
  // A tap towards the way he already faces is a step: not towards the door.
  const at = await where();
  if (towardDoor(at, dir)) return;
  await key(KEYS[dir], true); await sleep(85); await key(KEYS[dir], false); await sleep(200);
}

for (let round = 0; !stopped(); round++) {
  if (existsSync(BUSY)) { await sleep(500); continue; }
  const me = await where();
  if (!me) { await sleep(1000); continue; }
  if (!OUT.has(me.map)) { await leave(); continue; }
  // Down on the route: back up into town, where the owner is.
  if (me.map !== ROUTE.map) { await goTo(home.x, home.z, true, 30); continue; }
  const owner = await ownerWhere();
  const centre = owner && owner.map === me.map ? owner : home;
  const far = centre ? Math.hypot(me.x - centre.x, me.z - centre.z) : 0;
  // Too far from the owner to be on their screen: back toward them, at a run.
  if (far > 5 && centre) { await goTo(centre.x + pick(-3, 3), centre.z + pick(-2, 2), true, 40); continue; }
  // Now and then into the building and out (only when the owner is near enough to see him go).
  if (VISITS && Date.now() - lastVisit > 90000 && (!owner || Math.hypot(owner.x - ROUTE.front[0], owner.z - ROUTE.front[1]) < 14)) { await visit(); lastVisit = Date.now(); continue; }
  const roll = Math.random();
  if (roll < 0.4 && centre) {
    // To somewhere else near them (not beside them), sometimes at a run, then a look about.
    // Any of the four ways (a wall on one side must not keep him in the same corner), and a blocked way is given up sooner.
    const sign = Math.random() < 0.5 ? -1 : 1;
    const horizontal = Math.random() < 0.5;
    const dx = horizontal ? pick(2, 5) * sign : pick(-3, 3);
    const dz = horizontal ? pick(-2, 2) : pick(2, 4) * sign;
    await goTo(centre.x + dx, centre.z + dz, Math.random() < 0.4, 6);
    await sleep(500 + Math.random() * 1800);
  } else if (roll < 0.6) {
    // A dash along a line.
    const options = ["up", "down", "left", "right"];
    let dir = options[Math.floor(Math.random() * 4)];
    if (far > 3 && centre) dir = Math.abs(centre.x - me.x) > Math.abs(centre.z - me.z) ? (centre.x > me.x ? "right" : "left") : centre.z > me.z ? "down" : "up";
    await walk(dir, pick(1, 3), true);
    await sleep(300 + Math.random() * 900);
  } else if (roll < 0.8 && centre) {
    // Round the owner: a few corners of a square about them, at a walk.
    const r = 3;
    for (const [dx, dz] of [[r, -r], [r, r], [-r, r], [-r, -r]].sort(() => Math.random() - 0.5).slice(0, 2)) await goTo(centre.x + dx, centre.z + dz, false, 5);
    await sleep(400 + Math.random() * 1200);
  } else {
    // Stands about: turns this way and that.
    for (let k = 0; k < pick(2, 4) && !stopped(); k++) { await turn(["up", "down", "left", "right"][Math.floor(Math.random() * 4)]); await sleep(500 + Math.random() * 1200); }
  }
}
if (existsSync(STOP)) unlinkSync(STOP);
console.log("[wander] stopped");
b.close();
process.exit(0);
