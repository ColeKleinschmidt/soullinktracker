// The Pokémon icons the game shows in the party screen, read out of the game file the player is playing (docs/MULTIPLAYER_PLAN.md: the Pokémon that follow a player). Each is
// 32 by 32 pixels in two frames (the bounce), 16 colours, and which of the three palettes it uses is written in a table inside the game's program. Nothing of the game is kept or
// sent anywhere: the pictures live in this page for as long as the game is open.
import { findRomFile, narcMembers } from "./ndsFiles";
import type { Picture } from "./ndsTextures";

/** Where they are, from the reader table (tools/data/reader_<game>.json, block `icons`). */
export interface IconSpec {
  /** The archive of icons: a palette file, a few cell files, then one picture for each icon. */
  narc: string;
  /** The place in the archive of the first picture (icon 0). */
  first: number;
  /** How many icons there are (the palette table has one byte for each). */
  count: number;
  /** The first entries of the palette table as digits, to find it in the game's program (it is the same in every copy of the game). */
  paletteTable: string;
}

const u16 = (data: Uint8Array, at: number) => data[at] | (data[at + 1] << 8);
const u32 = (data: Uint8Array, at: number) => (data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)) >>> 0;
const tag = (data: Uint8Array, at: number) => String.fromCharCode(data[at], data[at + 1], data[at + 2], data[at + 3]);

export interface Icon {
  /** The two frames of the bounce. */
  frames: [Picture, Picture];
  /** Where the picture's art stands: the middle column of what is drawn, and the lowest row with something in it (to put the feet on the ground). */
  centre: number;
  bottom: number;
}

export interface Icons {
  /** The icon of a Pokémon by its national number, or null. */
  of(species: number): Icon | null;
}

function paletteTable(rom: Uint8Array, spec: IconSpec): Uint8Array | null {
  const start = u32(rom, 0x20);
  const size = u32(rom, 0x2c);
  if (start + size > rom.length) return null;
  const arm9 = rom.subarray(start, start + size);
  const wanted = Uint8Array.from(spec.paletteTable, (digit) => Number(digit));
  const limit = arm9.length - spec.count;
  search: for (let at = 0; at <= limit; at++) {
    if (arm9[at] !== wanted[0]) continue;
    for (let i = 1; i < wanted.length; i++) if (arm9[at + i] !== wanted[i]) continue search;
    return arm9.subarray(at, at + spec.count);
  }
  return null;
}

/** The icons of the game file, or null for a game that does not have them where the table says (another game, a hack). */
export function loadIcons(rom: Uint8Array, spec: IconSpec): Icons | null {
  const archive = findRomFile(rom, spec.narc);
  const members = archive ? narcMembers(archive) : [];
  const palette = members[0];
  if (!palette || palette.length < 0x28 + 512 || tag(palette, 0) !== "RLCN" || tag(palette, 0x10) !== "TTLP") return null;
  const table = paletteTable(rom, spec);
  if (!table) return null;
  const cache = new Map<number, Icon | null>();

  const decode = (species: number): Icon | null => {
    const member = members[spec.first + species];
    if (!member || member.length < 0x30 + 1024 || tag(member, 0) !== "RGCN" || tag(member, 0x10) !== "RAHC") return null;
    const set = table[species];
    const colours = new Uint8ClampedArray(16 * 4);
    for (let k = 0; k < 16; k++) {
      const value = u16(palette, 0x28 + 2 * (set * 16 + k));
      for (let channel = 0; channel < 3; channel++) colours[4 * k + channel] = Math.floor((((value >> (5 * channel)) & 31) * 255) / 31);
      colours[4 * k + 3] = k === 0 ? 0 : 255;
    }
    const frames: Picture[] = [];
    let bottom = 0;
    let left = 32;
    let right = 0;
    for (let frame = 0; frame < 2; frame++) {
      const rgba = new Uint8ClampedArray(32 * 32 * 4);
      for (let tile = 0; tile < 16; tile++) {
        const at = 0x30 + (frame * 16 + tile) * 32;
        const tx = (tile % 4) * 8;
        const ty = Math.floor(tile / 4) * 8;
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const byte = member[at + y * 4 + (x >> 1)];
            const index = x & 1 ? byte >> 4 : byte & 15;
            if (!index) continue;
            const to = ((ty + y) * 32 + tx + x) * 4;
            rgba.set(colours.subarray(index * 4, index * 4 + 4), to);
            bottom = Math.max(bottom, ty + y);
            left = Math.min(left, tx + x);
            right = Math.max(right, tx + x);
          }
        }
      }
      frames.push({ width: 32, height: 32, rgba });
    }
    return { frames: [frames[0], frames[1]], centre: left <= right ? Math.round((left + right) / 2) : 16, bottom };
  };

  return {
    of(species) {
      if (!Number.isInteger(species) || species < 1 || species >= spec.count) return null;
      if (!cache.has(species)) cache.set(species, decode(species));
      return cache.get(species) ?? null;
    },
  };
}
