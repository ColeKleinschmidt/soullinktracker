// Where the game drew something over its 3D picture (a menu, a message box, a name board): the core keeps the 3D layer's colours apart (getSymbol(12), 6 bits a colour and 5 of
// opacity, patches/soullink-depth.patch) and the picture it shows is that layer with the 2D layers composited over it, so a pixel that has changed since the 3D layer is one the game
// covered. Everything the page draws over the picture (the other player, the Pokémon that follow) must stay out of those, as it stays out of what the 3D drew nearer.
// Measured on the real game: with the Start menu open the pixels that differ are exactly its panel; with it closed none do.

/** A 6-bit colour as the picture holds it: cut to 5 bits and spread over 8. */
const shown = (value6: number) => {
  const five = value6 >> 1;
  return (five << 3) | (five >> 2);
};

/** Whether the pixel at `finalAt` of the picture (RGBA bytes) is not the pixel at `colourAt` of the 3D layer (RGBA, 6 bits a colour) lit as the 3D put it: something went over it. A
 *  pixel the 3D did not draw fully is not asked (what is behind it is not known). */
export function coveredBy2D(bytes: ArrayLike<number>, finalAt: number, colourAt: number): boolean {
  if (bytes[colourAt + 3] < 31) return false;
  return (
    Math.abs(shown(bytes[colourAt]) - bytes[finalAt]) > 1 ||
    Math.abs(shown(bytes[colourAt + 1]) - bytes[finalAt + 1]) > 1 ||
    Math.abs(shown(bytes[colourAt + 2]) - bytes[finalAt + 2]) > 1
  );
}
