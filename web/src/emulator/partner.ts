// Seeing your partner in your own game. Their character is drawn over the picture of the game, at the place of the game's own world where they are: the game's camera says
// how the world becomes the picture, so a point of the world has a place on the screen to the pixel (checked against every person standing on a real map: see
// partner.test.ts). Nothing is put into the game: no memory is written and no game code is run, so a save cannot be touched by it. (The first plan put a real person
// object into the game; the game writes every one it has into the player's save, so that could not be made safe. See docs/MULTIPLAYER_PLAN.md.)
import type { Peek, ReaderGame } from "./gameReader";

export type Vec3 = readonly [number, number, number];

/** What the game's camera is, as far as a point's place on the screen goes: where it stands, what it looks at, which way is up, and how wide it sees. */
export interface Camera {
  eye: Vec3;
  target: Vec3;
  up: Vec3;
  /** The cotangent of half the field of view, from the sine and cosine the game keeps. */
  cot: number;
  /** Width over height of the picture. */
  aspect: number;
}

/** A tile is 16 units of the game's world across; a person stands in the middle of one. */
export const TILE = 16;
export const tileCentre = (tile: number) => tile * TILE + TILE / 2;

/** The game's own screens are 256 by 192 each (the world is on the top one). */
export const SCREEN_WIDTH = 256;
export const SCREEN_HEIGHT = 192;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const length = Math.hypot(...a); return [a[0] / length, a[1] / length, a[2] / length]; };

/** Where a point of the world is on the top screen (in the game's own pixels, which can be outside it), and how far in front of the camera it is; null behind the camera. */
export function project(camera: Camera, point: Vec3): { x: number; y: number; depth: number } | null {
  const forward = unit(sub(camera.target, camera.eye));
  const right = unit(cross(forward, camera.up));
  const up = cross(right, forward);
  const offset = sub(point, camera.eye);
  const depth = dot(forward, offset);
  if (!(depth > 0)) return null;
  const k = camera.cot;
  return {
    x: ((1 + (k / camera.aspect) * (dot(right, offset) / depth)) / 2) * SCREEN_WIDTH,
    y: ((1 - k * (dot(up, offset) / depth)) / 2) * SCREEN_HEIGHT,
    depth,
  };
}

/** Which side of the player a tile is on as the camera looks along the ground: 1 behind them (further from the camera), -1 in front (nearer), 0 level (beside them). The game's own pictures
 *  of people are put in this order, whatever the heights are: a Pokémon a tile behind its owner on a stair is behind them, even where the stair is high enough that its own distance from
 *  the camera is the shorter. */
export function sideOnGround(camera: Camera, hero: { x: number; z: number }, place: { x: number; z: number }): 1 | 0 | -1 {
  const fx = camera.target[0] - camera.eye[0];
  const fz = camera.target[2] - camera.eye[2];
  const length = Math.hypot(fx, fz) || 1;
  const along = ((place.x - hero.x) * fx + (place.z - hero.z) * fz) / length;
  return along > 0.3 ? 1 : along < -0.3 ? -1 : 0;
}

/** How many of the game's pixels one unit of the world is at a depth: the size of anything standing there. */
export const pixelsPerUnit = (camera: Camera, depth: number) => (SCREEN_WIDTH / 2) * (camera.cot / camera.aspect) / depth;

/** How many tiles a position may move between two looks and still be a walk: more is a door, a fly, a teleport or a state loaded. */
export const WARP_TILES = 3;

/** The maps of the game being played that are parts of its open world (the routes and towns on one grid, from its table): their coordinates run on from one to the next. */
let openWorld: ReadonlySet<number> = new Set();
export function setOpenWorld(maps: Iterable<number>) {
  openWorld = new Set(maps);
}

/** Whether two map numbers share their coordinates: the same map, or two maps of the open world. A partner on the next route over is then on the player's screen as much as one on the
 *  same map. Anything else (inside a building, another floor) has coordinates of its own. */
