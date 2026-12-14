// The game's own lettering, read out of the game file the player is playing (graphic/pl_font.narc: the same font the game's menus and message windows use), so the menus and
// name plates drawn over the game look like the game's own. Each letter is a 16 by 16 picture of two bits a pixel (ink, and the shadow the game gives its text); letters have their
// own widths. Nothing of the game is kept or sent anywhere: the font lives in this page for as long as the game is open.
import { CHAR_CODES } from "./charCodes";
import { findRomFile, narcMembers } from "./ndsFiles";

/** Where it is, from the reader table (block `font`): the archive, and which file in it is the font the menus use. */
export interface FontSpec {
  narc: string;
  member: number;
}

/** What the menus draw lettering with: the game's font, or (for a game whose font is not known) the site's pixel font. */
export interface Lettering {
  /** Which it is: the game's own ("game", dark letters on light plates) or the site's pixel font ("pixel"). */
  kind: "game" | "pixel";
  /** How tall a line is, in pixels. */
  height: number;
  width(text: string): number;
  /** Draws `text` with the top left of its line at (x, y): `colour` for the letters and `shadow` for the shadow the lettering has (if it has one). */
  draw(draw: OffscreenCanvasRenderingContext2D, text: string, x: number, y: number, colour: string, shadow?: string): void;
}

const u16 = (data: Uint8Array, at: number) => data[at] | (data[at + 1] << 8);
const u32 = (data: Uint8Array, at: number) => (data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)) >>> 0;

const QUESTION = CHAR_CODES["?"];

export class GameFont implements Lettering {
  readonly kind = "game";
  readonly height = 16;
  private readonly cache = new Map<string, OffscreenCanvas>();

  private constructor(private readonly data: Uint8Array, private readonly glyphsAt: number, private readonly widthsAt: number, private readonly count: number) {}

  /** The font out of the game file, or null if the archive or the font is not where the table says. */
  static load(rom: Uint8Array, spec: FontSpec): GameFont | null {
    const archive = findRomFile(rom, spec.narc);
    const data = archive ? narcMembers(archive)[spec.member] : undefined;
    if (!data || data.length < 16) return null;
    const glyphsAt = u32(data, 0);
    const widthsAt = u32(data, 4);
    const count = u32(data, 8);
    // Sixteen by sixteen letters of two bits a pixel: sixty-four bytes each, then a width for each.
    if (data[14] !== 2 || data[15] !== 2 || glyphsAt + count * 64 > data.length || widthsAt + count > data.length) return null;
    return new GameFont(data, glyphsAt, widthsAt, count);
  }

  private index(char: string): number {
    const code = CHAR_CODES[char] ?? QUESTION;
    return code >= 1 && code <= this.count ? code - 1 : QUESTION - 1;
  }

  /** A letter's pixels, 16 by 16, each 0 (nothing), 1 (the letter), 2 (its shadow) or 3 (the game's background colour, drawn as nothing). */
  glyphPixels(char: string): Uint8Array {
    const base = this.glyphsAt + this.index(char) * 64;
    const out = new Uint8Array(256);
    for (let tile = 0; tile < 4; tile++) {
      const left = (tile % 2) * 8;
      const top = (tile >> 1) * 8;
      for (let y = 0; y < 8; y++) {
        const row = u16(this.data, base + tile * 16 + y * 2);
        for (let x = 0; x < 8; x++) out[(top + y) * 16 + left + x] = (row >> (2 * (7 - x))) & 3;
      }
    }
    return out;
  }

  letterWidth(char: string): number {
    return this.data[this.widthsAt + this.index(char)];
  }

  width(text: string): number {
    let width = 0;
    for (const char of text) width += this.letterWidth(char);
    return width;
  }

  private glyph(char: string, colour: string, shadow: string): OffscreenCanvas {
    const key = `${this.index(char)}|${colour}|${shadow}`;
    let canvas = this.cache.get(key);
    if (!canvas) {
      canvas = new OffscreenCanvas(16, 16);
      const draw = canvas.getContext("2d")!;
      const pixels = this.glyphPixels(char);
      for (let i = 0; i < 256; i++) {
        if (pixels[i] !== 1 && pixels[i] !== 2) continue;
        draw.fillStyle = pixels[i] === 1 ? colour : shadow;
        draw.fillRect(i & 15, i >> 4, 1, 1);
      }
      this.cache.set(key, canvas);
    }
    return canvas;
  }

  draw(draw: OffscreenCanvasRenderingContext2D, text: string, x: number, y: number, colour: string, shadow = "rgba(0,0,0,0.35)") {
    let pen = Math.round(x);
    const top = Math.round(y);
    for (const char of text) {
      draw.drawImage(this.glyph(char, colour, shadow), pen, top);
      pen += this.letterWidth(char);
    }
  }
}
