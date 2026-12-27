// The little bubbles over a Pokémon's head when the player talks to it (the emotes of HeartGold and SoulSilver's walking Pokémon): a white bubble with a dark edge and a small tail, and
// in it a heart, a note, an exclamation mark and the like, drawn in the game's own pixels. Drawn by the worker over the game, so they are made here, not taken from the game file.
import type { Emote, Motion } from "./followerTalk";

/** The pictures: 7 wide, '#' is the drawing's colour, '+' its second colour (a shine, a shadow, a tear), 'o' the colour of a face's disc. */
const PICTURES: Record<Emote, { rows: string[]; colour: string; second: string; fill?: string }> = {
  heart: { rows: [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."], colour: "#e8343c", second: "#ff9aa0" },
  note: { rows: ["...###.", "...#..#", "...#...", ".###...", "####...", ".##...."], colour: "#3a5fd0", second: "#3a5fd0" },
  bang: { rows: ["..###..", "..###..", "..###..", "...#...", ".......", "..###.."], colour: "#e8343c", second: "#e8343c" },
  dots: { rows: [".......", ".......", "#.#.#..", ".......", ".......", "......."], colour: "#6a6a78", second: "#6a6a78" },
  sweat: { rows: ["...#...", "..###..", "..###..", ".#####.", ".#+###.", "..###.."], colour: "#3f8fe0", second: "#c8e8ff" },
  sleep: { rows: ["#####..", "...#...", "..#....", ".#.....", "#####..", "......."], colour: "#3a5fd0", second: "#3a5fd0" },
  sparkle: { rows: ["...#...", "...#...", "#######", "...#...", "...#...", "......."], colour: "#e8b820", second: "#fff2a0" },
  // The faces: a round disc with its two eyes and a mouth.
  smile: { rows: [".ooooo.", "oo#o#oo", "ooooooo", "o#ooo#o", ".o###o.", "..ooo.."], colour: "#4a3410", second: "#4a3410", fill: "#ffd23c" },
  grin: { rows: [".ooooo.", "oo#o#oo", "ooooooo", "o#####o", ".o+++o.", "..ooo.."], colour: "#4a3410", second: "#e8506a", fill: "#ffd23c" },
  question: { rows: ["..###..", ".#...#.", ".....#.", "...##..", ".......", "...#..."], colour: "#3a5fd0", second: "#3a5fd0" },
  anger: { rows: [".ooooo.", "o#ooo#o", "oo#o#oo", "ooooooo", "oo###oo", "..ooo.."], colour: "#4a1410", second: "#4a1410", fill: "#ff7a5c" },
  sad: { rows: [".ooooo.", "oo#o#oo", "oo+oooo", "oo###oo", "o#ooo#o", "..ooo.."], colour: "#2a3a5c", second: "#2f7bd8", fill: "#b8c8e8" },
};

const EDGE = "#293129";

/** Draws a bubble whose tail's point is at (x, y) (over the Pokémon's head). `age` is how long it has been up, in milliseconds: it pops up quickly, then bobs a little. */
export function drawEmote(draw: OffscreenCanvasRenderingContext2D, emote: Emote, x: number, y: number, age: number) {
  const picture = PICTURES[emote];
  // It grows from nothing in the first tenth of a second.
  const grow = Math.min(1, age / 110);
  if (grow <= 0) return;
  const bob = age > 300 ? Math.round(Math.sin((age - 300) / 220)) : 0;
  const width = 13;
  const height = 12;
  const left = Math.round(x - width / 2);
  const top = Math.round(y - 3 - height) + bob + Math.round((1 - grow) * 6);
  draw.save();
  draw.globalAlpha = grow;
  // The bubble: a dark edge with its corners cut, white inside, a little tail.
  draw.fillStyle = EDGE;
  draw.fillRect(left + 1, top, width - 2, height);
  draw.fillRect(left, top + 1, width, height - 2);
  draw.fillRect(Math.round(x) - 1, top + height, 3, 1);
  draw.fillRect(Math.round(x), top + height + 1, 1, 1);
  draw.fillStyle = "#ffffff";
  draw.fillRect(left + 2, top + 1, width - 4, height - 2);
  draw.fillRect(left + 1, top + 2, width - 2, height - 4);
  draw.fillRect(Math.round(x), top + height - 1, 1, 2);
  // The picture, in the middle.
  const ox = left + Math.floor((width - 7) / 2);
  const oy = top + Math.floor((height - picture.rows.length) / 2);
  picture.rows.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      if (row[rx] === ".") continue;
      draw.fillStyle = row[rx] === "+" ? picture.second : row[rx] === "o" ? (picture.fill ?? picture.colour) : picture.colour;
      draw.fillRect(ox + rx, oy + ry, 1, 1);
    }
  });
  draw.restore();
}

