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

/** What decides where everything is in a game's memory: the code of its two processors, its tables of overlays and every overlay, as one run of bytes. Two files with the same program
 *  keep the same things in the same places whatever their data says (new words, trainers or maps, a trimmed dump); a hack that changes the program does not. Null if the file is cut
 *  short. */
export function programBytes(rom: Uint8Array): Uint8Array | null {
  if (rom.length < 0x200) return null;
  const view = new DataView(rom.buffer, rom.byteOffset, rom.byteLength);
  const word = (at: number) => view.getUint32(at, true);
  const parts: Uint8Array[] = [];
  const take = (at: number, length: number) => {
    if (at + length > rom.length) return false;
    parts.push(rom.subarray(at, at + length));
    return true;
  };
  if (!take(word(0x20), word(0x2c)) || !take(word(0x30), word(0x3c))) return null;
  // Each processor's table of overlays (32 bytes an overlay, the number of its file at 24), then those files, found in the file table.
  const files = word(0x48);
  for (const [at, length] of [[word(0x50), word(0x54)], [word(0x58), word(0x5c)]]) {
    if (!take(at, length)) return null;
    for (let entry = at; entry + 32 <= at + length; entry += 32) {
      const file = files + 8 * word(entry + 24);
      if (file + 8 > rom.length) return null;
      const start = word(file);
      const end = word(file + 4);
      if (end < start || !take(start, end - start)) return null;
    }
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((at, part) => { out.set(part, at); return at + part.length; }, 0);
  return out;
}

/** The program's SHA-1 as hex: what a reader table lists for the files the in-game features were checked on (`tools/rom_probe.py ROM program` says the same). Null if it cannot be
 *  made (a file cut short, or a page the browser gives no hashing to). */
export async function programPrint(rom: Uint8Array): Promise<string | null> {
  const bytes = programBytes(rom);
  if (!bytes || !globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-1", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The games' own names, by the first three letters of the code in their header (the fourth is the language). */
const GAME_NAMES: Record<string, string> = {
  CPU: "Pokémon Platinum Version", IPK: "Pokémon HeartGold Version", IPG: "Pokémon SoulSilver Version", ADA: "Pokémon Diamond Version", APA: "Pokémon Pearl Version",
  IRB: "Pokémon Black Version", IRA: "Pokémon White Version", IRE: "Pokémon Black Version 2", IRD: "Pokémon White Version 2",
};

/** What the games' own headers say as their title (the same code prefix as above). A file whose header says something else is a hack that named itself. */
const STOCK_TITLES: Record<string, string> = {
  CPU: "POKEMON PL", IPK: "POKEMON HG", IPG: "POKEMON SS", ADA: "POKEMON D", APA: "POKEMON P",
  IRB: "POKEMON B", IRA: "POKEMON W", IRE: "POKEMON B2", IRD: "POKEMON W2",
};

/** A header's capitals as a name: "POKEMON RENEG" becomes "Pokémon Reneg". */
const tidyTitle = (title: string) => title.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase()).replace(/^Pokemon\b/, "Pokémon");

/** A game file's name as a title: "Pokemon - Renegade Platinum.nds" is "Pokémon Renegade Platinum" (no extension, no dump number in front, no (USA) or [!] tags). */
export function tidyFileName(name: string): string {
  return name
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/_+/g, " ")
    .replace(/^\s*\d+\s*-\s*/, "")
    .replace(/\s*[([][^)\]]*[)\]]/g, "")
    .replace(/^pokemon\s*-\s*/i, "Pokémon ")
    .replace(/^pokemon\b/i, "Pokémon")
    .replace(/\s+/g, " ")
    .trim();
}

/** What to call a game file. A header title that is not the game's own is a hack naming itself: that title. A game the tracker knows whose program is not one it checked (`custom`: a
 *  hack that keeps the game's header, as Renegade Platinum does, or another version) is called what its file is called, when that says something. Otherwise the game's own name
 *  ("Pokémon Platinum Version"), and a file that is none of the DS Pokémon games keeps its header's title ("POKEMON PL" is a header's spelling, not a name). */
export function gameName(game: { code: string; title: string; fileName?: string; custom?: boolean }): string {
  const key = game.code.slice(0, 3);
  const official = GAME_NAMES[key];
  if (!official) return game.title;
  if (STOCK_TITLES[key] && game.title && game.title.trim().toUpperCase() !== STOCK_TITLES[key]) return tidyTitle(game.title.trim());
  if (game.custom && game.fileName) {
    const named = tidyFileName(game.fileName);
    if (named.length >= 6) return named;
  }
  return official;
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
