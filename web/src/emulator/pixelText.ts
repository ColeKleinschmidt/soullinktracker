// Text in the site's pixel lettering, drawn onto the game's own pixels (the partner's name plate, the in-game menus): every letter is whole pixels of the game's picture, so it is
// as crisp as the game's own text at whatever size the game is shown, which text drawn by the browser's own font engine (smoothed, at the game's small size) never is.
import { GLYPHS } from "./pixelGlyphs";

const CELL_HEIGHT = 10;

/** How far a letter moves the pen: the digits share one width so numbers line up, everything else is its drawing's width and one more. */
function advance(char: string): number {
  const glyph = GLYPHS[char] ?? GLYPHS["?"];
  if (/[0-9]/.test(char)) return 6;
  return (glyph?.[1][0]?.length ?? 4) + 1;
}

/** The width in pixels of a line of text (without the last letter's space). */
export function textWidth(text: string): number {
  let width = 0;
  for (const char of text) width += char === " " ? 3 : advance(char);
  return Math.max(0, width - 1);
}

/** The height of a line: the capitals and small letters fill rows 1 to 7, the tails of g, j, p, q, y go on to row 9. */
export const TEXT_HEIGHT = CELL_HEIGHT;

type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Draws `text` with the top left of its ten-row cell at (x, y) in one colour, whole pixels. */
export function drawPixelText(draw: Context, text: string, x: number, y: number, colour: string) {
  draw.fillStyle = colour;
  let pen = Math.round(x);
  const top = Math.round(y);
  for (const char of text) {
    if (char === " ") { pen += 3; continue; }
    const glyph = GLYPHS[char] ?? GLYPHS["?"];
    if (!glyph) continue;
    const [start, rows] = glyph;
    rows.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) if (row[c] === "#") draw.fillRect(pen + c, top + start + r, 1, 1);
    });
    pen += advance(char);
  }
}

/** The same with a shadow one pixel down and right, so it reads on any ground. */
export function drawShadowedText(draw: Context, text: string, x: number, y: number, colour: string, shadow = "rgba(0,0,0,0.55)") {
  drawPixelText(draw, text, x + 1, y + 1, shadow);
  drawPixelText(draw, text, x, y, colour);
}
