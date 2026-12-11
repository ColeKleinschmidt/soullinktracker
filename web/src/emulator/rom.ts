// What a DS game file says about itself: its header (the first 512 bytes). The ROM stays in the player's browser; nothing here sends it anywhere.

export interface RomInfo {
  /** The game's title as the header spells it ("POKEMON PL"). */
  title: string;
  /** The four-character game code ("CPUE": Platinum, United States). */
  code: string;
  size: number;
}

const ascii = (bytes: Uint8Array) => String.fromCharCode(...bytes);

/** The header's title and game code, or null if the file is not a DS game (too small, or a code that is not four letters and digits). */
export function describeRom(file: Uint8Array, size = file.length): RomInfo | null {
  if (file.length < 0x200 || size < 0x8000) return null;
  const code = ascii(file.subarray(0x0c, 0x10));
  if (!/^[A-Z0-9]{4}$/.test(code)) return null;
  const title = ascii(file.subarray(0, 12)).replace(/\0+$/, "").trim();
  return { title: /^[\x20-\x7e]*$/.test(title) ? title : code, code, size };
}

/** A size as a person reads it: "128 MB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1 << 20) return `${Math.round(bytes / (1 << 20))} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** What the emulator's error numbers mean for the player, in the game's plain voice. */
export function loadProblem(code: number): string {
  if (code === -1001) return "This copy of the game is still encrypted. Use a decrypted dump of the game.";
  return "The game couldn't be started. Check that it is a Nintendo DS game file.";
}
