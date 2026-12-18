// The little bubbles over a Pokémon's head when the player talks to it (the emotes of HeartGold and SoulSilver's walking Pokémon): a white bubble with a dark edge and a small tail, and
// in it a heart, a note, an exclamation mark and the like, drawn in the game's own pixels. Drawn by the worker over the game, so they are made here, not taken from the game file.
import type { Emote } from "./followerTalk";

/** The pictures: 7 wide, '#' is the drawing's colour, '+' its second colour (a shine, a shadow). */
const PICTURES: Record<Emote, { rows: string[]; colour: string; second: string }> = {
  heart: { rows: [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."], colour: "#e8343c", second: "#ff9aa0" },
  note: { rows: ["...###.", "...#..#", "...#...", ".###...", "####...", ".##...."], colour: "#3a5fd0", second: "#3a5fd0" },
  bang: { rows: ["..###..", "..###..", "..###..", "...#...", ".......", "..###.."], colour: "#e8343c", second: "#e8343c" },
  dots: { rows: [".......", ".......", "#.#.#..", ".......", ".......", "......."], colour: "#6a6a78", second: "#6a6a78" },
  sweat: { rows: ["...#...", "..###..", "..###..", ".#####.", ".#+###.", "..###.."], colour: "#3f8fe0", second: "#c8e8ff" },
  sleep: { rows: ["#####..", "...#...", "..#....", ".#.....", "#####..", "......."], colour: "#3a5fd0", second: "#3a5fd0" },
  sparkle: { rows: ["...#...", "...#...", "#######", "...#...", "...#...", "......."], colour: "#e8b820", second: "#fff2a0" },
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
      draw.fillStyle = row[rx] === "+" ? picture.second : picture.colour;
      draw.fillRect(ox + rx, oy + ry, 1, 1);
    }
  });
  draw.restore();
}

/** How many times a Pokémon hops when the player talks to it, by what it feels (its bubble): twice for love, once for the lively ones (a spark, a start, a cheerful note; of the notes
 *  only some talks, `roll` is a chance from 0 to 1 drawn once for the talk), not at all when it is sleepy, worried or only looking at them (the owner: they must not always jump). */
export function hopsFor(emote: Emote | undefined, roll: number): 0 | 1 | 2 {
  switch (emote) {
    case "heart": return 2;
    case "sparkle":
    case "bang": return 1;
    case "note": return roll < 0.5 ? 1 : 0;
    default: return 0;
  }
}

/** How far a Pokémon that is being talked to is off the ground, in pixels, `age` milliseconds after the player spoke to it: `hops` hops (see `hopsFor`), the second a little lower. */
export function hopHeight(age: number, hops: 0 | 1 | 2): number {
  const hop = (start: number, length: number, high: number) => (age >= start && age < start + length ? Math.sin(((age - start) / length) * Math.PI) * high : 0);
  return Math.round(hops >= 1 ? hop(0, 300, 5) + (hops >= 2 ? hop(420, 260, 3) : 0) : 0);
}
