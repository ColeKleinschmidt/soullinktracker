// The lettering the menus and name plates are drawn with: the game's own font when it could be read out of the game file (gameFont.ts), else the site's pixel font (pixelText.ts).
import type { Lettering } from "./gameFont";
import { TEXT_HEIGHT, drawShadowedText, textWidth } from "./pixelText";

export type { Lettering };

/** The site's own pixel font, for a game whose font is not known. Its capitals start on the second row of their ten-row line, so it is drawn a row higher to sit like the game's. */
export const pixelLettering: Lettering = {
  kind: "pixel",
  height: TEXT_HEIGHT,
  width: textWidth,
  draw: (draw, text, x, y, colour, shadow) => drawShadowedText(draw, text, x, y, colour, shadow),
};
