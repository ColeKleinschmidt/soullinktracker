// The partner's figure, drawn over the game (see partner.ts for where). Our own simple drawing, in the game's own pixels: a trainer with a cap, in the partner's colour, with a
// shadow and a name above. It is not their character's art from the game (that would have to come out of the player's copy of the game: a later step), so it says nothing
// but who and where. Nothing of it is kept anywhere but on the screen for as long as it is shown.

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

  // The shadow.
  draw.fillStyle = "rgba(0,0,0,0.28)";
  draw.beginPath();
  draw.ellipse(x, y, u(6.5), u(3), 0, 0, Math.PI * 2);
  draw.fill();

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

  // The name over the head: fixed size, whatever the figure's.
  const label = figure.name.length > 12 ? `${figure.name.slice(0, 11)}…` : figure.name;
  if (label) {
    draw.font = "bold 8px sans-serif";
    draw.textAlign = "center";
    draw.textBaseline = "middle";
    const textWidth = Math.ceil(draw.measureText(label).width);
    // A badge with the button to press when the player is close enough to talk to them.
    const badge = figure.canMeet ? 11 : 0;
    const width = textWidth + 6 + badge;
    const tagY = Math.round(headY - u(1) - 8);
    const left = Math.round(x - width / 2);
    draw.fillStyle = figure.canMeet ? "rgba(210,59,52,0.92)" : "rgba(28,41,71,0.85)";
    draw.fillRect(left, tagY - 5, width, 10);
    draw.fillStyle = "#ffffff";
    if (badge) {
      draw.fillStyle = "#ffffff";
      draw.fillRect(left + 1, tagY - 4, 9, 8);
      draw.fillStyle = "#d23b34";
      draw.fillText("A", left + 5.5, tagY);
      draw.fillStyle = "#ffffff";
    }
    draw.fillText(label, left + badge + 3 + textWidth / 2, tagY);
  }
  draw.restore();
}
