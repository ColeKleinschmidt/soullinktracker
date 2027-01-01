import type { CSSProperties } from "react";

// Colors read from Platinum's own type labels, which the preview shows. Some
// labels have two bands, top over bottom. Electric's yellow (and Ground's top band, the
// same one) is the game's #e0e000 made darker, a gold: white lettering cannot be read on
// the game's own yellow (the owner, 2026-12-31: "the yellow for electric type moves needs
// to be darker because you cannot see the white text inside of it").

const ELECTRIC = "#b89600";

const BANDS: Record<string, [top: string, bottom: string]> = {
  Normal: ["#b8b8a8", "#b8b8a8"], Fighting: ["#f87070", "#f87070"], Flying: ["#58c8f0", "#b8b8a8"],
  Poison: ["#e090f8", "#e090f8"], Ground: [ELECTRIC, "#c8a048"], Rock: ["#c8a048", "#c8a048"],
  Bug: ["#a0c888", "#a0c888"], Ghost: ["#a870f8", "#a870f8"], Steel: ["#b8b8d0", "#b8b8d0"],
  Fire: ["#f89030", "#f89030"], Water: ["#6898f8", "#6898f8"], Grass: ["#90e880", "#90e880"],
  Electric: [ELECTRIC, ELECTRIC], Psychic: ["#f838a8", "#f838a8"], Ice: ["#30d8d0", "#30d8d0"],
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
/** Five clear bands of the colour, the strongest at the left. */
const WASH_STEPS = 5;
/** An ordered-dither threshold for each pixel, in a 4 by 4 block. */
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

/** While the pointer is on a row, its wash swings (the owner: "the gradient oscillating"). The whole fade slides back and forth by SWING of
 *  its length, and a ripple runs through it (RIPPLE of its length, RIPPLES waves along it) so the bands bunch up and spread out as it goes, each
 *  seam of dither crawling. One swing takes WASH_FRAMES pictures, 3.2 seconds in preview.css (`.move-wash::before`). */
const SWING = 0.3;
const RIPPLE = 0.12;
const RIPPLES = 1.25;
const WASH_FRAMES = 128;

/** How strong the wash is at a pixel, 0 to WASH_STEPS: its colour fading to nothing from the left in clear bands, slanted (each row down shifts
 *  the fade a little), with a checkerboard-like dither where one band gives way to the next. `turn` is how far through its swing it is, 0 to 1;
 *  without it, the picture at rest. */
function washLevel(x: number, y: number, turn?: number): number {
  let along = (x + y * 1.5 - WASH_HOLD) / WASH_SPAN;
  if (turn !== undefined) {
    const angle = turn * 2 * Math.PI;
    along -= SWING * Math.sin(angle) + RIPPLE * Math.sin(angle - 2 * Math.PI * RIPPLES * Math.min(1, Math.max(0, along)));
  }
  along = Math.max(0, along) * WASH_STEPS;
  const band = Math.floor(along);
  if (band >= WASH_STEPS) return 0;
  const into = along - band;
  let level = WASH_STEPS - band;
  // Near the end of its band, some pixels already belong to the next one (a pixel is kept if its dither threshold is under how far in it is).
  const edge = 0.34;
  if (into > 1 - edge && (BAYER[y % 4][x % 4] + 0.5) / 16 < (into - (1 - edge)) / edge) level -= 1;
  return level;
}

const colourParts = (colour: string) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
const washPictures = new Map<string, string>();

/** One type's wash as a small picture, drawn pixel by pixel. Drawn once per colour. */
function washPicture(colour: string): string {
  let url = washPictures.get(colour);
  if (url === undefined) {
    const canvas = document.createElement("canvas");
    canvas.width = WASH_WIDTH;
    canvas.height = WASH_HEIGHT;
    const context = canvas.getContext("2d")!;
    const [red, green, blue] = colourParts(colour);
    // Written into the picture's own pixels (a thousand `fillRect` calls was most of the time).
    const image = context.createImageData(WASH_WIDTH, WASH_HEIGHT);
    for (let y = 0; y < WASH_HEIGHT; y++) {
      for (let x = 0; x < WASH_WIDTH; x++) {
        const level = washLevel(x, y);
        if (level <= 0) continue;
        const at = (y * WASH_WIDTH + x) * 4;
        image.data[at] = red;
        image.data[at + 1] = green;
        image.data[at + 2] = blue;
        image.data[at + 3] = Math.round((level / WASH_STEPS) * 0.72 * 255);
      }
    }
    context.putImageData(image, 0, 0);
    url = canvas.toDataURL();
    washPictures.set(colour, url);
  }
  return url;
}

/** One type's wash swinging, as a row of WASH_FRAMES pictures side by side, each laid over white (so it covers the wash at rest while it fades in).
 *  The colour also swells and thins a little as it swings. */
function washSheet(colour: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = WASH_WIDTH * WASH_FRAMES;
  canvas.height = WASH_HEIGHT;
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(canvas.width, canvas.height);
  const [red, green, blue] = colourParts(colour);
  for (let frame = 0; frame < WASH_FRAMES; frame++) {
    const turn = frame / WASH_FRAMES;
    const swell = 0.9 + 0.1 * Math.sin(turn * 2 * Math.PI + 1.2);
    for (let y = 0; y < WASH_HEIGHT; y++) {
      for (let x = 0; x < WASH_WIDTH; x++) {
        const strength = (washLevel(x, y, turn) / WASH_STEPS) * 0.72 * swell;
        const at = (y * canvas.width + frame * WASH_WIDTH + x) * 4;
        image.data[at] = 255 + (red - 255) * strength;
        image.data[at + 1] = 255 + (green - 255) * strength;
        image.data[at + 2] = 255 + (blue - 255) * strength;
        image.data[at + 3] = 255;
      }
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

/** The wash's rules live in a sheet of their own (a rule written through the script, which the site's content policy allows), so a row only carries the name of its colour: the picture
 *  of the wash at rest is one rule for each colour, made the first time a row of that colour is drawn (it used to be written into the style of every one of four hundred rows, a
 *  long address each); the swinging sheet (`washSheet`) is made the first time a row of that colour is pointed at or focused, which is the first time it can be seen (it used to be made for
 *  every colour as the page opened: a hundred and fifty milliseconds of drawing nobody was watching). */
let sheets: CSSStyleSheet | undefined;
const SHEETS_WORK = typeof document !== "undefined" && typeof CSSStyleSheet !== "undefined" && "adoptedStyleSheets" in document;
function sheet(): CSSStyleSheet {
  if (sheets === undefined) {
    sheets = new CSSStyleSheet();
    sheets.insertRule(`.move-wash { background-color: #fff; background-size: ${WASH_WIDTH * WASH_PIXEL}px ${WASH_HEIGHT * WASH_PIXEL}px; background-repeat: no-repeat; image-rendering: pixelated; `
      + `--wash-w: ${WASH_WIDTH * WASH_PIXEL}px; --wash-h: ${WASH_HEIGHT * WASH_PIXEL}px; --wash-frames: ${WASH_FRAMES}; }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheets];
  }
  return sheets;
}

const resting = new Set<string>();
const swinging = new Set<string>();

function restWash(key: string, colour: string): void {
  if (resting.has(key)) return;
  resting.add(key);
  sheet().insertRule(`.move-wash[data-wash="${key}"] { background-image: url(${washPicture(colour)}); }`, sheet().cssRules.length);
}

function swingWash(key: string): void {
  if (swinging.has(key) || !SHEETS_WORK) return;
  swinging.add(key);
  sheet().insertRule(`.move-wash[data-wash="${key}"]::before { background-image: url(${washSheet("#" + key)}); }`, sheet().cssRules.length);
}

let watching = false;
/** The first time a row is pointed at or focused, its colour's swing is made. */
function watchRows(): void {
  if (watching || !SHEETS_WORK) return;
  watching = true;
  const wake = (event: Event) => {
    const row = (event.target as Element | null)?.closest?.(".move-wash[data-wash]");
    const key = row?.getAttribute("data-wash");
    if (key) swingWash(key);
  };
  document.addEventListener("pointerover", wake, { capture: true, passive: true });
  document.addEventListener("focusin", wake, { capture: true, passive: true });
}

/** What a move's row has (the Moves tab and a Pokémon's move lists), spread onto it with the `move-wash` class: the wash at rest, the type's
 *  colour fading out from the left in clear, slanted pixels, dithered like a game's gradient, not a blur; and what `.move-wash` in preview.css
 *  needs to swing it while the pointer is on the row. */
export function moveWash(type: string | null | undefined): { style?: CSSProperties; "data-wash": string } {
  const colour = TYPE_COLORS[type ?? ""] ?? "#8da2c8";
  const key = colour.slice(1);
  if (SHEETS_WORK) {
    restWash(key, colour);
    watchRows();
    return { "data-wash": key };
  }
  // A browser that cannot write rules this way (an old one) has the picture in the row's own style, and no swing.
  return {
    "data-wash": key,
    style: {
      backgroundColor: "#fff",
      backgroundImage: `url(${washPicture(colour)})`,
      backgroundSize: `${WASH_WIDTH * WASH_PIXEL}px ${WASH_HEIGHT * WASH_PIXEL}px`,
      backgroundRepeat: "no-repeat",
      imageRendering: "pixelated",
      "--wash-w": `${WASH_WIDTH * WASH_PIXEL}px`, "--wash-h": `${WASH_HEIGHT * WASH_PIXEL}px`, "--wash-frames": WASH_FRAMES,
    } as CSSProperties,
  };
}

/** The label's own background, both bands. */
export function typeFill(type: string | null | undefined): string {
  const [top, bottom] = BANDS[type ?? ""] ?? ["#5b6f93", "#5b6f93"];
  return `linear-gradient(${top} 0 50%, ${bottom} 50% 100%)`;
}
