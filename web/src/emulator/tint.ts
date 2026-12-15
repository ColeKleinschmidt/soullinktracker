// The light the game puts on its people, measured from the player's own picture on the screen. The game lights its world for the time of day (a blue dusk, a dark night, a bright noon,
// a different light indoors), and everything it draws is lit the same. The people the page draws over it (the other player, the Pokémon that follow) must be lit the same or they
// glow against the dark. The player's own character is on the screen at all times, and the game's own pictures of that character are known (the game file), so the light is how
// much of each colour of the picture has been let through: the ratio of the screen's colours to the picture's, over the picture's own pixels.

export interface Light {
  r: number;
  g: number;
  b: number;
}

export interface Measure {
  light: Light;
  /** How far the best picture is from the screen once the light is taken off, as a fraction of the screen's brightness: small when the picture really is the one on the screen. */
  error: number;
  /** Which of the candidates it was (its place in the list given). */
  index: number;
}

/** What is wrong enough to be something else on the screen (a roof over the player, a different character, the player on a bike). */
export const MOST_ERROR = 0.2;

/** The light on the picture at (`left`, `top`) of an RGBA screen `width` pixels wide, found by trying each of `candidates` (RGBA pictures, 32 by 32) and keeping the closest; null when
 *  none of them is. */
export function measureLight(screen: ArrayLike<number>, width: number, left: number, top: number, candidates: readonly { rgba: ArrayLike<number> }[], size = 32, scale = 1): Measure | null {
  let best: Measure | null = null;
  const own: number[] = [];
  for (let index = 0; index < candidates.length; index++) {
    const picture = candidates[index].rgba;
    let seen = [0, 0, 0];
    let made = [0, 0, 0];
    let count = 0;
    own.length = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        if (picture[i + 3] < 128) continue;
        // The picture may be drawn larger or smaller (the camera of a room is not the town's): each of its pixels is looked for where the scaled picture has it.
        const at = ((top + Math.round(y * scale)) * width + left + Math.round(x * scale)) * 4;
        if (at < 0 || at + 3 >= screen.length) continue;
        for (let c = 0; c < 3; c++) {
          seen[c] += screen[at + c];
          made[c] += picture[i + c];
        }
        own.push(i, at);
        count++;
      }
    }
    if (count < 100 || made.some((sum) => sum < 1)) continue;
    // A screen that is (nearly) black where the picture should be is the black of a room's edge or a fade, not a light: it would "match" every picture with a light of nothing.
    if (seen[0] + seen[1] + seen[2] < 0.2 * (made[0] + made[1] + made[2])) continue;
    const ratio = [seen[0] / made[0], seen[1] / made[1], seen[2] / made[2]];
    let miss = 0;
    for (let k = 0; k < own.length; k += 2) {
      for (let c = 0; c < 3; c++) miss += Math.abs(screen[own[k + 1] + c] - ratio[c] * picture[own[k] + c]);
    }
    const error = miss / Math.max(1, seen[0] + seen[1] + seen[2]);
    if (!best || error < best.error) best = { light: { r: ratio[0], g: ratio[1], b: ratio[2] }, error, index };
  }
  return best;
}

/** `light` kept within what the game could give (a wild measurement from a bad match never takes the colour out of the people drawn). */
export function clampLight(light: Light): Light {
  const keep = (value: number) => Math.min(1.25, Math.max(0.2, value));
  return { r: keep(light.r), g: keep(light.g), b: keep(light.b) };
}

/** Moves `from` toward `to` by `share` (0 to 1): the light changes slowly (the sun goes down over minutes), so a bad measurement now and then does not flash. */
export function easeLight(from: Light, to: Light, share: number): Light {
  return { r: from.r + (to.r - from.r) * share, g: from.g + (to.g - from.g) * share, b: from.b + (to.b - from.b) * share };
}