export const sameWorld = (a: number, b: number) => a === b || (openWorld.has(a) && openWorld.has(b));

/** Whether going from map `from` to map `to` with the position moving `jump` tiles is a warp (a door, stairs, a fly) and not a walk. Walking over the border between two maps of the open
 *  world is not one; a change to or from any other map is, however small the jump (the stairs between two floors can land next to where they started). */
export function isWarp(from: number, to: number, jump: number, far = WARP_TILES): boolean {
  return !sameWorld(from, to) || jump > far;
}

/** What is known of where the other player is: the game's own map number and tile, and which way they face (the game's: 0 up the screen, 1 down, 2 left, 3 right). */
export interface PartnerPose {
  map: number;
  x: number;
  z: number;
  facing: number;
  /** Where they are exactly (between two tiles while they walk), when their page says: then their walk is played back as it happened (TimedTrack). With it, their page's clock in
   *  milliseconds and the number of the game's frame, both at the moment this was read. */
  fx?: number;
  fz?: number;
  ms?: number;
  f?: number;
  /** 1 while their game has their figure hidden (it has gone into a door), else 0 or absent. */
  hid?: number;
  /** How high their figure stands (a stair or a ramp rises), in the game's units; absent: not said (then it is drawn at this player's own height). */
  hy?: number;
}

/** What this player's own game is showing: where the player is, and the camera. */
export interface View {
  map: number;
  x: number;
  z: number;
  /** Which way the player faces (the game's: 0 up the screen, 1 down, 2 left, 3 right). */
  facing: number;
  /** Where the player is, exactly, in tiles (between two while they walk): the game keeps it to a fraction of a tile, the camera follows it. */
  at: { x: number; z: number };
  /** What the player is doing: 0 walking or running, 1 on the bike, 2 surfing, 16 and up fishing, using a field move and the like (PlayerAvatar.playerAvatarState). */
  state: number;
  /** The game has hidden the player's own picture (the status word of the player's map object has its HIDE bit: MAP_OBJ_STATUS_HIDE, bit 9): the player stepped onto a door's tile and
   *  has gone into it, a moment before the screen fades and the map changes. */
  hidden?: boolean;
  /** The game's world is on the screen (not a battle, not a screen such as the party): the camera and positions are only meaningful then. */
  running: boolean;
  /** How high the player stands (the partner is drawn at this height: their own is not known, and the ground is mostly level). */
  height: number;
  camera: Camera;
}

const fixed = (raw: number) => (raw | 0) / 4096;

