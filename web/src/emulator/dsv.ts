// A game's save as DeSmuME keeps it: the raw save (a .sav, what the cartridge holds) followed by a 122-byte footer that says what kind of memory it is. The emulator
// core reads only that form: a bare .sav is taken for an empty save. A player brings either; these turn one into the other.

const FOOTER_TEXT = "|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:";
const COOKIE = "|-DESMUME SAVE-|";
const text = (value: string) => Uint8Array.from(value, (c) => c.charCodeAt(0));
export const FOOTER_SIZE = FOOTER_TEXT.length + 6 * 4 + COOKIE.length; // 122

/** The backup memory kinds DeSmuME knows, by the size of the save: its number in DeSmuME's table (EEPROM 4 kbit is 1, FLASH 4 Mbit is 6 and so on) and how many
 *  bytes an address takes. */
const KINDS = new Map<number, [type: number, addressBytes: number]>([
  [512, [1, 1]], [8 * 1024, [2, 2]], [64 * 1024, [3, 2]], [32 * 1024, [4, 2]], [256 * 1024, [5, 3]], [512 * 1024, [6, 3]], [1024 * 1024, [7, 3]],
  [2 * 1024 * 1024, [8, 3]], [4 * 1024 * 1024, [9, 3]], [8 * 1024 * 1024, [10, 3]], [16 * 1024 * 1024, [11, 3]], [32 * 1024 * 1024, [12, 3]], [64 * 1024 * 1024, [13, 3]],
]);

/** Whether the bytes end in DeSmuME's footer. */
export function hasFooter(bytes: Uint8Array): boolean {
  if (bytes.length < FOOTER_SIZE) return false;
  const cookie = text(COOKIE);
  return cookie.every((byte, i) => bytes[bytes.length - cookie.length + i] === byte);
}

/** The raw save: the bytes without the footer, if they have one. */
export function toRaw(bytes: Uint8Array): Uint8Array {
  return hasFooter(bytes) ? bytes.slice(0, bytes.length - FOOTER_SIZE) : bytes;
}

/** The save in DeSmuME's form, from a raw one or one that has the footer already. Null if the size is not one a DS cartridge's memory has. */
export function toDsv(bytes: Uint8Array): Uint8Array | null {
  if (hasFooter(bytes)) return bytes;
  const kind = KINDS.get(bytes.length);
  if (!kind) return null;
  const out = new Uint8Array(bytes.length + FOOTER_SIZE);
  out.set(bytes, 0);
  out.set(text(FOOTER_TEXT), bytes.length);
  const view = new DataView(out.buffer);
  const at = bytes.length + FOOTER_TEXT.length;
  // What was written, what it is padded to, the kind, the address size, the memory size, the version.
  [bytes.length, bytes.length, kind[0], kind[1], bytes.length, 0].forEach((value, i) => view.setUint32(at + i * 4, value, true));
  out.set(text(COOKIE), at + 24);
  return out;
}

/** Whether a file's size is one a save can have, with or without the footer. */
export const looksLikeSave = (bytes: Uint8Array) => KINDS.has(toRaw(bytes).length);

/** Whether a save holds nothing: every byte of the raw save is 0xFF (a game's memory as it starts, before anything is saved). */
export const isBlank = (bytes: Uint8Array) => toRaw(bytes).every((byte) => byte === 0xff);
