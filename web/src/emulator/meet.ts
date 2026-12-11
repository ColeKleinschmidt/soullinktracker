// Meeting the partner in the game: pressing A beside them (or clicking their figure) opens a window about them. This is the pure part: whether they are close enough, and where
// their figure is on the screen to be clicked.
import type { PartnerPose } from "./partner";

/** The game's facing directions: 0 up the screen (north), 1 down (south), 2 left (west), 3 right (east); the tile one step that way. */
export function stepOf(facing: number): readonly [number, number] {
  return ([[0, -1], [0, 1], [-1, 0], [1, 0]] as const)[facing] ?? [0, 0];
}

/** Whether the player can talk to the partner: they are on the same tile (nothing stops two players standing together), or the player is next to them and facing them. */
export function canMeet(me: { map: number; x: number; z: number; facing: number }, partner: Pick<PartnerPose, "map" | "x" | "z">): boolean {
  if (me.map !== partner.map) return false;
  if (me.x === partner.x && me.z === partner.z) return true;
  const [dx, dz] = stepOf(me.facing);
  return me.x + dx === partner.x && me.z + dz === partner.z;
}

/** The box a figure fills on the game's top screen (where its feet are, how big a world unit is there): from the top of the name over the head to just under the shadow. */
export function figureBounds(spot: { x: number; y: number; scale: number }, size = 0.83): { left: number; top: number; right: number; bottom: number } {
  const u = spot.scale * size;
  // The name over the head is a fixed 15 pixels or so above it, whatever the size.
  return { left: spot.x - 8 * u, right: spot.x + 8 * u, top: spot.y - 27 * u - 15, bottom: spot.y + 4 * u };
}

/** Whether a point (in the game's pixels) is on the figure. A little generous: a finger is not a pixel. */
export function hits(box: { left: number; top: number; right: number; bottom: number }, x: number, y: number, slack = 3): boolean {
  return x >= box.left - slack && x <= box.right + slack && y >= box.top - slack && y <= box.bottom + slack;
}