/** The view of the game, from its memory by the table's offsets; null while the game is not showing the world (a title screen, a battle, a map being loaded). */
export function readView(peek: Peek, game: ReaderGame): View | null {
  const spec = game.position;
  const overlay = game.overlay;
  if (!spec || !overlay) return null;
  const dword = (address: number): number | null => {
    const bytes = peek(address, 4);
    return bytes ? (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0 : null;
  };
  const inRam = (value: number | null): value is number => value !== null && value >= game.ramStart + 0x100 && value < game.ramStart + game.ramBytes - 0x100;
  const save = dword(game.basePointer);
  if (!inRam(save)) return null;
  const fieldSystem = dword(save + spec.field_system);
  if (!inRam(fieldSystem)) return null;
  const avatar = dword(fieldSystem + spec.avatar);
  const location = dword(fieldSystem + spec.location);
  const cameraAt = dword(fieldSystem + overlay.camera);
  if (!inRam(avatar) || !inRam(location) || !inRam(cameraAt)) return null;
  const object = dword(avatar + spec.map_object);
  if (!inRam(object)) return null;

  const read = (address: number): number | null => { const value = dword(address); return value === null ? null : fixed(value); };
  const triple = (address: number): Vec3 | null => {
    const parts = [read(address), read(address + 4), read(address + 8)];
    return parts.every((part) => part !== null) ? (parts as unknown as Vec3) : null;
  };
  const eye = triple(cameraAt + overlay.camera_eye);
  const target = triple(cameraAt + overlay.camera_target);
  const up = triple(cameraAt + overlay.camera_up);
  const sin = read(cameraAt + overlay.camera_sin_fov);
  const cos = read(cameraAt + overlay.camera_cos_fov);
  const aspect = read(cameraAt + overlay.camera_aspect);
  const map = dword(location);
  const x = dword(object + spec.x);
  const z = dword(object + spec.z);
  const facing = dword(object + spec.facing);
  const height = read(object + overlay.object_pos + 4);
  const state = overlay.avatar_state === undefined ? 0 : dword(avatar + overlay.avatar_state);
  const status = overlay.object_status === undefined || overlay.object_hide === undefined ? null : dword(object + overlay.object_status);
  const hidden = status !== null && (status & (overlay.object_hide as number)) !== 0;
  const trade = game.trade;
  const running = trade && typeof trade.field_running_map === "number" ? dword(fieldSystem + trade.field_running_map) === 1 : true;
  const exactX = read(object + overlay.object_pos);
  const exactZ = read(object + overlay.object_pos + 8);
  if (!eye || !target || !up || sin === null || cos === null || aspect === null || map === null || x === null || z === null || facing === null || height === null || exactX === null || exactZ === null || state === null) return null;
  // A camera that is not a plain look-at (zero field of view, eye on the target) is one this cannot place anything with.
  if (!(sin > 0) || !(aspect > 0) || Math.hypot(...sub(target, eye)) < 1) return null;
  // Where the player is drawn is where the camera looks, not where the game's memory has the player: the memory is a frame ahead of the camera on every other frame (the player's position
  // steps two frames at a time, the camera follows a frame behind), and the picture keeps the player in the middle. Anything placed by the memory's position wobbles against the
  // player by that step on every step. A camera that is not on the player (a scene) is not used.
  const drawn = { x: (target[0] - TILE / 2) / TILE, z: (target[2] - TILE / 2) / TILE };
  const memory = { x: (exactX - TILE / 2) / TILE, z: (exactZ - TILE / 2) / TILE };
  const at = Math.hypot(drawn.x - memory.x, drawn.z - memory.z) <= 0.6 ? drawn : memory;
  return { map, x, z, facing, height, state, hidden, running, at, camera: { eye, target, up, cot: cos / sin, aspect } };
}

/** Where the partner's feet are on the top screen, in the game's pixels, and how big a unit of the world is there; null when they are not in the same place as the player (another
 *  map), or are not in front of the camera. `at` is the tile they are on, which can be between two (see PartnerMotion). */
export function partnerOnScreen(view: View, pose: { map: number }, at: { x: number; z: number }, height: number = view.height): { x: number; y: number; scale: number; depth: number } | null {
  if (!sameWorld(pose.map, view.map)) return null;
  const spot = project(view.camera, [tileCentre(at.x), height, tileCentre(at.z)]);
  return spot ? { x: spot.x, y: spot.y, scale: pixelsPerUnit(view.camera, spot.depth), depth: spot.depth } : null;
}

/** Walks the partner from tile to tile instead of jumping: a new position starts a short walk from where the figure is now. Further than a few tiles (a door, a fly) is not a
 *  walk, and the figure is there at once. */
/** One tile in each way a person can face: 0 up the screen, 1 down, 2 left, 3 right. */
const STEP = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;

/** A step the partner took, waiting to be shown. */
interface Waiting {
  x: number;
  z: number;
  facing: number;
  /** When it came (milliseconds), and how long a tile takes at the pace it came at. */
  arrived: number;
  pace: number;
}

/** A position of theirs with its time, and how far they had walked when they were there. */
interface Sample {
  t: number;
  f: number;
  map: number;
  x: number;
  z: number;
  tile: { x: number; z: number };
  facing: number;
  walked: number;
  /** Their game had their figure hidden (it had gone into a door). */
  hidden: boolean;
  /** How high they stood, when they said. */
  y?: number;
}

/** Nothing came for longer than this: they were standing (a page says a new place every few hundredths of a second while its player moves). */
const STILL_AFTER_MS = 130;
/** How long before a first step after standing they are taken to have set off. */
const SET_OFF_MS = 45;
/** How far behind the newest position the playback runs, at least and at most: enough for the next to have come when it is needed, on a line that is not even. */
const LEAST_BEHIND_MS = 90;
const MOST_BEHIND_MS = 260;

/** The other player's walk, played back as it happened: each position carries where exactly they were and when (by their page's clock), and it is shown a fraction of a second later, in
 *  between the two nearest. Walking, running, turning, the bike and Fast Forward all come out as they were, and a line that delivers unevenly makes no hurrying and stopping. */
export class TimedTrack {
  private samples: Sample[] = [];
  /** This page's clock less theirs, for the last positions: the least of them is the line at its quickest, the spread is how uneven it is. */
  private offsets: number[] = [];
  private offset = 0;
  private behind = 110;

  constructor(private readonly farTiles = 4) {}

  push(pose: PartnerPose & { fx: number; fz: number; ms: number; f: number }, now: number) {
    const offset = now - pose.ms;
    // Their page was opened again (another clock): what was known is of no use.
    if (this.offsets.length && Math.abs(offset - this.offset) > 2000) {
      this.samples = [];
      this.offsets = [];
    }
    this.offsets.push(offset);
    if (this.offsets.length > 90) this.offsets.shift();
    this.offset = Math.min(...this.offsets);
    const sorted = [...this.offsets].sort((a, b) => a - b);
    const uneven = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] - this.offset;
    const wanted = Math.min(MOST_BEHIND_MS, Math.max(LEAST_BEHIND_MS, uneven + 70));
    // Further behind quickly when the line turns uneven, back again slowly (the figure must not be seen to jump for it).
    this.behind += Math.max(-1, Math.min(12, wanted - this.behind));

    const last = this.samples[this.samples.length - 1];
    if (last && pose.ms <= last.t) return;
    const sample: Sample = { t: pose.ms, f: pose.f, map: pose.map, x: pose.fx, z: pose.fz, tile: { x: pose.x, z: pose.z }, facing: pose.facing, walked: last?.walked ?? 0, hidden: pose.hid === 1, y: pose.hy };
    const far = last ? Math.hypot(pose.fx - last.x, pose.fz - last.z) : 0;
    if (!last || isWarp(last.map, pose.map, far, this.farTiles)) {
      // A door, a fly: there at once, when the time comes.
      this.samples = last ? [{ ...sample, t: pose.ms - 1 }, sample] : [sample];
      return;
    }
    if (pose.ms - last.t > STILL_AFTER_MS) this.samples.push({ ...last, t: pose.ms - SET_OFF_MS, f: pose.f - 3 });
    sample.walked = last.walked + far;
    this.samples.push(sample);
    while (this.samples.length > 2 && this.samples[1].t < pose.ms - 2000) this.samples.shift();
  }

  /** How they look at `now`: where, which way they face, whether they are walking, how far they have walked (the feet keep time with it) and how fast, in tiles a frame of their game. */
  look(now: number): { map: number; x: number; z: number; facing: number; moving: boolean; walked: number; perFrame: number; hidden: boolean; height: number | null } | null {
    const samples = this.samples;
    if (!samples.length) return null;
    const time = now - this.offset - this.behind;
    let i = samples.length - 1;
    while (i > 0 && samples[i].t > time) i--;
    const a = samples[i];
    const b = samples[i + 1] ?? a;
    const k = b === a || time <= a.t ? 0 : Math.min(1, (time - a.t) / (b.t - a.t));
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const moving = k > 0 && length > 0.004;
    return { map: a.map, x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, facing: k > 0 ? b.facing : a.facing, moving, walked: a.walked + length * k, perFrame: length / Math.max(1, b.f - a.f), hidden: a.hidden, height: a.y === undefined ? null : b.y === undefined ? a.y : a.y + (b.y - a.y) * k };
  }

  /** The tile of the newest position: where meeting them is decided. */
  get newest(): { map: number; x: number; z: number } | null {
    const last = this.samples[this.samples.length - 1];
    return last ? { map: last.map, x: last.tile.x, z: last.tile.z } : null;
  }
}

