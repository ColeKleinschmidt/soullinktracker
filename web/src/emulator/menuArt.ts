// The Start menu's own pictures, read out of the game file the player is playing (graphic/menu_gra.narc), for the menus this site draws inside the game: the icons with their dance
// (grey until chosen, then they swell once and wiggle, as in the game) and the orange cursor. They are the game's sprites in Nintendo's own formats: tiles (NCGR), colours (NCLR), how
// tiles make a picture (NCER) and how pictures make an animation (NANR, with a turn and a stretch for each frame). Nothing of them is kept or sent anywhere.
import { findRomFile, narcMembers } from "./ndsFiles";
import type { Picture } from "./ndsTextures";

/** Where they are, from the reader table (tools/data/reader_<game>.json, block `menu_art`): the archive and the places of its files. */
export interface MenuArtSpec {
  narc: string;
  palette: number;
  iconTiles: number;
  iconCells: number;
  iconAnimations: number;
  cursorTiles: number;
  cursorCells: number;
  cursorAnimations: number;
  /** Which icon of the game's Start menu each word of ours takes (the game's order: Pokédex 0, Pokémon 1, Bag 2, card 3, Save 4, Options 5, Exit 6, Chat 7, Retire 8). */
  icons: Record<string, number>;
}

const u16 = (data: Uint8Array, at: number) => data[at] | (data[at + 1] << 8);
const s16 = (data: Uint8Array, at: number) => (u16(data, at) << 16) >> 16;
const u32 = (data: Uint8Array, at: number) => (data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)) >>> 0;
const s32 = (data: Uint8Array, at: number) => u32(data, at) | 0;
const tag = (data: Uint8Array, at: number) => String.fromCharCode(data[at], data[at + 1], data[at + 2], data[at + 3]);

/** One frame of an animation: which picture, for how many of the game's frames, turned (radians), stretched and moved. */
export interface ArtFrame {
  cell: number;
  ticks: number;
  turn: number;
  scaleX: number;
  scaleY: number;
  x: number;
  y: number;
}

export interface ArtSequence {
  frames: ArtFrame[];
  /** Played over and over (else once, stopping on the last frame). */
  loops: boolean;
}

/** A sprite's set: its pictures (each with where its top left is from the sprite's centre) and its animations. */
export interface ArtSprite {
  cells: ({ picture: Picture; left: number; top: number } | null)[];
  sequences: ArtSequence[];
}

/** The sizes of an object of the DS by shape and size. */
const SIZES = [[[8, 8], [16, 16], [32, 32], [64, 64]], [[16, 8], [32, 8], [32, 16], [64, 32]], [[8, 16], [8, 32], [16, 32], [32, 64]]] as const;

function colours(palette: Uint8Array, set: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(16 * 4);
  for (let k = 0; k < 16; k++) {
    const value = u16(palette, 0x28 + 2 * (set * 16 + k));
    for (let channel = 0; channel < 3; channel++) out[4 * k + channel] = Math.floor((((value >> (5 * channel)) & 31) * 255) / 31);
    out[4 * k + 3] = k === 0 ? 0 : 255;
  }
  return out;
}

/** The pictures of a cell file, drawn from the tiles with one set of sixteen colours (`set`; null: the colours each object of a picture names). */
function cells(tiles: Uint8Array, cellFile: Uint8Array, palette: Uint8Array, set: number | null): ArtSprite["cells"] {
  if (tag(cellFile, 0x10) !== "KBEC") return [];
  const block = 0x18;
  const count = u16(cellFile, block);
  const bounded = (u16(cellFile, block + 2) & 1) === 1;
  const first = block + u32(cellFile, block + 4);
  // How far apart the tile numbers of an object are (the mapping mode): 32 bytes shifted by it.
  const step = 32 << u32(cellFile, block + 8);
  const entry = bounded ? 16 : 8;
  const objects = first + count * entry;
  const data = 0x30;
  const out: ArtSprite["cells"] = [];
  for (let i = 0; i < count; i++) {
    const at = first + i * entry;
    const many = u16(cellFile, at);
    const start = objects + u32(cellFile, at + 4);
    const parts = [];
    for (let n = 0; n < many; n++) {
      const a = u16(cellFile, start + n * 6);
      const b = u16(cellFile, start + n * 6 + 2);
      const c = u16(cellFile, start + n * 6 + 4);
      const [w, h] = SIZES[Math.min(2, a >> 14)][b >> 14];
      parts.push({ x: ((b & 0x1ff) << 23) >> 23, y: ((a & 0xff) << 24) >> 24, w, h, tile: c & 0x3ff, palette: c >> 12, flipX: !(a & 0x100) && !!(b & 0x1000), flipY: !(a & 0x100) && !!(b & 0x2000) });
    }
    if (!parts.length) {
      out.push(null);
      continue;
    }
    const left = Math.min(...parts.map((p) => p.x));
    const top = Math.min(...parts.map((p) => p.y));
    const width = Math.max(...parts.map((p) => p.x + p.w)) - left;
    const height = Math.max(...parts.map((p) => p.y + p.h)) - top;
    const rgba = new Uint8ClampedArray(width * height * 4);
    // The first object is in front: drawn last.
    for (let n = parts.length - 1; n >= 0; n--) {
      const part = parts[n];
      const inks = colours(palette, set ?? part.palette);
      for (let y = 0; y < part.h; y++) {
        for (let x = 0; x < part.w; x++) {
          const tile = Math.floor(y / 8) * (part.w / 8) + Math.floor(x / 8);
          const byte = tiles[data + part.tile * step + tile * 32 + (y % 8) * 4 + ((x % 8) >> 1)];
          const index = x & 1 ? byte >> 4 : byte & 15;
          if (!index) continue;
          const px = part.x - left + (part.flipX ? part.w - 1 - x : x);
          const py = part.y - top + (part.flipY ? part.h - 1 - y : y);
          rgba.set(inks.subarray(index * 4, index * 4 + 4), (py * width + px) * 4);
        }
      }
    }
    out.push({ picture: { width, height, rgba }, left, top });
  }
  return out;
}

