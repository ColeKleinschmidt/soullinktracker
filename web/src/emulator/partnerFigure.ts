// The partner's figure, drawn over the game (see partner.ts for where). With the game's own pictures of the player's character (playerSprites.ts, read out of the game file the
// player is playing) it is the character itself, walking and running as the game's people do, with a shadow and a name above. For a game whose pictures are not known it is our
// own simple stand-in: a trainer with a cap in the partner's colour. Nothing of it is kept anywhere but on the screen for as long as it is shown.

export interface Figure {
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
  /** The game's own picture of the character for this moment (32 by 32, see playerSprites.ts `spriteFrame`); without it the stand-in is drawn. */
  frame?: CanvasImageSource;
}

/** Where the game's 32 by 32 pictures sit on a person's tile: measured on the real game, the hero's picture has its top left 15 pixels left of and 27 above the point the feet are at. */
const SPRITE_LEFT = 15;
const SPRITE_UP = 27;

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

  // The shadow.
  draw.fillStyle = "rgba(0,0,0,0.28)";
  draw.beginPath();
  draw.ellipse(x, y, u(6.5), u(3), 0, 0, Math.PI * 2);
  draw.fill();

  if (figure.frame) {
    // The game's own picture, at the size the game draws it here (1 on the player's own tile: the picture is 32 pixels for a person two tiles tall).
    const k = Math.min(1.3, Math.max(0.8, figure.scale));
    draw.drawImage(figure.frame, Math.round(x - SPRITE_LEFT * k), Math.round(y - SPRITE_UP * k), Math.round(32 * k), Math.round(32 * k));
    nameTag(draw, figure, x, Math.round(y - SPRITE_UP * k) + 3);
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

  nameTag(draw, figure, x, Math.round(headY - u(1)));
  draw.restore();
}

/** The name over the head: fixed size, whatever the figure's. `top` is the top of the head. */
function nameTag(draw: OffscreenCanvasRenderingContext2D, figure: Figure, x: number, top: number) {
  const label = figure.name.length > 12 ? `${figure.name.slice(0, 11)}…` : figure.name;
  if (!label) return;
  draw.font = "bold 8px sans-serif";
  draw.textAlign = "center";
  draw.textBaseline = "middle";
  const textWidth = Math.ceil(draw.measureText(label).width);
  // A badge with the button to press when the player is close enough to talk to them.
  const badge = figure.canMeet ? 11 : 0;
  const width = textWidth + 6 + badge;
  const tagY = top - 8;
  const left = Math.round(x - width / 2);
  draw.fillStyle = figure.canMeet ? "rgba(210,59,52,0.92)" : "rgba(28,41,71,0.85)";
  draw.fillRect(left, tagY - 5, width, 10);
  draw.fillStyle = "#ffffff";
  if (badge) {
    draw.fillRect(left + 1, tagY - 4, 9, 8);
    draw.fillStyle = "#d23b34";
    draw.fillText("A", left + 5.5, tagY);
    draw.fillStyle = "#ffffff";
  }
  draw.fillText(label, left + badge + 3 + textWidth / 2, tagY);
}