export class PartnerMotion {
  /** Their walk played back from timed positions, when their page sends those; otherwise (null) the steps from tile to tile below. */
  private track: TimedTrack | null = null;
  private from = { x: 0, z: 0 };
  private to = { x: 0, z: 0 };
  private startedAt = -Infinity;
  private span = 0;
  private known = false;
  /** Which way the figure faces: the way of the step it is on, or, standing, the way the player last said they face. */
  facing = 1;
  map = -1;

  /** The steps that have come and not been shown yet. They are shown one after the other at an even pace, each starting when the one before ends (or, if it came later, when it came plus
   *  `delay` when the figure had stopped): the steps come down the line a little early or late (the player's game is looked at a few times a second, the line has its own delays), and a figure that starts each
   *  at the moment it hears of it hurries and stops by turns. A short wait before showing them is what makes the walk even. */
  private queue: Waiting[] = [];
  private lastArrival = -Infinity;
  /** How many steps have been started: the foot that comes next alternates with each. */
  private steps = 0;
  /** How long a tile takes in the step on now: a walk (`milliseconds`, the game's sixteen frames) or a run (half of that). */
  private pace: number;

  /** `milliseconds` is how long a tile takes to walk; steps that come less than three quarters of that apart are a run, at half of it (never less than `quickest`). `delay` is the wait
   *  before a step that came when the figure was not busy is shown. */
  constructor(private readonly milliseconds = 267, private readonly farTiles = 4, private readonly quickest = 110, private readonly delay = 90) {
    this.pace = milliseconds;
  }

