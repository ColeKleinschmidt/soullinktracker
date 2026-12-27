// The partner's figure, drawn over the game (see partner.ts for where). With the game's own pictures of the player's character (playerSprites.ts, read out of the game file the
// player is playing) it is the character itself, walking and running as the game's people do, with a shadow and a name above. For a game whose pictures are not known it is our
// own simple stand-in: a trainer with a cap in the partner's colour. Nothing of it is kept anywhere but on the screen for as long as it is shown.

import { drawPixelText } from "./pixelText";
import { pixelLettering, type Lettering } from "./lettering";
import type { FigureSpec } from "./figureSpec";

/** The shadow under a person or a Pokémon, as the game draws its own: on Platinum its shadow picture (a flat oval, data/mmodel/fldeff.narc) comes out as nine rows on the screen, the first
 *  two pixels above the feet, the same whichever way the person faces (matched row for row against the real game's screen; the top row is always behind the person). It is not black laid
 *  over the ground: a dark grey is blended in at about three fifths, so pale floors are darkened much more than dark pavement is. The rows, the colour and the blend are the game's
 *  `figure` spec's (figureSpec.ts). */
export function drawShadow(draw: OffscreenCanvasRenderingContext2D, x: number, y: number, k: number, spec: FigureSpec) {
  const grey = spec.shadowColour;
  draw.fillStyle = `rgba(${parseInt(grey.slice(1, 3), 16)},${parseInt(grey.slice(3, 5), 16)},${parseInt(grey.slice(5, 7), 16)},${spec.shadowAlpha})`;
  const left = Math.round(x);
  spec.shadowRows.forEach((width, row) => {
    const w = Math.max(1, Math.round(width * k));
    // Each row runs from where the one above ends to where the next begins: rounded one by one, a scale a little over 1 would leave a row empty.
    const top = Math.round(y + (row - spec.shadowAbove) * k);
    const bottom = Math.round(y + (row - spec.shadowAbove + 1) * k);
    if (bottom > top) draw.fillRect(Math.round(left - w / 2), top, w, bottom - top);
  });
}

/** The size a person or a Pokémon is drawn at, from how many pixels a unit of the world is where they stand. The game draws its own people at what is all but one size everywhere on the
 *  screen (measured: 1.014 at the player outdoors, 1.001 indoors), and a picture resampled by a hair doubles or drops a row of its pixels, so anything near 1 is exactly 1. */
export function drawScale(scale: number): number {
  return Math.abs(scale - 1) < 0.07 ? 1 : Math.min(1.3, Math.max(0.8, scale));
}

export interface Figure {
  /** How a person is drawn in this game (the table's `figure` block). */
  spec: FigureSpec;
  /** The feet's place on the picture, in the game's pixels. */
  x: number;
  y: number;
  /** How many pixels a unit of the game's world is here (a tile is 16 units). */
  scale: number;
  /** Which way the partner faces: the game's, 0 up the screen, 1 down (toward the player), 2 left, 3 right. */
  facing: number;
  name: string;
  female: boolean;
  /** Taking a step: the legs move. */
  walking: boolean;
  /** The player is where pressing A (or a click) talks to them: the name says so. */
  canMeet?: boolean;
  /** A time in milliseconds, for the legs. */
  now: number;
  /** Which part to draw: the person with their shadow (which is hidden where the game draws something nearer), the name plate (which is always shown), or both. */
  part?: "body" | "plate";
  /** What the name plate is lettered with: the game's own font when it was read from the game file (the site's pixel font if not). */
  lettering?: Lettering;
  /** The game's own picture of the character for this moment (square, `spec.picture` across, see playerSprites.ts `spriteFrame`); without it the stand-in is drawn. */
  frame?: CanvasImageSource;
}

const FIGURE_SIZE = 0.83;
const OUTLINE = "#1c2947";
const SKIN = "#f2c9a0";
const HAIR = "#3a2a22";
const SHIRT = "#e8901c";
const LEGS = "#2f4170";

/** Draws a unit-based rectangle, snapped to whole pixels so the figure stays crisp at any size. */
function block(draw: OffscreenCanvasRenderingContext2D, x: number, y: number, width: number, height: number, colour: string) {
  const left = Math.round(x);
  const top = Math.round(y);
  draw.fillStyle = colour;
  draw.fillRect(left, top, Math.max(1, Math.round(x + width) - left), Math.max(1, Math.round(y + height) - top));
}