function sequences(file: Uint8Array): ArtSequence[] {
  if (tag(file, 0x10) !== "KNBA") return [];
  const block = 0x18;
  const count = u16(file, block);
  const list = block + u32(file, block + 4);
  const refs = block + u32(file, block + 8);
  const data = block + u32(file, block + 12);
  const out: ArtSequence[] = [];
  for (let i = 0; i < count; i++) {
    const at = list + i * 16;
    const many = u16(file, at);
    const kind = u16(file, at + 4);
    const mode = u32(file, at + 8);
    const first = refs + u32(file, at + 12);
    const frames: ArtFrame[] = [];
    for (let n = 0; n < many; n++) {
      const where = data + u32(file, first + n * 8);
      const frame: ArtFrame = { cell: u16(file, where), ticks: Math.max(1, u16(file, first + n * 8 + 4)), turn: 0, scaleX: 1, scaleY: 1, x: 0, y: 0 };
      if (kind === 1) {
        frame.turn = (u16(file, where + 2) / 65536) * 2 * Math.PI;
        frame.scaleX = s32(file, where + 4) / 4096;
        frame.scaleY = s32(file, where + 8) / 4096;
        frame.x = s16(file, where + 12);
        frame.y = s16(file, where + 14);
      } else if (kind === 2) {
        frame.x = s16(file, where + 4);
        frame.y = s16(file, where + 6);
      }
      frames.push(frame);
    }
    out.push({ frames, loops: mode === 2 || mode === 4 });
  }
  return out;
}

/** Which frame of a sequence shows `ticks` game frames after it began, and whether a sequence that plays once has finished. */
export function frameAt(sequence: ArtSequence, ticks: number): { frame: ArtFrame; done: boolean } | null {
  if (!sequence.frames.length) return null;
  const total = sequence.frames.reduce((sum, frame) => sum + frame.ticks, 0);
  if (!sequence.loops && ticks >= total) return { frame: sequence.frames[sequence.frames.length - 1], done: true };
  let at = sequence.loops ? ticks % total : ticks;
  for (const frame of sequence.frames) {
    if (at < frame.ticks) return { frame, done: false };
    at -= frame.ticks;
  }
  return { frame: sequence.frames[sequence.frames.length - 1], done: true };
}

export interface MenuArt {
  /** The Start menu's icons: in colour (the chosen one) and in grey (the rest). */
  iconsColour: ArtSprite;
  iconsGrey: ArtSprite;
  cursor: ArtSprite;
  icons: Record<string, number>;
}

/** Each icon of the Start menu has three animations: still, the swell when the cursor arrives, and the wiggle after it. */
export const ICON_STILL = 0;
export const ICON_SWELL = 1;
export const ICON_WIGGLE = 2;