  /** Where the figure is going to be when everything that has come has been shown. */
  private get last(): { x: number; z: number } {
    return this.queue.length ? this.queue[this.queue.length - 1] : this.to;
  }

  push(pose: PartnerPose, now: number) {
    if (pose.ms !== undefined && pose.fx !== undefined && pose.fz !== undefined) {
      if (!this.track) {
        this.track = new TimedTrack(this.farTiles);
        this.queue = [];
        this.map = pose.map;
        this.facing = pose.facing;
      }
      this.track.push({ ...pose, fx: pose.fx, fz: pose.fz, ms: pose.ms, f: pose.f ?? 0 }, now);
      this.known = true;
      return;
    }
    if (this.track) {
      // A position without a time (the first word after the line was down): start afresh from it.
      this.track = null;
      this.known = false;
    }
    // What was due to be shown before this one came is shown first (so that how far behind the figure is, which sets how it hurries, is judged at the right time).
    this.advance(now);
    const tail = this.last;
    // The same tile again (the position is asked for more often than it changes): nothing starts over; they may only have turned.
    if (this.known && pose.map === this.map && pose.x === tail.x && pose.z === tail.z) {
      if (this.queue.length) this.queue[this.queue.length - 1].facing = pose.facing;
      else if (!this.moving(now)) this.facing = pose.facing;
      return;
    }
    const far = !this.known || isWarp(this.map, pose.map, Math.hypot(pose.x - tail.x, pose.z - tail.z), this.farTiles);
    if (far) {
      // A door, a fly, a change of map: they are there at once.
      this.from = { x: pose.x, z: pose.z };
      this.to = { x: pose.x, z: pose.z };
      this.queue = [];
      this.span = 0;
      this.startedAt = now;
      this.known = true;
      this.facing = pose.facing;
      this.map = pose.map;
      this.lastArrival = now;
      return;
    }
    const gap = now - this.lastArrival;
    this.lastArrival = now;
    this.map = pose.map;
    this.queue.push({ x: pose.x, z: pose.z, facing: pose.facing, arrived: now, pace: gap < this.milliseconds * 0.75 ? Math.max(this.quickest, this.milliseconds / 2) : this.milliseconds });
  }

