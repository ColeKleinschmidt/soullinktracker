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

/** How many of the game's pixels one unit of the world is at a depth: the size of anything standing there. */
export const pixelsPerUnit = (camera: Camera, depth: number) => (SCREEN_WIDTH / 2) * (camera.cot / camera.aspect) / depth;

/** What is known of where the other player is: the game's own map number and tile, and which way they face (the game's: 0 up the screen, 1 down, 2 left, 3 right). */
export interface PartnerPose {
  map: number;
  x: number;
  z: number;
  facing: number;
}

/** What this player's own game is showing: where the player is, and the camera. */
export interface View {
  map: number;
  x: number;
  z: number;
  /** Which way the player faces (the game's: 0 up the screen, 1 down, 2 left, 3 right). */
  facing: number;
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
  if (!eye || !target || !up || sin === null || cos === null || aspect === null || map === null || x === null || z === null || facing === null || height === null) return null;
  // A camera that is not a plain look-at (zero field of view, eye on the target) is one this cannot place anything with.
  if (!(sin > 0) || !(aspect > 0) || Math.hypot(...sub(target, eye)) < 1) return null;
  return { map, x, z, facing, height, camera: { eye, target, up, cot: cos / sin, aspect } };
}

/** Where the partner's feet are on the top screen, in the game's pixels, and how big a unit of the world is there; null when they are not in the same place as the player (another
 *  map), or are not in front of the camera. `at` is the tile they are on, which can be between two (see PartnerMotion). */
export function partnerOnScreen(view: View, pose: { map: number }, at: { x: number; z: number }): { x: number; y: number; scale: number } | null {
  if (pose.map !== view.map) return null;
  const spot = project(view.camera, [tileCentre(at.x), view.height, tileCentre(at.z)]);
  return spot ? { x: spot.x, y: spot.y, scale: pixelsPerUnit(view.camera, spot.depth) } : null;
}

/** Walks the partner from tile to tile instead of jumping: a new position starts a short walk from where the figure is now. Further than a few tiles (a door, a fly) is not a
 *  walk, and the figure is there at once. */
/** One tile in each way a person can face: 0 up the screen, 1 down, 2 left, 3 right. */
const STEP = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;
const tileBehind = (tile: { x: number; z: number }, facing: number) => {
  const [dx, dz] = STEP[facing] ?? STEP[1];
  return { x: tile.x - dx, z: tile.z - dz };
};
/** The way to face to go from one tile to the next one over, or null when they are the same or not neighbours in a line. */
const facingToward = (from: { x: number; z: number }, to: { x: number; z: number }): number | null => {
  const dx = Math.sign(to.x - from.x);
  const dz = Math.sign(to.z - from.z);
  const found = STEP.findIndex(([x, z]) => x === dx && z === dz);
  return found >= 0 && (dx === 0 || dz === 0) ? found : null;
};

export class PartnerMotion {
  private from = { x: 0, z: 0 };
  private to = { x: 0, z: 0 };
  private startedAt = 0;
  private known = false;
  facing = 1;
  map = -1;

  private span: number;
  private changedAt = -Infinity;
  /** How many steps have been started: the foot that comes next alternates with each. */
  private steps = 0;
  /** The last few tiles it stood on, the newest last: the Pokémon that follows is always a tile behind. */
  private path: { x: number; z: number }[] = [];

  /** `milliseconds` is the longest a step takes to walk; a step that follows another soon after (the partner is running, or walking steadily) is walked at the pace they came
   *  at, never faster than `quickest`, so the figure keeps up with the player instead of lagging a step behind. */
  constructor(private readonly milliseconds = 360, private readonly farTiles = 4, private readonly quickest = 110) {
    this.span = milliseconds;
  }

  push(pose: PartnerPose, now: number) {
    // The same tile again (the position is asked for more often than it changes): the walk in hand is not started over.
    if (this.known && pose.map === this.map && pose.x === this.to.x && pose.z === this.to.z) {
      this.facing = pose.facing;
      return;
    }
    const here = this.at(now);
    const gap = now - this.changedAt;
    this.span = gap < this.milliseconds * 2 ? Math.min(this.milliseconds, Math.max(this.quickest, gap)) : this.milliseconds;
    this.changedAt = now;
    const far = !this.known || pose.map !== this.map || Math.hypot(pose.x - here.x, pose.z - here.z) > this.farTiles;
    this.steps += 1;
    const tile = { x: pose.x, z: pose.z };
    if (far) this.path = [tileBehind(tile, pose.facing), tile];
    else this.path = [...this.path.slice(-3), tile];
    this.from = far ? { x: pose.x, z: pose.z } : here;
    this.to = { x: pose.x, z: pose.z };
    this.startedAt = now;
    this.known = true;
    this.facing = pose.facing;
    this.map = pose.map;
  }

  /** Where the figure is (in tiles, between two while it walks). */
  at(now: number): { x: number; z: number } {
    const done = this.span <= 0 ? 1 : Math.min(1, Math.max(0, (now - this.startedAt) / this.span));
    return { x: this.from.x + (this.to.x - this.from.x) * done, z: this.from.z + (this.to.z - this.from.z) * done };
  }

  /** Whether the figure is still walking. */
  moving(now: number): boolean {
    return this.known && now - this.startedAt < this.span && (this.from.x !== this.to.x || this.from.z !== this.to.z);
  }

  /** Where the Pokémon that follows is: one tile behind, walking from the tile before that as the figure walks from the last one to the next (so it stands on the tile the figure
   *  has just left when the figure stops). Null before there is a place to be behind. */
  follower(now: number): { x: number; z: number; facing: number; moving: boolean } | null {
    const n = this.path.length;
    if (!this.known || n < 2) return null;
    const stand = this.path[n - 2];
    const before = n >= 3 ? this.path[n - 3] : stand;
    const facing = facingToward(before, stand) ?? this.facing;
    if (!this.moving(now) || n < 3) return { x: stand.x, z: stand.z, facing, moving: false };
    const done = this.span <= 0 ? 1 : Math.min(1, Math.max(0, (now - this.startedAt) / this.span));
    return { x: before.x + (stand.x - before.x) * done, z: before.z + (stand.z - before.z) * done, facing, moving: before.x !== stand.x || before.z !== stand.z };
  }

  /** How the figure looks this moment, for the pictures the game's people have: walking or running (a step at the pace of a run), in the first or second half of the tile, and which foot. */
  stride(now: number): { moving: boolean; secondHalf: boolean; odd: boolean; running: boolean } {
    const moving = this.moving(now);
    const done = this.span <= 0 ? 1 : (now - this.startedAt) / this.span;
    return { moving, secondHalf: done >= 0.5, odd: this.steps % 2 === 1, running: this.span < 200 };
  }

  /** The tile the partner is on (or walking to): where meeting them is decided, not where the figure is drawn this frame. */
  get tile(): { map: number; x: number; z: number } {
    return { map: this.map, x: this.to.x, z: this.to.z };
  }

  clear() {
    this.known = false;
    this.map = -1;
  }

  get present() {
    return this.known;
  }
}
