import type { CSSProperties } from "react";

// Colors read from Platinum's own type labels, which the preview shows. Some
// labels have two bands, top over bottom.

const BANDS: Record<string, [top: string, bottom: string]> = {
  Normal: ["#b8b8a8", "#b8b8a8"], Fighting: ["#f87070", "#f87070"], Flying: ["#58c8f0", "#b8b8a8"],
  Poison: ["#e090f8", "#e090f8"], Ground: ["#e0e000", "#c8a048"], Rock: ["#c8a048", "#c8a048"],
  Bug: ["#a0c888", "#a0c888"], Ghost: ["#a870f8", "#a870f8"], Steel: ["#b8b8d0", "#b8b8d0"],
  Fire: ["#f89030", "#f89030"], Water: ["#6898f8", "#6898f8"], Grass: ["#90e880", "#90e880"],
  Electric: ["#e0e000", "#e0e000"], Psychic: ["#f838a8", "#f838a8"], Ice: ["#30d8d0", "#30d8d0"],
  Dragon: ["#6898f8", "#f87070"], Dark: ["#908888", "#908888"],
};

/** One color for each type, where there's only room for one. */
export const TYPE_COLORS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(BANDS).map(([type, [top]]) => [type, top])),
  Ground: BANDS.Ground[1], // its top band is the same yellow as Electric
};

/** Each pixel of a move's wash is this many screen pixels, and the picture is this many pixels across and high. */
const WASH_PIXEL = 4;
const WASH_WIDTH = 94;
const WASH_HEIGHT = 12;
/** The strongest band holds this many pixels before the fade starts, and the fade then takes WASH_SPAN pixels: together 81, 30% more than
 *  the 62 the fade took first (the owner: it should take up 30% more of the card and not start fading until later). */
const WASH_HOLD = 10;
const WASH_SPAN = 71;
/** An ordered-dither threshold for each pixel, in a 4 by 4 block. */
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
const washPictures = new Map<string, string>();

/** One type's wash as a small picture, drawn pixel by pixel: its colour fading to nothing from the left in six steps, slanted (each row
 *  down shifts the fade a little), with a checkerboard-like dither between the steps. Drawn once per colour. */
function washPicture(colour: string): string {
  let url = washPictures.get(colour);
  if (url === undefined) {
    const canvas = document.createElement("canvas");
    canvas.width = WASH_WIDTH;
    canvas.height = WASH_HEIGHT;
    const context = canvas.getContext("2d")!;
    const [red, green, blue] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
    // Five clear bands of the colour, the strongest at the left, each ending in a dithered seam where it gives way to the next, and the
    // whole fade slanted: every row down moves it a pixel and a half to the left.
    const steps = 5;
    const edge = 0.34;
    for (let y = 0; y < WASH_HEIGHT; y++) {
      for (let x = 0; x < WASH_WIDTH; x++) {
        const along = Math.max(0, (x + y * 1.5 - WASH_HOLD) / WASH_SPAN) * steps;
        const band = Math.floor(along);
        if (band >= steps) continue;
        const into = along - band;
        let level = steps - band;
        // Near the end of its band, some pixels already belong to the next one (a pixel is kept if its dither threshold is under how far in it is).
        if (into > 1 - edge && (BAYER[y % 4][x % 4] + 0.5) / 16 < (into - (1 - edge)) / edge) level -= 1;
        if (level <= 0) continue;
        context.fillStyle = `rgba(${red}, ${green}, ${blue}, ${(level / steps) * 0.72})`;
        context.fillRect(x, y, 1, 1);
      }
    }
    url = canvas.toDataURL();
    washPictures.set(colour, url);
  }
  return url;
}

/** The wash a move's row has (the Moves tab and a Pokémon's move lists): the type's colour fading out from the left in clear, slanted
 *  pixels, dithered like a game's gradient, not a blur. */
export function moveWash(type: string | null | undefined): CSSProperties {
  const colour = TYPE_COLORS[type ?? ""] ?? "#8da2c8";
  return {
    backgroundColor: "#fff",
    backgroundImage: `url(${washPicture(colour)})`,
    backgroundSize: `${WASH_WIDTH * WASH_PIXEL}px ${WASH_HEIGHT * WASH_PIXEL}px`,
    backgroundRepeat: "no-repeat",
    imageRendering: "pixelated",
    // The picture and its size again as variables, for what moves over the wash while the pointer is on its row (`.move-wash` in preview.css).
    "--wash-url": `url(${washPicture(colour)})`, "--wash-w": `${WASH_WIDTH * WASH_PIXEL}px`, "--wash-h": `${WASH_HEIGHT * WASH_PIXEL}px`,
  } as CSSProperties;
}

/** The label's own background, both bands. */
export function typeFill(type: string | null | undefined): string {
  const [top, bottom] = BANDS[type ?? ""] ?? ["#5b6f93", "#5b6f93"];
  return `linear-gradient(${top} 0 50%, ${bottom} 50% 100%)`;
}