  /** Starts the steps whose time has come. */
  private advance(now: number) {
    while (this.queue.length) {
      const next = this.queue[0];
      // A step that came while the figure was still busy follows the one before at once it ends. One that came after the figure had stopped (the start of a walk, or a late step) waits a
      // moment first, so that the steps after it have time to come.
      const free = this.startedAt + this.span;
      const begin = free >= next.arrived ? free : next.arrived + this.delay;
      if (now < begin) break;
      // Behind (steps came faster than they could be shown): the figure hurries a little to catch up, so it never falls far behind the player.
      const behind = this.queue.length - 1;
      this.queue.shift();
      this.from = this.to;
      this.to = { x: next.x, z: next.z };
      this.startedAt = begin;
      this.pace = next.pace;
      this.span = next.pace * Math.hypot(next.x - this.from.x, next.z - this.from.z) * (behind >= 2 ? 0.6 : behind === 1 ? 0.85 : 1);
      this.facing = next.facing;
      this.steps += 1;
    }
  }

  /** Where the figure is (in tiles, between two while it walks). */
  at(now: number): { x: number; z: number } {
    const look = this.track?.look(now);
    if (look) {
      this.map = look.map;
      this.facing = look.facing;
      return { x: look.x, z: look.z };
    }
    this.advance(now);
    const done = this.span <= 0 ? 1 : Math.min(1, Math.max(0, (now - this.startedAt) / this.span));
    return { x: this.from.x + (this.to.x - this.from.x) * done, z: this.from.z + (this.to.z - this.from.z) * done };
  }

  /** How high the figure stands now (a stair or a ramp rises), when their page says; null when it does not (then this player's own height is the best there is). */
  height(now: number): number | null {
    return this.track?.look(now)?.height ?? null;
  }

  /** Whether their game has the figure hidden now (it went into a door), as it was when they were where the figure is now. */
  hidden(now: number): boolean {
    return !!this.track?.look(now)?.hidden;
  }

  /** Whether the figure is still walking. */
  moving(now: number): boolean {
    if (this.track) return !!this.track.look(now)?.moving;
    this.advance(now);
    return this.known && now < this.startedAt + this.span && (this.from.x !== this.to.x || this.from.z !== this.to.z);
  }

  /** How many milliseconds a tile takes the figure now (a walk or a run). */
  get tileMs(): number {
    return this.pace;
  }

  /** How the figure looks this moment, for the pictures the game's people have: walking or running (a step at the pace of a run), in the first or second half of the tile, and which foot. */
  stride(now: number): { moving: boolean; secondHalf: boolean; odd: boolean; running: boolean } {
    const look = this.track?.look(now);
    // A walk is a tile in sixteen frames, a run in eight.
    if (look) return { moving: look.moving, secondHalf: look.walked % 1 >= 0.5, odd: Math.floor(look.walked) % 2 === 1, running: look.perFrame > 0.09 };
    const moving = this.moving(now);
    const done = this.span <= 0 ? 1 : (now - this.startedAt) / this.span;
    return { moving, secondHalf: done >= 0.5, odd: this.steps % 2 === 1, running: this.pace < this.milliseconds };
  }

  /** The tile the partner is on (or walking to): where meeting them is decided, not where the figure is drawn this frame. */
  get tile(): { map: number; x: number; z: number } {
    const newest = this.track?.newest;
    if (newest) return newest;
    const last = this.last;
    return { map: this.map, x: last.x, z: last.z };
  }

