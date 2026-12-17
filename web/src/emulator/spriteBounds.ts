// How a following Pokémon's sheet is cut into pictures, and where in each square the picture itself is, side to side: the artists did not all put the Pokémon in the middle, so it
// is stood by the middle of what is drawn, not of the square.

/** How a sheet is cut: its pictures are square and stand in one row, 32 pixels a side for most and 64 for the biggest (Lugia, Wailord...). */
export function sheetCut(width: number, height: number): { size: number; count: number } {
  return { size: height, count: Math.floor(width / height) };
}

/** Which picture shows a way of facing (0 up, 1 down, 2 left, 3 right) and a step. There are two to each way: down, up, left, and then right on the few sheets of eight (a Pokémon
 *  that is not the same on both sides: Absol's horn); on the others right is left turned round. */
export function followerFrame(facing: number, step: boolean, count: number): { frame: number; flip: boolean } {
  const ownRight = count >= 8;
  const pair = facing === 1 ? 0 : facing === 0 ? 2 : facing === 3 && ownRight ? 6 : 4;
  return { frame: pair + (step ? 1 : 0), flip: facing === 3 && !ownRight };
}

/** The middle, side to side, of what is drawn in each of the `count` pictures of a sheet (RGBA pixels, `width` wide), in pixels from the picture's left edge; the two pictures of a
 *  way (walking) share their average, so the Pokémon does not slide from side to side as it steps. An empty picture is the usual middle (15.5). */
export function frameCentres(pixels: ArrayLike<number>, width: number, count: number, size = 32): number[] {
  const rows = Math.floor(pixels.length / 4 / width);
  const own: (number | null)[] = [];
  for (let frame = 0; frame < count; frame++) {
    let left = Infinity;
    let right = -Infinity;
    for (let y = 0; y < Math.min(rows, size); y++) {
      for (let x = 0; x < size; x++) {
        if (pixels[(y * width + frame * size + x) * 4 + 3] > 0) {
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
    }
    own.push(right >= left ? (left + right + 1) / 2 : null);
  }
  return own.map((centre, frame) => {
    const pair = [own[frame - (frame % 2)], own[frame - (frame % 2) + 1]].filter((value): value is number => value !== null);
    if (!pair.length) return size / 2 - 0.5;
    return centre === null ? pair[0] : pair.reduce((sum, value) => sum + value, 0) / pair.length;
  });
}