/** The menu's pictures from the game file, or null for a game that does not have them where the table says. */
export function loadMenuArt(rom: Uint8Array, spec: MenuArtSpec): MenuArt | null {
  const archive = findRomFile(rom, spec.narc);
  const members = archive ? narcMembers(archive) : [];
  const get = (place: number, magic: string) => (members[place] && tag(members[place], 0) === magic ? members[place] : null);
  const palette = get(spec.palette, "RLCN");
  const iconTiles = get(spec.iconTiles, "RGCN");
  const iconCells = get(spec.iconCells, "RECN");
  const iconAnimations = get(spec.iconAnimations, "RNAN");
  const cursorTiles = get(spec.cursorTiles, "RGCN");
  const cursorCells = get(spec.cursorCells, "RECN");
  const cursorAnimations = get(spec.cursorAnimations, "RNAN");
  if (!palette || !iconTiles || !iconCells || !iconAnimations || !cursorTiles || !cursorCells || !cursorAnimations) return null;
  const moves = sequences(iconAnimations);
  // The chosen icon and the cursor are in the second set of colours, the rest of the icons in the first, which is grey (start_menu.c: PALETTE_COLORED, PALETTE_GRAYSCALE; seen on the game).
  return {
    iconsColour: { cells: cells(iconTiles, iconCells, palette, 1), sequences: moves },
    iconsGrey: { cells: cells(iconTiles, iconCells, palette, 0), sequences: moves },
    cursor: { cells: cells(cursorTiles, cursorCells, palette, 1), sequences: sequences(cursorAnimations) },
    icons: spec.icons,
  };
}

/** A sprite's picture as the DS draws one frame of its animation: turned and stretched about the middle of its square box, each pixel of the box taking the nearest pixel of the picture,
 *  and nothing outside the box (the game gives these icons no bigger one). */
export function transformed(picture: Picture, frame: ArtFrame): Picture {
  const { width, height } = picture;
  if (!frame.turn && frame.scaleX === 1 && frame.scaleY === 1 && !frame.x && !frame.y) return picture;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const cos = Math.cos(-frame.turn);
  const sin = Math.sin(-frame.turn);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - cx - frame.x;
      const dy = y + 0.5 - cy - frame.y;
      const sx = Math.floor(cx + (dx * cos - dy * sin) / (frame.scaleX || 1));
      const sy = Math.floor(cy + (dx * sin + dy * cos) / (frame.scaleY || 1));
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
      rgba.set(picture.rgba.subarray((sy * width + sx) * 4, (sy * width + sx) * 4 + 4), (y * width + x) * 4);
    }
  }
  return { width, height, rgba };
}

/** What a menu of ours draws with: an entry's icon at this moment, and the cursor. */
export interface MenuPictures {
  /** The icon for a word, `ticks` of the game's frames after the cursor came to it (chosen) or whenever (not chosen: still and grey). `arrived`: the cursor moved to it, so it swells
   *  before it wiggles. Null for a word with no icon. */
  icon(word: string, chosen: boolean, ticks: number, arrived: boolean): CanvasImageSource | null;
  /** The orange outline, and where its top left goes from the middle of its row's icon. */
  cursor: { image: CanvasImageSource; dx: number; dy: number } | null;
}

/** The pictures ready to draw. `toImage` makes a picture drawable (a canvas in the worker); each is made once and kept. */
export function menuPictures(art: MenuArt, toImage: (picture: Picture) => CanvasImageSource): MenuPictures {
  const made = new Map<string, CanvasImageSource>();
  const image = (key: string, picture: () => Picture) => {
    let one = made.get(key);
    if (!one) made.set(key, (one = toImage(picture())));
    return one;
  };
  const icon = (word: string, chosen: boolean, ticks: number, arrived: boolean): CanvasImageSource | null => {
    // "TRADE !" is TRADE with a call for attention.
    const number = art.icons[word.replace(/ !$/, "")];
    if (number === undefined) return null;
    const sprite = chosen ? art.iconsColour : art.iconsGrey;
    let which = chosen ? ICON_WIGGLE : ICON_STILL;
    let at = ticks;
    if (chosen && arrived) {
      const swell = sprite.sequences[number * 3 + ICON_SWELL];
      const length = swell?.frames.reduce((sum, frame) => sum + frame.ticks, 0) ?? 0;
      if (ticks < length) which = ICON_SWELL;
      else at = ticks - length;
    }
    const sequence = sprite.sequences[number * 3 + which];
    const now = sequence && frameAt(sequence, chosen ? at : 0);
    const cell = now && sprite.cells[now.frame.cell];
    if (!now || !cell) return null;
    const { frame } = now;
    return image(`${chosen ? "c" : "g"}:${frame.cell}:${frame.turn}:${frame.scaleX}:${frame.scaleY}:${frame.x}:${frame.y}`, () => transformed(cell.picture, frame));
  };
  const outline = art.cursor.cells.find((cell) => cell) ?? null;
  return { icon, cursor: outline ? { image: image("cursor", () => outline.picture), dx: 30 + outline.left, dy: outline.top } : null };
}