export function drawFigure(draw: OffscreenCanvasRenderingContext2D, figure: Figure) {
  const { x, y, facing } = figure;
  // A little under the game's own people (they are about 25 pixels tall next to the player): this one is a stand-in, and should not tower over a real one.
  const s = figure.scale * FIGURE_SIZE;
  const u = (units: number) => units * s;
  // Only the top screen: a figure near its lower edge must not spill onto the other one.
  draw.save();
  draw.beginPath();
  draw.rect(0, 0, 256, 192);
  draw.clip();
  draw.imageSmoothingEnabled = false;

  const wantBody = figure.part !== "plate";
  const wantPlate = figure.part !== "body";
  // The shadow.
  if (wantBody) drawShadow(draw, x, y, drawScale(figure.scale), figure.spec);

  if (figure.frame) {
    // The game's own picture, at the size the game draws it here (1 on the player's own tile: on Platinum the picture is 32 pixels for a person two tiles tall, its top left 15 pixels
    // left of and 27 above the point the feet are at, measured on the real game: the spec says).
    const k = drawScale(figure.scale);
    const [feetLeft, feetUp] = figure.spec.feet;
    const side = Math.round(figure.spec.picture * k);
    if (wantBody) draw.drawImage(figure.frame, Math.round(x - feetLeft * k), Math.round(y - feetUp * k), side, side);
    if (wantPlate) nameTag(draw, figure, x, Math.round(y - feetUp * k) + 3);
    draw.restore();
    return;
  }
  if (!wantBody) {
    nameTag(draw, figure, x, Math.round(y - u(26)));
    draw.restore();
    return;
  }

  const step = figure.walking ? Math.floor(figure.now / 140) % 2 : 0;
  const legY = y - u(7);
  // The legs, one a little ahead while walking.
  block(draw, x - u(4.5), legY - (step ? u(1) : 0), u(3.6), u(7) + (step ? u(1) : 0), LEGS);
  block(draw, x + u(0.9), legY - (step ? 0 : u(1)), u(3.6), u(7) + (step ? 0 : u(1)), LEGS);
  // The body.
  const shirtY = y - u(16);
  block(draw, x - u(5.5), shirtY - u(0.5), u(11), u(9.5), OUTLINE);
  block(draw, x - u(4.5), shirtY, u(9), u(8.5), SHIRT);
  // The head: skin, with the cap (the player's red, or Dawn's white) and hair.
  const headY = y - u(26);
  block(draw, x - u(5), headY - u(0.5), u(10), u(10.5), OUTLINE);
  block(draw, x - u(4), headY, u(8), u(9.5), SKIN);
  block(draw, x - u(4.5), headY - u(1), u(9), u(4), figure.female ? "#f4f4f8" : "#d23b34");
  if (facing === 1) {
    // Facing the screen: the face under the cap's brim.
    block(draw, x - u(4.5), headY + u(2.5), u(9), u(1.4), figure.female ? "#f4f4f8" : "#d23b34");
    block(draw, x - u(2.6), headY + u(5), u(1.4), u(1.6), OUTLINE);
    block(draw, x + u(1.2), headY + u(5), u(1.4), u(1.6), OUTLINE);
  } else if (facing === 0) {
    // Facing away: hair at the back of the head.
    block(draw, x - u(4), headY + u(3), u(8), u(6.5), HAIR);
  } else {
    const side = facing === 2 ? -1 : 1;
    block(draw, x + (side < 0 ? -u(4) : u(2)), headY + u(3), u(2), u(6.5), HAIR);
    block(draw, x + (side < 0 ? -u(3.2) : u(1.6)), headY + u(5), u(1.4), u(1.6), OUTLINE);
  }

  if (wantPlate) nameTag(draw, figure, x, Math.round(headY - u(1)));
  draw.restore();
}

/** A filled disc of whole pixels, `d` across, its top left at (x, y). */
function disc(draw: OffscreenCanvasRenderingContext2D, x: number, y: number, d: number, colour: string) {
  draw.fillStyle = colour;
  const r = d / 2;
  for (let j = 0; j < d; j++) {
    for (let i = 0; i < d; i++) {
      const dx = i + 0.5 - r;
      const dy = j + 0.5 - r;
      if (dx * dx + dy * dy <= r * r) draw.fillRect(x + i, y + j, 1, 1);
    }
  }
}

/** The A button's face: the blue of the game's own CANCEL button (sampled from its party screen). */
const BUTTON_BLUE = "#005aff";

/** The name over the head: a small plate with a pointer to the head, in the game's own lettering when it could be read from the game file (a white plate with dark letters, as
 *  the game's own text) else in the site's pixel font (a navy plate with white letters). All whole pixels of the game's own picture, so it is as crisp as the game at any size
 *  it is shown. When the player is close enough to talk to them, a round blue button with an A on it sits at the start of the plate, as the game shows its buttons. `top` is the
 *  top of the head. */