  clear() {
    this.track = null;
    this.known = false;
    this.map = -1;
    this.queue = [];
  }

  get present() {
    return this.known;
  }
}

/** The path a figure has walked, as it happened (the exact positions, a frame at a time), so that the Pokémon following it can be put exactly a given distance back along it: it
 *  goes where the figure went, at the figure's own speed, never hurries or stops by itself, and when the figure stops it stands where it was, that far behind. */
export class Trail {
  private points: { x: number; z: number; y: number }[] = [];
  private map = -1;
  private movedAt = -Infinity;
  private way = 1;
  /** How far the figure has walked since the path began, in tiles (the Pokémon's steps are counted from it, so its feet keep time with the ground it covers). */
  private walked = 0;
  /** The path began at a door (the figure came onto this map from another): the Pokémon that follows it comes out of the door after it, instead of being somewhere behind. */
  private through = false;
  /** Which way the figure faces now. */
  facing = 1;
  /** Since when the game has had the figure hidden (it went into a door), or -Infinity. */
  private hiddenSince = -Infinity;

  /** The figure is here now. Another map, or a long way from the last place (a door, a fly), starts the path again. `hidden`: the game does not show the figure (it has gone into a door). */
  push(map: number, x: number, z: number, facing: number, now: number, y = 0, hidden = false) {
    const last = this.points[this.points.length - 1];
    this.facing = facing;
    if (!hidden) this.hiddenSince = -Infinity;
    else if (this.hiddenSince === -Infinity) this.hiddenSince = now;
    if (!last || isWarp(this.map, map, Math.hypot(x - last.x, z - last.z))) {
      // Another map the figure walked onto through a door is a door; a long way on the same map (a fly, a teleport, a state loaded) is not, and what follows is put behind the figure at once.
      this.through = !!last && map !== this.map;
      this.points = [{ x, z, y }];
      this.map = map;
      this.way = facing;
      this.movedAt = -Infinity;
      this.walked = 0;
      return;
    }
    // Walked over the border between two maps of the open world (a route and a town): the same path goes on, under the new map's number.
    this.map = map;
    if (Math.hypot(x - last.x, z - last.z) < 0.02) return;
    this.walked += Math.hypot(x - last.x, z - last.z);
    this.points.push({ x, z, y });
    this.movedAt = now;
    // Only as much of the path as can be reached is kept.
    let length = 0;
    for (let i = this.points.length - 1; i > 0 && length < 6; i--) length += Math.hypot(this.points[i].x - this.points[i - 1].x, this.points[i].z - this.points[i - 1].z);
    while (this.points.length > 2 && length >= 6) {
      length -= Math.hypot(this.points[1].x - this.points[0].x, this.points[1].z - this.points[0].z);
      this.points.shift();
    }
  }

  get present(): boolean {
    return this.points.length > 0;
  }

  get currentMap(): number {
    return this.map;
  }

  /** How far the figure has walked along this path, in tiles. */
  get distance(): number {
    return this.walked;
  }

  /** How long the figure has been hidden by the game, in milliseconds (0 when it is not). */
  hiddenFor(now: number): number {
    return this.hiddenSince === -Infinity ? 0 : Math.max(0, now - this.hiddenSince);
  }

  /** Whether the path began at a door. */
  get cameThroughDoor(): boolean {
    return this.through;
  }

  /** Where the figure is now, in tiles. */
  get head(): { x: number; z: number; y: number } | null {
    return this.points[this.points.length - 1] ?? null;
  }

