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

/** The name over the head: a small plate with a pointer to the head, fixed in size whatever the figure's. `top` is the top of the head. When the player is close enough to talk to
 *  them, the plate turns red and shows the button to press. */
function nameTag(draw: OffscreenCanvasRenderingContext2D, figure: Figure, x: number, top: number) {
  const label = figure.name.length > 12 ? `${figure.name.slice(0, 11)}…` : figure.name;
  if (!label) return;
  draw.font = "bold 8px sans-serif";
  draw.textAlign = "center";
  draw.textBaseline = "middle";
  const textWidth = Math.ceil(draw.measureText(label).width);
  const badge = figure.canMeet ? 12 : 0;
  const width = textWidth + 8 + badge;
  const height = 11;
  const left = Math.round(x - width / 2);
  const plateTop = top - height - 5;
  const accent = figure.canMeet ? "#d23b34" : "#1c2947";
  // The plate: a dark rounded body with a light edge inside, so it reads on any ground, and a pointer toward the head.
  draw.fillStyle = "rgba(255,255,255,0.92)";
  draw.beginPath();
  draw.roundRect(left - 1, plateTop - 1, width + 2, height + 2, 4);
  draw.fill();
  draw.fillStyle = accent;
  draw.beginPath();
  draw.roundRect(left, plateTop, width, height, 3);
  draw.fill();
  draw.fillStyle = "rgba(255,255,255,0.92)";
  draw.beginPath();
  draw.moveTo(Math.round(x) - 3, plateTop + height + 1);
  draw.lineTo(Math.round(x) + 3, plateTop + height + 1);
  draw.lineTo(Math.round(x), plateTop + height + 4);
  draw.closePath();
  draw.fill();
  draw.fillStyle = accent;
  draw.beginPath();
  draw.moveTo(Math.round(x) - 2, plateTop + height);
  draw.lineTo(Math.round(x) + 2, plateTop + height);
  draw.lineTo(Math.round(x), plateTop + height + 2.5);
  draw.closePath();
  draw.fill();
  const centreY = plateTop + height / 2 + 0.5;
  if (badge) {
    draw.fillStyle = "#ffffff";
    draw.beginPath();
    draw.roundRect(left + 2, plateTop + 2, 9, height - 4, 2);
    draw.fill();
    draw.fillStyle = "#d23b34";
    draw.fillText("A", left + 6.5, centreY);
  }
  draw.fillStyle = "rgba(0,0,0,0.45)";
  draw.fillText(label, left + badge + 4 + textWidth / 2 + 0.6, centreY + 0.6);
  draw.fillStyle = "#ffffff";
  draw.fillText(label, left + badge + 4 + textWidth / 2, centreY);
}

export interface FollowerDrawing {
  /** The feet's place on the picture, in the game's pixels, and how many pixels a unit of the world is here (1 on the player's own tile). */
  x: number;
  y: number;
  scale: number;
  /** The icon picture (32 by 32) and where its art stands (see pokemonIcons.ts). */
  frame: CanvasImageSource;
  centre: number;
  bottom: number;
  /** Turned to face right (the icons face left). */
  flip: boolean;
}

/** A Pokémon following a player: its party icon with a small shadow, its feet on the tile it is on. */
export function drawFollower(draw: OffscreenCanvasRenderingContext2D, follower: FollowerDrawing) {
  const k = Math.min(1.3, Math.max(0.8, follower.scale));
  draw.save();
  draw.beginPath();
  draw.rect(0, 0, 256, 192);
  draw.clip();
  draw.imageSmoothingEnabled = false;
  draw.fillStyle = "rgba(0,0,0,0.25)";
  draw.beginPath();
  draw.ellipse(follower.x, follower.y + 1, 7 * k, 3 * k, 0, 0, Math.PI * 2);
  draw.fill();
  const size = Math.round(32 * k);
  const top = Math.round(follower.y + 2 - follower.bottom * k);
  const left = Math.round(follower.x - follower.centre * k);
  if (follower.flip) {
    draw.translate(Math.round(follower.x), 0);
    draw.scale(-1, 1);
    draw.drawImage(follower.frame, Math.round(-follower.centre * k), top, size, size);
  } else {
    draw.drawImage(follower.frame, left, top, size, size);
  }
  draw.restore();
}
