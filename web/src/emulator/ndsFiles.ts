// Reading files out of a Nintendo DS game file (the .nds the player chose, which the page already holds), and out of the archives (NARC) the games keep their data in.
// The same as tools/nds_rom.py, which reads them when the map is built. Nothing is kept: what is read is used for the picture on screen.

const u16 = (data: Uint8Array, at: number) => data[at] | (data[at + 1] << 8);
const u32 = (data: Uint8Array, at: number) => (data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)) >>> 0;
const ascii = (data: Uint8Array, at: number, length: number) => String.fromCharCode(...data.subarray(at, at + length));

/** A file of the game by its path ("data/mmodel/mmodel.narc"), or null if there is none (or the file is not a game). */
export function findRomFile(rom: Uint8Array, path: string): Uint8Array | null {
  if (rom.length < 0x50) return null;
  const names = u32(rom, 0x40);
  const table = u32(rom, 0x48);
  const parts = path.split("/");
  let directory = 0xf000;
  for (let level = 0; level < parts.length; level++) {
    const last = level === parts.length - 1;
    const entry = names + 8 * (directory & 0x0fff);
    if (entry + 8 > rom.length) return null;
    let at = names + u32(rom, entry);
    let fileId = u16(rom, entry + 4);
    let next = -1;
    for (;;) {
      if (at >= rom.length) return null;
      const length = rom[at++];
      if (!length) break;
      const size = length & 0x7f;
      const name = ascii(rom, at, size);
      at += size;
      if (length & 0x80) {
        const child = u16(rom, at);
        at += 2;
        if (!last && name === parts[level]) { next = child; break; }
      } else {
        if (last && name === parts[level]) {
          const start = u32(rom, table + 8 * fileId);
          const end = u32(rom, table + 8 * fileId + 4);
          return end > start && end <= rom.length ? rom.subarray(start, end) : null;
        }
        fileId++;
      }
    }
    if (last || next < 0) return null;
    directory = next;
  }
  return null;
}

/** The files inside a NARC archive, as views of it (empty if it is not one). */
export function narcMembers(blob: Uint8Array): Uint8Array[] {
  if (blob.length < 0x20 || ascii(blob, 0, 4) !== "NARC") return [];
  const at = u16(blob, 0x0c);
  const size = u32(blob, at + 4);
  const count = u32(blob, at + 8);
  const names = at + size;
  const base = names + u32(blob, names + 4) + 8;
  const out: Uint8Array[] = [];
  for (let i = 0; i < count; i++) {
    const start = u32(blob, at + 12 + 8 * i);
    const end = u32(blob, at + 12 + 8 * i + 4);
    if (base + end > blob.length || end < start) return out;
    out.push(blob.subarray(base + start, base + end));
  }
  return out;
}
