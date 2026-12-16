// What is in front of what, for the things drawn over the game's picture (the partner, the Pokémon that follow): the core keeps the 3D's depth for every pixel of the last frame, so
// a pixel of a sprite can be left out when the game drew something nearer there (a tree, a wall, a person), exactly as the game's own sprites are hidden. The depth the DS keeps
// is not a distance: it is a z-buffer value, which goes as a + b / w for the distance w from the camera along its line of sight. Which a and b the game uses this frame is found from
// ground the camera can see (a tile of ground is at a distance this file knows, from the camera), taking the values most of them agree on, so a tree standing on one does not matter.
import { project, tileCentre, type View } from "./partner";
import { drawScale } from "./partnerFigure";

export interface DepthModel {
  a: number;
  b: number;
}

export interface Sample {
  /** The distance from the camera along its line of sight. */
  w: number;
  /** The depth the 3D kept at the pixel. */
  d: number;
}

/** A person drawn by the game is a flat picture facing the camera, and its distance is that of the middle of it, a little nearer than its feet: measured on the real game, the player's own
 *  picture is 13.3 units nearer than the point its feet stand on (666.5 against 653.2, from the camera). What is drawn over the game is put at the same distance. */
export const BILLBOARD_NEARER = 13.3;
/** How much nearer than a sprite the game's picture must be at a pixel for it to hide the sprite there: less than the step of one tile (about 9 units for the next tile toward the camera). */
export const HIDING_MARGIN = 3.5;

/** The depth the core gives for a pixel with nothing drawn (the clear value at the far end). */
export const NOTHING_DRAWN = 0x00ffffff;

/** The a and b that most samples agree on (within `tolerance` of the depth), or null when there are too few that agree. Found from pairs of samples, keeping the pair that the most others
 *  fit, then fitted to all of those. */
export function fitDepth(samples: Sample[], tolerance = 1200): DepthModel | null {
  if (samples.length < 6) return null;
  const sorted = [...samples].sort((p, q) => p.w - q.w);
  let best: { model: DepthModel; inliers: Sample[] } | null = null;
  const step = Math.max(1, Math.floor(sorted.length / 10));
  for (let i = 0; i < sorted.length; i += step) {
    for (let j = i + step; j < sorted.length; j += step) {
      const one = sorted[i];
      const two = sorted[j];
      const gap = 1 / one.w - 1 / two.w;
      if (Math.abs(gap) < 1e-9) continue;
      const b = (one.d - two.d) / gap;
      const a = one.d - b / one.w;
      const inliers = sorted.filter((sample) => Math.abs(a + b / sample.w - sample.d) <= tolerance);
      if (!best || inliers.length > best.inliers.length) best = { model: { a, b }, inliers };
    }
  }
  if (!best || best.inliers.length < Math.max(5, samples.length / 3)) return null;
  // Depths that do not vary with distance (all nothing: a black screen, a frame the 3D has not drawn) agree with a flat line, which is no model.
  // Least squares on what agreed: d = a + b * (1 / w).
  const n = best.inliers.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const { w, d } of best.inliers) {
    const x = 1 / w;
    sx += x; sy += d; sxx += x * x; sxy += x * d;
  }
  const denominator = n * sxx - sx * sx;
  const real = (model: DepthModel) => (Number.isFinite(model.a) && Number.isFinite(model.b) && Math.abs(model.b) > 1000 ? model : null);
  if (Math.abs(denominator) < 1e-18) return real(best.model);
  const b = (n * sxy - sx * sy) / denominator;
  return real({ a: (sy - b * sx) / n, b });
}

/** The distance from the camera that a depth value is, or Infinity where nothing was drawn (or the value is beyond what the model can say). */
export function distanceOf(model: DepthModel, depth: number): number {
  if (depth >= NOTHING_DRAWN) return Infinity;
  const gap = depth - model.a;
  return model.b / gap > 0 ? model.b / gap : Infinity;
}

/** Ground points around the player, each with the distance the camera says it is at and the depth the picture has at that pixel (the ground at the player's own height: where something
 *  stands on it the depth is the thing's, and the fit leaves those out). `depthAt` reads the core's depth for a pixel. */
export function groundSamples(view: View, depthAt: (x: number, y: number) => number): Sample[] {
  const out: Sample[] = [];
  for (let dz = -6; dz <= 6; dz++) {
    for (let dx = -7; dx <= 7; dx++) {
      const point = project(view.camera, [tileCentre(Math.round(view.at.x) + dx), view.height, tileCentre(Math.round(view.at.z) + dz)]);
      if (!point) continue;
      const x = Math.round(point.x);
      const y = Math.round(point.y);
      if (x < 0 || x > 255 || y < 0 || y > 191) continue;
      const d = depthAt(x, y);
      if (d < NOTHING_DRAWN) out.push({ w: point.depth, d });
    }
  }
  return out;
}

/** The player's own picture in the game's 3D is an upright flat picture facing the camera, so its depth is not one value: it changes by row (the head is nearer than the feet), and
 *  not at all along a row. Seen as a line in the depth the core kept, `raw = base + slope * y`, found from the middle column of the picture. */
export interface HeroProfile {
  base: number;
  slope: number;
}

/** How far a pixel's depth may be from the line and still be the player's picture (about a third of a unit of distance: the picture's own rows are further apart than that). */
export const HERO_RAW_TOLERANCE = 2500;

/** The line of the player's picture in the depth, from the pixels in the middle of where the player stands on the screen (feet at `spot`, `scale` pixels per unit); null when the
 *  picture is not there to be read (something over it, nothing drawn, the screen faded out). */
export function heroProfile(depthAt: (x: number, y: number) => number, spot: { x: number; y: number; scale: number }): HeroProfile | null {
  const k = drawScale(spot.scale);
  const x = Math.round(spot.x);
  if (x < 0 || x > 255) return null;
  const rows: { y: number; raw: number }[] = [];
  for (let dy = -25; dy <= -3; dy += 2) {
    const y = Math.round(spot.y + dy * k);
    if (y < 0 || y > 191) continue;
    const raw = depthAt(x, y);
    if (raw < NOTHING_DRAWN) rows.push({ y, raw });
  }
  if (rows.length < 8) return null;
  const slopes: number[] = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) if (rows[j].y !== rows[i].y) slopes.push((rows[j].raw - rows[i].raw) / (rows[j].y - rows[i].y));
  if (!slopes.length) return null;
  const middle = (values: number[]) => [...values].sort((p, q) => p - q)[Math.floor(values.length / 2)];
  const slope = middle(slopes);
  const base = middle(rows.map((row) => row.raw - slope * row.y));
  const fits = rows.filter((row) => Math.abs(row.raw - (base + slope * row.y)) <= HERO_RAW_TOLERANCE).length;
  return fits >= rows.length * 0.7 ? { base, slope } : null;
}

/** Whether the depth the game kept at a row is the player's own picture's (and not what is behind or in front of it). */
export const isHeroPixel = (profile: HeroProfile, y: number, raw: number) => Math.abs(raw - (profile.base + profile.slope * y)) <= HERO_RAW_TOLERANCE;
