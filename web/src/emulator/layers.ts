// Where the game drew something over its 3D picture (a menu, a message box, a name board): the core keeps the 3D layer's colours apart (getSymbol(12), 6 bits a colour and 5 of
// opacity, patches/soullink-depth.patch) and the picture it shows is that layer with the 2D layers composited over it, so a pixel that has changed since the 3D layer is one the game
// covered. Everything the page draws over the picture (the other player, the Pokémon that follow) must stay out of those, as it stays out of what the 3D drew nearer.
// Measured on the real game: with the Start menu open the pixels that differ are exactly its panel; with it closed none do.

/** A 6-bit colour as the picture holds it: cut to 5 bits and spread over 8. */
const shown = (value6: number) => {
  const five = value6 >> 1;
  return (five << 3) | (five >> 2);
};

/** Whether the pixel at `finalAt` of the picture (`picture`, RGBA bytes) is not the pixel at `layerAt` of the 3D layer (`layer`, RGBA, 6 bits a colour) lit as the 3D put it: something
 *  went over it. A pixel the 3D did not draw fully is not asked (what is behind it is not known). The layer must be the one the picture was made from (see `LayerKeeper`). */
export function coveredBy2D(picture: ArrayLike<number>, finalAt: number, layer: ArrayLike<number>, layerAt: number, fade = 1): boolean {
  if (layer[layerAt + 3] < 31) return false;
  // While the screen fades (to black between a map and the next) every colour is the 3D's times the fade, which is not something drawn over it. The fade is only as exact as its measure
  // (a middle ratio over a grid, see pictureFade) and the faded picture is made of few steps (measured on the real game's Start menu fading to the party screen: at 0.45 the colours
  // come in steps of 8, 173 faded is 66 and 90 is 41, off the ideal by up to 18), so the slack grows with the colour: a flat 3 took the ground itself for a menu and the Pokémon
  // that follow were left out of it, all but their dark outline (a fizzle at every door's fade and every menu's).
  if (fade < 1) {
    for (let c = 0; c < 3; c++) {
      const expected = shown(layer[layerAt + c]) * fade;
      if (Math.abs(expected - picture[finalAt + c]) > 10 + 0.2 * expected) return true;
    }
    return false;
  }
  return (
    Math.abs(shown(layer[layerAt]) - picture[finalAt]) > 1 ||
    Math.abs(shown(layer[layerAt + 1]) - picture[finalAt + 1]) > 1 ||
    Math.abs(shown(layer[layerAt + 2]) - picture[finalAt + 2]) > 1
  );
}

/** How much the screen is faded to black right now (1: not at all): the DS fades the whole screen between a map and the next (and into a battle), which darkens every colour of the
 *  picture by the same part. Found as the middle ratio of the picture's brightness to the 3D layer's over a grid of points (the middle, so that a menu over part of the screen does not
 *  count). Not asked for what is brighter than the 3D (a fade to white): that is 1 too. */
export function pictureFade(picture: ArrayLike<number>, pictureAt: number, layer: ArrayLike<number>, layerAt: number): number {
  const ratios: number[] = [];
  for (let y = 8; y < 192; y += 16) {
    for (let x = 8; x < 256; x += 16) {
      const o = (y * 256 + x) * 4;
      if (layer[layerAt + o + 3] < 31) continue;
      const lit = shown(layer[layerAt + o]) + shown(layer[layerAt + o + 1]) + shown(layer[layerAt + o + 2]);
      // What is nearly black to begin with says nothing.
      if (lit < 150) continue;
      ratios.push((picture[pictureAt + o] + picture[pictureAt + o + 1] + picture[pictureAt + o + 2]) / lit);
    }
  }
  if (ratios.length < 8) {
    // Nothing of the 3D to measure by (it is not drawn yet, or hardly lit): a picture that is black all over is a screen faded right down (the field fading in again after the party screen
    // or a door: measured on the real page, the Pokémon that follow were drawn alone on the black), anything else is not a fade.
    let brightest = 0;
    for (let y = 8; y < 192; y += 16) for (let x = 8; x < 256; x += 16) {
      const o = pictureAt + (y * 256 + x) * 4;
      brightest = Math.max(brightest, picture[o] + picture[o + 1] + picture[o + 2]);
    }
    return brightest < 16 ? 0 : 1;
  }
  ratios.sort((p, q) => p - q);
  const middle = ratios[ratios.length >> 1];
  return middle >= 0.97 ? 1 : Math.max(0, middle);
}

/** The 3D's colours and depth for each pixel of the top screen (the core's, or a copy of them). */
export interface Layers {
  colour: Uint8Array;
  depth: Uint32Array;
}

const PIXELS = 256 * 192;

/** Which frame's 3D goes with the picture on show. The core renders the 3D of the next picture at the end of a frame it draws, so after a frame the picture is made from the 3D as
 *  it was one frame earlier when that frame was drawn too (every frame, the usual): the keeper copies them after each drawn frame and gives that copy back for the next picture.
 *  After a frame that was not drawn (fast forward) the core renders the picture's own 3D during the frame, and the core's buffers are the ones. Measured on the real game: with
 *  this the picture and the 3D layer agree on every pixel while walking, which they do for one frame in two without it. */
export class LayerKeeper {
  private readonly saved: Layers = { colour: new Uint8Array(PIXELS * 4), depth: new Uint32Array(PIXELS) };
  private valid = false;

  /** The layers of the picture just made, given the core's own (`live`) after it. */
  forPicture(live: Layers): Layers {
    return this.valid ? this.saved : live;
  }

  /** Called after each frame: a drawn one keeps a copy of `live` for the next picture, one not drawn forgets. */
  after(drawn: boolean, live: Layers | null) {
    if (!drawn || !live) {
      this.valid = false;
      return;
    }
    this.saved.colour.set(live.colour);
    this.saved.depth.set(live.depth);
    this.valid = true;
  }
}