  /** The place `distance` tiles back along the path, which way the figure was going there (0 up, 1 down, 2 left, 3 right), and whether the figure is walking now. When the path is
   *  shorter than that (the figure has only just arrived) it goes on straight back the way the figure first faced. */
  behind(distance: number, now: number): { x: number; z: number; y: number; heading: number; moving: boolean } | null {
    const n = this.points.length;
    if (!n) return null;
    const heading = (from: { x: number; z: number }, to: { x: number; z: number }) => (Math.abs(to.x - from.x) > Math.abs(to.z - from.z) ? (to.x > from.x ? 3 : 2) : to.z > from.z ? 1 : 0);
    const moving = now - this.movedAt < 120;
    let remaining = distance;
    for (let i = n - 1; i >= 1; i--) {
      const from = this.points[i - 1];
      const to = this.points[i];
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      if (remaining <= length) {
        const t = length ? remaining / length : 0;
        return { x: to.x + (from.x - to.x) * t, z: to.z + (from.z - to.z) * t, y: to.y + (from.y - to.y) * t, heading: heading(from, to), moving };
      }
      remaining -= length;
    }
    const first = this.points[0];
    const way = n > 1 ? heading(first, this.points[1]) : this.way;
    // Out of a door: what follows is in the doorway until the figure is a tile on, not behind it in a wall.
    if (this.through && this.walked < FOLLOW_DISTANCE + 0.001) return { x: first.x, z: first.z, y: first.y, heading: way, moving };
    const [dx, dz] = STEP[way] ?? STEP[1];
    return { x: first.x - dx * remaining, z: first.z - dz * remaining, y: first.y, heading: way, moving };
  }
}

/** How long the Pokémon that follows takes to step after its owner into a door: a tile at a walk is sixteen frames. */
const DOOR_STEP_MS = (16 / 60) * 1000;

/** How far behind its owner a following Pokémon stands, in tiles, and how far to the side (toward the right of the screen) it stands when its owner goes up or down the screen. */
export const FOLLOW_DISTANCE = 1;
export const FOLLOW_SIDE = 0;

/** Where a Pokémon that follows `owner` is this moment (tiles), how high the ground is there, which way it is going, whether it is walking, and which way it faces: a set distance
 *  back along the path its owner walked, as the game's own does (HeartGold and SoulSilver: it steps into the tile its owner left). It faces the way it last walked, and turns only
 *  when it walks: its owner turning on the spot, or stopping, does not turn it. `toward` is a tile it looks at instead (the player who is talking to it). Null before the owner is known. */
export function followPlace(owner: Trail, now: number, toward?: { x: number; z: number } | null): { place: { x: number; z: number }; height: number; heading: number; moving: boolean; facing: number; step: boolean } | null {
  // The figure has stepped onto a door's tile and gone into it: what follows takes the step after it (as the game's own does) at the pace of its walk, and is gone into the door too.
  const gone = owner.hiddenFor(now);
  const distance = gone > 0 ? FOLLOW_DISTANCE - gone / (DOOR_STEP_MS) : FOLLOW_DISTANCE;
  if (gone > 0 && distance <= 0.02) return null;
  const back = owner.head ? owner.behind(Math.max(0, distance), now) : null;
  if (!back) return null;
  // Through a door: it is not there until the figure has taken a step away from the doorway (then it steps out of it).
  if (owner.cameThroughDoor && owner.distance < 0.4) return null;
  const vertical = back.heading === 0 || back.heading === 1;
  // Its feet keep time with the ground it covers: the standing picture for the first half of every tile, the stepping one for the second.
  const entering = gone > 0;
  const step = entering ? gone >= DOOR_STEP_MS / 2 : back.moving && Math.floor(Math.max(0, owner.distance - FOLLOW_DISTANCE) * 2) % 2 === 1;
  const place = { x: back.x + (vertical ? FOLLOW_SIDE : 0), z: back.z };
  let facing = back.heading;
  if (toward) {
    const dx = toward.x - place.x;
    const dz = toward.z - place.z;
    if (Math.hypot(dx, dz) > 0.01) facing = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 3 : 2) : dz > 0 ? 1 : 0;
  }
  return { place, height: back.y, heading: back.heading, moving: entering || back.moving, facing, step };
}