/** How a Pokémon's body is, `age` milliseconds after the player spoke to it, in a movement: how far off the ground (a hop, a dip, in pixels), how far to the side and forward (dx, dy,
 *  pixels), and which way it faces if that is not toward the player (0 up, 1 down, 2 left, 3 right). `toward` is the way it faces the player. */
export interface Pose {
  lift: number;
  dx: number;
  dy: number;
  facing: number | null;
}

/** A quarter turn each way, and the way round: the game's own spin (HeartGold's script) goes south, west, north, east, south. */
const TURN_RIGHT = [3, 2, 0, 1];
const TURN_LEFT = [2, 3, 1, 0];
const BEHIND = [1, 0, 3, 2];
/** Which way the pixels go when it leans toward where it faces. */
const LEAN: ReadonlyArray<readonly [number, number]> = [[0, -1], [0, 1], [-1, 0], [1, 0]];

/** How long each movement lasts, in milliseconds (the reaction as a whole is held longer than this: see `REACTION_MIN_MS`). */
export const MOTION_MS: Record<Motion, number> = { hop: 300, hop2: 680, bounce: 640, spin: 650, wiggle: 700, nuzzle: 800, sway: 1400, shiver: 800, nod: 500, turnAway: 700, lookAround: 850, proud: 900 };

/** The most that is asked of the player's patience: no reaction is over before this (the owner: 1.2 seconds, you cannot spam through), and A and B do nothing until the words are all out. */
export const REACTION_MIN_MS = 1200;

/** The game prints a letter every four frames at its usual text speed (pokeplatinum `TEXT_SPEED_NORMAL`: 8 slow, 4 normal, 1 fast), 60 frames a second. */
export const FRAMES_PER_LETTER = 4;
export const DS_FRAME_MS = 1000 / 60;

export function poseOf(motion: Motion, age: number, toward: number): Pose {
  const hop = (start: number, length: number, high: number) => (age >= start && age < start + length ? Math.sin(((age - start) / length) * Math.PI) * high : 0);
  const still: Pose = { lift: 0, dx: 0, dy: 0, facing: null };
  if (age < 0 || age >= MOTION_MS[motion]) return still;
  switch (motion) {
    case "hop": return { ...still, lift: Math.round(hop(0, 300, 5)) };
    case "hop2": return { ...still, lift: Math.round(hop(0, 300, 5) + hop(420, 260, 3)) };
    case "bounce": return { ...still, lift: Math.round(hop(0, 200, 4) + hop(220, 200, 4) + hop(440, 200, 4)) };
    case "spin": {
      // A turn on the spot through all four ways and back to the one it began with, a hundred milliseconds each, after a short breath.
      const step = Math.floor((age - 80) / 110);
      if (step < 0) return still;
      let way = toward;
      for (let i = 0; i < Math.min(step, 4); i++) way = TURN_RIGHT[way];
      return { ...still, facing: way };
    }
    case "wiggle": return { ...still, dx: Math.floor(age / 70) % 2 === 0 ? 2 : -2 };
    case "nuzzle": {
      const lean = age < 250 ? age / 250 : age < 550 ? 1 : (800 - age) / 250;
      const [vx, vy] = LEAN[toward] ?? [0, 0];
      return { ...still, dx: Math.round(vx * 3 * lean), dy: Math.round(vy * 2 * lean) };
    }
    case "sway": return { ...still, dx: Math.round(Math.sin(age / 220) * 2) };
    case "shiver": return { ...still, dx: Math.floor(age / 40) % 2 === 0 ? 1 : -1 };
    case "nod": return { ...still, lift: -Math.round(hop(100, 160, 2) + hop(330, 160, 2)) };
    case "turnAway": return age >= 150 && age < 650 ? { ...still, facing: BEHIND[toward] } : still;
    case "lookAround": return age >= 250 && age < 550 ? { ...still, facing: TURN_LEFT[toward] } : age >= 550 && age < 850 ? { ...still, facing: TURN_RIGHT[toward] } : still;
    case "proud": return { ...still, lift: Math.round(age < 100 ? 0 : age < 200 ? ((age - 100) / 100) * 2 : age < 800 ? 2 : ((900 - age) / 100) * 2) };
  }
}