function nameTag(draw: OffscreenCanvasRenderingContext2D, figure: Figure, x: number, top: number) {
  const letters = figure.lettering ?? pixelLettering;
  const game = letters.kind === "game";
  const label = figure.name.length > 12 ? `${figure.name.slice(0, 11)}…` : figure.name;
  if (!label) return;
  const badge = figure.canMeet ? 14 : 0;
  const textW = letters.width(label);
  const inner = textW + 8 + badge;
  const height = game ? 16 : 14;
  const left = Math.round(x - inner / 2);
  const plateTop = Math.round(top) - height - 3;
  const edge = game ? "#4a4a58" : "#f6f6f6";
  const plate = game ? "#fcfcfc" : "#1c2947";
  // The edge, a rectangle with its four corner pixels left out, then the plate inside it. No pointer: it sits just over the head.
  draw.fillStyle = edge;
  draw.fillRect(left, plateTop - 1, inner, height + 2);
  draw.fillRect(left - 1, plateTop, inner + 2, height);
  draw.fillStyle = plate;
  draw.fillRect(left, plateTop, inner, height);
  let pen = left + 4;
  if (badge) {
    // The button: a ring, a red face, the letter in white. Eleven across, so the letter has two clear pixels all round.
    const discTop = plateTop + Math.round((height - 11) / 2);
    disc(draw, left + 2, discTop, 11, game ? "#4a4a58" : "#f6f6f6");
    disc(draw, left + 3, discTop + 1, 9, BUTTON_BLUE);
    drawPixelText(draw, "A", left + 5, discTop + 1, "#ffffff");
    pen = left + 4 + badge;
  }
  // The lettering's line is centred in the plate (the pixel font's capitals start a row down its line).
  const textTop = plateTop + Math.round((height - letters.height) / 2) + (game ? 0 : 1);
  letters.draw(draw, label, pen, textTop, game ? "#383840" : "#ffffff", game ? "#c4c4cc" : "rgba(0,0,0,0.6)");
}

export interface FollowerDrawing {
  /** How a person is drawn in this game (for its shadow). */
  spec: FigureSpec;
  /** The feet's place on the picture, in the game's pixels, and how many pixels a unit of the world is here (1 on the player's own tile). */
  x: number;
  y: number;
  scale: number;
  /** The square pictures in a row (followerArt.ts), which one, and the lowest row of them that has anything in it. */
  sheet: CanvasImageSource;
  frame: number;
  bottom: number;
  /** The side of one picture in the sheet: 32, or 64 for the biggest Pokémon. */
  size?: number;
  /** The middle of what is drawn in this picture, from the picture's left edge (the usual is 15.5: a Pokémon drawn off to one side is moved back), so it stands where the player does. */
  centre?: number;
  /** The top row of what is drawn in the sheet (where its head is), to put a bubble over, and how far off the ground it is (a hop), in pixels. */
  head?: number;
  lift?: number;
  /** Moved to the side and forward from its place, in pixels (a nuzzle, a wiggle): the shadow moves with it. */
  dx?: number;
  dy?: number;
  /** Which way it faces (0 up, 1 down, 2 left, 3 right), for the shape of its shadow. */
  facing?: number;
  /** Turned round (the sheet has left, and a Pokémon facing right is that turned). */
  flip: boolean;
}

/** A Pokémon following a player: its picture with a small shadow, its feet on the tile it is on. */
export function drawFollower(draw: OffscreenCanvasRenderingContext2D, follower: FollowerDrawing) {
  const k = drawScale(follower.scale);
  const cut = follower.size ?? 32;
  const side = Math.round(cut * k);
  follower = { ...follower, x: follower.x + (follower.dx ?? 0) * k, y: follower.y + (follower.dy ?? 0) * k };
  draw.save();
  draw.beginPath();
  draw.rect(0, 0, 256, 192);
  draw.clip();
  draw.imageSmoothingEnabled = false;
  drawShadow(draw, follower.x, follower.y, k, follower.spec);
  const top = Math.round(follower.y + 4 - follower.bottom * k) - Math.round((follower.lift ?? 0) * k);
  // Stood as the game stands its own people: the middle of what is drawn half a pixel to the right of the feet's point, as the player's is, so the two line up when one is behind the other.
  const centre = follower.centre ?? cut / 2 - 0.5;
  if (follower.flip) {
    draw.translate(Math.round(follower.x), 0);
    draw.scale(-1, 1);
    draw.drawImage(follower.sheet, follower.frame * cut, 0, cut, cut, -Math.round((centre + 0.5) * k), top, side, side);
  } else {
    draw.drawImage(follower.sheet, follower.frame * cut, 0, cut, cut, Math.round(follower.x - (centre - 0.5) * k), top, side, side);
  }
  draw.restore();
}
