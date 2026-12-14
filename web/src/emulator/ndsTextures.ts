// The pictures in a DS model or texture file (BMD0 / BTX0): the TEX0 block holds each picture's size, how its pixels are stored, and the colours. Only what the overworld people
// need (pictures of 4, 16 or 256 colours with a see-through first colour), the same as the decoder tools/nds_models.py uses when the map is built.

const u16 = (data: Uint8Array, at: number) => data[at] | (data[at + 1] << 8);
const u32 = (data: Uint8Array, at: number) => (data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)) >>> 0;

export interface Picture {
  width: number;
  height: number;
  /** RGBA, row by row. */
  rgba: Uint8ClampedArray;
}

/** A named list as the DS's graphics files store them: the entries, and their names. */
function dictionary(data: Uint8Array, at: number): { names: string[]; entries: Uint8Array[] } {
  const count = data[at + 1];
  const info = at + 8 + 4 + 4 * count; // past the search tree
  const size = u16(data, info);
  const entries: Uint8Array[] = [];
  const names: string[] = [];
  const namesAt = info + 4 + size * count;
  for (let i = 0; i < count; i++) {
    entries.push(data.subarray(info + 4 + size * i, info + 4 + size * (i + 1)));
    const raw = data.subarray(namesAt + 16 * i, namesAt + 16 * (i + 1));
    const end = raw.indexOf(0);
    names.push(String.fromCharCode(...(end < 0 ? raw : raw.subarray(0, end))));
  }
  return { names, entries };
}

/** Where the TEX0 block starts, or -1. */
function texBlock(data: Uint8Array): number {
  if (data.length < 16) return -1;
  const count = u16(data, 14);
  for (let i = 0; i < count; i++) {
    const at = u32(data, 16 + 4 * i);
    if (at + 4 <= data.length && String.fromCharCode(data[at], data[at + 1], data[at + 2], data[at + 3]) === "TEX0") return at;
  }
  return -1;
}

export class Textures {
  readonly names: string[] = [];
  private readonly params = new Map<string, number>();
  private readonly palettes: number[] = [];
  private base = -1;
  private pixels = 0;
  private colours = 0;

  constructor(private readonly data: Uint8Array) {
    const base = texBlock(data);
    if (base < 0) return;
    try {
      const textures = dictionary(data, base + u16(data, base + 0x0e));
      textures.names.forEach((name, i) => { this.names.push(name); this.params.set(name, u32(textures.entries[i], 0)); });
      this.palettes = dictionary(data, base + u32(data, base + 0x34)).entries.map((entry) => u16(entry, 0) << 3);
      this.pixels = base + u32(data, base + 0x14);
      this.colours = base + u32(data, base + 0x38);
      this.base = base;
    } catch {
      this.names.length = 0;
      this.params.clear();
    }
  }

  /** The picture called `name`, in the first palette; null for one this file does not have or a way of storing pixels that is not used for people. */
  picture(name: string): Picture | null {
    const param = this.params.get(name);
    if (param === undefined || this.base < 0) return null;
    const width = 8 << ((param >>> 20) & 7);
    const height = 8 << ((param >>> 23) & 7);
    const kind = (param >>> 26) & 7;
    const clearFirst = ((param >>> 29) & 1) === 1;
    if (kind < 2 || kind > 4) return null;
    const bits = { 2: 2, 3: 4, 4: 8 }[kind] as number;
    const start = this.pixels + ((param & 0xffff) << 3);
    const count = width * height;
    if (start + (count * bits) / 8 > this.data.length) return null;
    const colours = this.colours + (this.palettes[0] ?? 0);
    const table = new Uint8ClampedArray(4 << bits);
    for (let i = 0; i < 1 << bits; i++) {
      const value = u16(this.data, colours + 2 * i);
      for (let channel = 0; channel < 3; channel++) table[4 * i + channel] = Math.floor((((value >> (5 * channel)) & 31) * 255) / 31);
      table[4 * i + 3] = 255;
    }
    if (clearFirst) table[3] = 0;
    const rgba = new Uint8ClampedArray(count * 4);
    const perByte = 8 / bits;
    const mask = (1 << bits) - 1;
    for (let p = 0; p < count; p++) {
      const byte = this.data[start + Math.floor(p / perByte)];
      const index = (byte >> (bits * (p % perByte))) & mask;
      rgba.set(table.subarray(4 * index, 4 * index + 4), 4 * p);
    }
    return { width, height, rgba };
  }
}
