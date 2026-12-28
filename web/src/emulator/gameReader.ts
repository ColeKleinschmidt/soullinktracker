// Reads the game's own memory for the tracker: the same fields, in the same text, as the Lua script (lua/soullink_reader.lua) and the helper (tools/helper/reader.py),
// so the server cannot tell where a snapshot came from. The emulator runs in this page's worker, so its memory is read between two frames: nothing can change under the
// reader, and none of the helper's care about torn reads is needed.
//
// Where things are comes from the tables in tools/data (reader_<game>.json), one per game, shared with the helper and the Lua check; tests/ and the golden test here
// keep this file and the Python reader in step.

import { findBasePointer } from "./findSave";
import type { MenuArtSpec } from "./menuArt";
import type { PersonalSpec } from "./partyForm";
import { BOX_SIZE, PARTY_SIZE, readBoxMon } from "./pokemonBytes";
import { parseBattle, type BattleSpec } from "./battleSpec";
import { parseFigure, type FigureSpec } from "./figureSpec";
import { parseLook, type LookSpec } from "./lookSpec";
import { parseUiStyle, type UiStyle } from "./uiStyle";
import type { SoundSpec } from "./sdat";
import type { SceneTable } from "./tradeScene";

export interface ReaderGame {
  code: string;
  name: string;
  ramStart: number;
  ramBytes: number;
  codeAddress: number;
  /** Where the pointer to the save data is, for the release the table is written for (`code`). */
  basePointer: number;
  /** The game codes of other releases whose data is laid out the same (other regions and languages). Their pointer is found by the save's structure (findSave.ts), not by an address. */
  regions: string[];
  saveFromPointer: number;
  /** Name: [offset from the start of the save data, length]. */
  fields: Record<string, [number, number]>;
  position: Record<string, number> | null;
  /** Where the camera is kept (offsets from the field system, then inside the camera), for drawing something over the game at a place of its world (see partner.ts). */
  overlay: Record<string, number> | null;
  /** Where the player's own overworld pictures are in the game file (playerSprites.ts), or null for a game with no table for them. */
  sprites: { narc: string; boy: string; girl: string } | null;
  /** Where the game's font is in the game file (gameFont.ts), or null for a game with no table for it. */
  font: { narc: string; member: number } | null;
  /** Where the party icons are in the game file (pokemonIcons.ts), or null for a game with no table for them. */
  icons: { narc: string; first: number; count: number; paletteTable: string } | null;
  /** What a trade writes and where (tradeStorage.ts); the field system offsets are inside the field system, the rest from the save. */
  trade: Record<string, number> | null;
  /** The map numbers that are parts of the open world (partner.ts `sameWorld`); none for a game whose table does not say, and then every change of map is taken for a door. */
  openWorld: number[];
  /** The programs the in-game features were checked on (rom.ts `programPrint`); they are off for any other file with this game code. */
  programs: string[];
  /** Where the species data is in the game file (partyForm.ts), for the battle half of a Pokémon taken out of a PC box; null for a game with no table for it. */
  personal: PersonalSpec | null;
  /** Which of the game's own screens is up and how to tell (see `GameReader.screen`); null for a game whose table does not say. */
  screens: Record<string, number> | null;
  /** The game's own trade animation and evolution (tradeScene.ts), and where its Pokédex is in the save; null for a game whose table does not say. */
  scene: (Omit<SceneTable, "fieldTask"> & { pokedex: number }) | null;
  /** What a battle with the partner needs (battleSpec.ts, battleScene.ts), or null for a game whose table does not say: battling is then off. */
  battle: BattleSpec | null;
  /** The Start menu's pictures (menuArt.ts), or null for a game with no table for them. */
  menuArt: MenuArtSpec | null;
  /** The game's own menu sounds (sdat.ts): the sound archive and which sequence each of our sounds is, or null for a game with no table for them. */
  sounds: SoundSpec | null;
  /** What the game's own screens look like and how its menus answer (lookSpec.ts), or null for a game whose table does not say: looking at the partner's party, the partner menu and saving through the menu are then off. */
  look: LookSpec | null;
  /** How a person is drawn in this game (figureSpec.ts), or null for a game whose table does not say: the partner and the following Pokémon are then not drawn. */
  figure: FigureSpec | null;
  /** How the game's own windows look (uiStyle.ts), or null for a game whose table does not say: our menus and plates are then not drawn. */
  uiStyle: UiStyle | null;
  /** Whether our own following Pokémon are drawn for this game (the table's `features.followers`, and it needs the `figure` block to draw them with); false for a game that has its own, or whose table does not say. */
  followers: boolean;
  /** Whether the player's own first Pokémon is drawn behind them too (the table's `features.own_follower`, true unless it says false): false for a game that has following Pokémon of its own, where only the other player's is drawn by us. */
  ownFollower: boolean;
}

/** Bytes at a DS address (0x02xxxxxx), or null if they are not readable. The bytes may be a view of the emulator's memory: copy what is kept. */
export type Peek = (address: number, length: number) => Uint8Array | null;

const hexNumber = (text: string) => Number.parseInt(text, 16);

/** A game from its table (`tools/data/reader_<game>.json`). */
export function parseGame(data: Record<string, unknown>): ReaderGame {
  const fields = data.fields as Record<string, [string, string]>;
  const position = data.position as Record<string, string> | undefined;
  const overlay = data.overlay as Record<string, string> | undefined;
  const trade = data.trade as Record<string, string> | undefined;
  const sprites = data.sprites as Record<string, string> | undefined;
  const icons = data.icons as Record<string, string> | undefined;
  const font = data.font as Record<string, string> | undefined;
  const openWorld = data.open_world as { maps?: number[] } | undefined;
  const scene = data.scene as Record<string, string> | undefined;
  const screens = data.screens as Record<string, string> | undefined;
  const personal = data.personal as { narc?: string; growth?: string; moves?: string; forms?: Record<string, [number, number]> } | undefined;
  const art = data.menu_art as Record<string, unknown> | undefined;
  const sounds = data.sounds as { archive?: string; sequences?: Record<string, string>; cry?: string; mute?: string[] } | undefined;
  const bytes = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
  return {
    code: data.game_code as string,
    name: data.name as string,
    ramStart: hexNumber(data.ram_start as string),
    ramBytes: hexNumber(data.ram_bytes as string),
    codeAddress: hexNumber(data.game_code_address as string),
    basePointer: hexNumber(data.base_pointer as string),
    regions: Array.isArray(data.regions) ? (data.regions as unknown[]).map(String) : [],
    saveFromPointer: hexNumber(data.save_from_pointer as string),
    fields: Object.fromEntries(Object.entries(fields).map(([name, [offset, length]]) => [name, [hexNumber(offset), hexNumber(length)]])),
    position: position ? Object.fromEntries(Object.entries(position).map(([name, value]) => [name, hexNumber(value)])) : null,
    overlay: overlay ? Object.fromEntries(Object.entries(overlay).map(([name, value]) => [name, hexNumber(value)])) : null,
    font: font && font.narc ? { narc: font.narc, member: Number(font.member ?? 0) } : null,
    icons: icons && icons.narc && icons.palette_table ? { narc: icons.narc, first: Number(icons.first), count: Number(icons.count), paletteTable: icons.palette_table } : null,
    sprites: sprites && sprites.narc && sprites.boy && sprites.girl ? { narc: sprites.narc, boy: sprites.boy, girl: sprites.girl } : null,
    trade: trade ? Object.fromEntries(Object.entries(trade).filter(([name]) => !name.startsWith("_")).map(([name, value]) => [name, hexNumber(value)])) : null,
    openWorld: openWorld?.maps ?? [],
    programs: Object.keys((data.programs as { checked?: Record<string, string> } | undefined)?.checked ?? {}),
    menuArt: art ? {
      narc: String(art.narc), palette: Number(art.palette), iconTiles: Number(art.icon_tiles), iconCells: Number(art.icon_cells), iconAnimations: Number(art.icon_animations),
      cursorTiles: Number(art.cursor_tiles), cursorCells: Number(art.cursor_cells), cursorAnimations: Number(art.cursor_animations), icons: (art.icons ?? {}) as Record<string, number>,
    } : null,
    sounds: sounds && sounds.archive && sounds.sequences ? { archive: sounds.archive, sequences: sounds.sequences, ...(typeof sounds.cry === "string" ? { cry: sounds.cry } : {}), ...(Array.isArray(sounds.mute) ? { mute: sounds.mute } : {}) } : null,
    look: parseLook(data.look),
    battle: parseBattle(data.battle),
    uiStyle: parseUiStyle(data.ui),
    figure: parseFigure(data.figure),
    followers: (data.features as { followers?: unknown } | undefined)?.followers === true && parseFigure(data.figure) !== null,
    ownFollower: (data.features as { own_follower?: unknown } | undefined)?.own_follower !== false,
    screens: screens ? Object.fromEntries(Object.entries(screens).filter(([name]) => !name.startsWith("_")).map(([name, value]) => [name, hexNumber(value)])) : null,
    personal: personal && personal.narc && personal.growth ? { narc: personal.narc, growth: personal.growth, moves: personal.moves, forms: personal.forms ?? {} } : null,
    scene: scene ? {
      npcTask: hexNumber(scene.npc_trade_task), npcSignature: bytes(scene.npc_trade_signature),
      wirelessTask: hexNumber(scene.union_trade_task), wirelessSignature: bytes(scene.union_trade_signature),
      scratch: hexNumber(scene.scratch), saveData: hexNumber(scene.field_save_data), savePages: hexNumber(scene.save_page_table), savePagesBase: hexNumber(scene.save_pages_base),
      optionsPage: hexNumber(scene.options_page), pokedex: hexNumber(scene.pokedex),
    } : null,
  };
}

/** The table for a game code: the one it is written for, or one that lists the code among its `regions`. */
export const findGame = (games: readonly ReaderGame[], code: string | null | undefined): ReaderGame | null =>
  games.find((one) => one.code === code || (!!code && one.regions.includes(code))) ?? null;

/** A screen of the game's own that is up (`GameReader.screen`). */
export type GameScreen = { kind: "party" } | { kind: "summary"; type: number; count: number; index: number; page: number; pid: number | null; key: string | null };

export const SNAPSHOT_FORMAT = 1;
/** Looking for the save's pointer (another release than the table's) is not tried more often than this. */
const SCAN_EVERY_MS = 3000;
/** The PC (73 KB of the 150) is read afresh only this often while nothing in the party changes. */
const PC_EVERY_SNAPSHOTS = 3;
/** Every DS game keeps a copy of its header here, so the game code can be read before anything is known about the game. */
export const HEADER_CODE_ADDRESS = 0x023ffe0c;

export function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
  return out;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** The four letters of a game code, anything else as a question mark (as the script writes it, so the JSON stays valid). */
const printableCode = (raw: Uint8Array) => Array.from(raw, (b) => (b < 128 && /[A-Za-z0-9]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : "?")).join("");

export interface Reading {
  /** "ok", "wrong_game" (a game the tracker has no table for) or "no_save" (a title screen). */
  state: string;
  /** The snapshot as the server takes it. */
  text: string;
  code: string;
}

export class GameReader {
  private sequence = 0;
  private pcCopy: string | null = null;
  private pcPointer: number | null = null;
  private pcParty: Uint8Array | null = null;
  private pcAge = 0;
  /** For a release the table lists as a region: where its pointer to the save data was found, by game code. */
  private readonly found = new Map<string, number>();
  private scannedAt = -Infinity;

  constructor(private readonly peek: Peek, private readonly games: readonly ReaderGame[], private readonly now: () => number = Date.now) {}

  /** The game the memory holds, by the code in its header, or null for one the tracker has no table for. */
  game(): ReaderGame | null {
    const raw = this.peek(HEADER_CODE_ADDRESS, 4);
    return raw ? findGame(this.games, printableCode(raw)) : null;
  }

  /** The address of the pointer to the save data: the table's for the release it is written for; for another release (its `regions`) found by the save's structure, once a save is
   *  loaded, and kept. Null while it cannot be found. */
  private basePointerOf(game: ReaderGame): number | null {
    const code = this.code();
    if (code === null || code === game.code) return game.basePointer;
    const known = this.found.get(code);
    if (known !== undefined) return known;
    if (this.now() - this.scannedAt < SCAN_EVERY_MS) return null;
    this.scannedAt = this.now();
    const at = findBasePointer(this.peek, game);
    if (at !== null) this.found.set(code, at);
    return at;
  }

  /** What the save pointer holds, or null when it cannot be found or read. */
  private savePointer(game: ReaderGame): number | null {
    const where = this.basePointerOf(game);
    return where === null ? null : this.dword(game, where);
  }

  /** The game code in the header ("????" before the game has started). */
  code(): string | null {
    const raw = this.peek(HEADER_CODE_ADDRESS, 4);
    return raw ? printableCode(raw) : null;
  }

  private ds(game: ReaderGame, address: number, length: number): Uint8Array | null {
    const offset = address - game.ramStart;
    if (offset < 0 || offset > game.ramBytes - length) return null;
    return this.peek(address, length);
  }

  private dword(game: ReaderGame, address: number): number | null {
    const raw = this.ds(game, address, 4);
    return raw ? (raw[0] | (raw[1] << 8) | (raw[2] << 16) | (raw[3] << 24)) >>> 0 : null;
  }

  private pointerOk(game: ReaderGame, value: number | null): value is number {
    return value !== null && value >= game.ramStart && value < game.ramStart + game.ramBytes;
  }

  /** Where the save data starts in memory, or null while none is loaded (a title screen). */
  private saveAddress(game: ReaderGame): { pointer: number; save: number } | null {
    const pointer = this.savePointer(game);
    const [pcOffset, pcBytes] = game.fields.pc;
    if (pointer === null || !(pointer >= game.ramStart && pointer < game.ramStart + game.ramBytes - (game.saveFromPointer + pcOffset + pcBytes))) return this.lost(game);
    const save = pointer + game.saveFromPointer;
    const header = this.ds(game, save + game.fields.party_header[0], 4);
    return header && (header[0] | (header[1] << 8) | (header[2] << 16) | (header[3] << 24)) === 6 ? { pointer, save } : this.lost(game);
  }

  /** No save at the pointer: a title screen, or (for a release found by structure) a pointer that was not the right one, which is looked for again. Always null. */
  private lost(game: ReaderGame): null {
    const code = this.code();
    if (code !== null && code !== game.code) this.found.delete(code);
    return null;
  }

  /** One reading of the game, as the script would write it; null before there is a game in memory to name. */
  snapshot(): Reading | null {
    const game = this.game();
    const code = this.code();
    if (code === null) return null;
    this.sequence += 1;
    const header = { format: SNAPSHOT_FORMAT, sequence: this.sequence, game_code: code };
    if (!game) return { state: "wrong_game", text: JSON.stringify({ ...header, state: "wrong_game" }), code };
    const at = this.saveAddress(game);
    if (!at) return { state: "no_save", text: JSON.stringify({ ...header, state: "no_save" }), code };

    const parts: Record<string, Uint8Array> = {};
    for (const name of ["trainer", "party_header", "flags", "party", "rival", "location", "bag", "vars"]) {
      if (!(name in game.fields)) continue;
      const [offset, length] = game.fields[name];
      const data = this.ds(game, at.save + offset, length);
      if (!data) return null;
      parts[name] = data.slice();
    }
    const pc = this.pc(game, at, parts.party);
    if (pc === null) return null;
    const body: Record<string, unknown> = {
      ...header, state: "ok", trainer: toHex(parts.trainer), party_header: toHex(parts.party_header), trainer_flags: toHex(parts.flags), party: toHex(parts.party),
    };
    if (parts.rival) body.rival = toHex(parts.rival);
    if (parts.location) body.location = toHex(parts.location);
    if (parts.bag) body.bag = toHex(parts.bag);
    if (parts.vars) body.vars = toHex(parts.vars);
    body.pc = pc;
    return { state: "ok", text: JSON.stringify(body), code };
  }

  /** The PC as hex: the last full copy while nothing in the party has changed and it is recent, else a fresh read. */
  private pc(game: ReaderGame, at: { pointer: number; save: number }, party: Uint8Array): string | null {
    if (this.pcCopy !== null && this.pcPointer === at.pointer && this.pcParty && sameBytes(this.pcParty, party) && this.pcAge < PC_EVERY_SNAPSHOTS) {
      this.pcAge += 1;
      return this.pcCopy;
    }
    const [offset, length] = game.fields.pc;
    const data = this.ds(game, at.save + offset, length);
    if (!data) {
      this.pcCopy = null;
      return null;
    }
    this.pcCopy = toHex(data);
    this.pcPointer = at.pointer;
    this.pcParty = party;
    this.pcAge = 1;
    return this.pcCopy;
  }

  /** Where the save data starts in memory (what the reader table's offsets count from), or null on a title screen or for a game with no table. */
  saveBase(): { game: ReaderGame; save: number } | null {
    const game = this.game();
    const at = game ? this.saveAddress(game) : null;
    return game && at ? { game, save: at.save } : null;
  }

  /** Whether the player stands in the overworld with nothing open: no menu, no talk or script, no battle or other screen. The field system keeps its running task in one place, and it
   *  is empty exactly then (checked on the real game: empty while idle and walking, set while the menu is open, and the field map is not running while a screen such as the party
   *  is up). A trade writes the party and the boxes, which the menus hold copies of, so it waits for this. */
  fieldIdle(): boolean {
    const game = this.game();
    const trade = game?.trade;
    const spec = game?.position;
    if (!game || !trade || !spec || !("field_task" in trade)) return false;
    const savePointer = this.savePointer(game);
    if (!this.pointerOk(game, savePointer)) return false;
    const fieldSystem = this.dword(game, savePointer + spec.field_system);
    if (!this.pointerOk(game, fieldSystem)) return false;
    return this.dword(game, fieldSystem + trade.field_task) === 0 && this.dword(game, fieldSystem + trade.field_running_map) === 1;
  }

  /** Which of the game's own screens is up, or null for none we know (the field, a menu of the field's own, a screen of a kind not listed, or no table): the party screen, or the
   *  summary with where it is (which Pokémon of the party it shows, how many there are, the page), and the identity of the Pokémon (`pid` and the tracker's `key` of the one shown,
   *  with `type` the kind of list it is in: 1 is the party). A few words read, so it is cheap, and never at every frame (the worker asks on a timer). */
  screen(): GameScreen | null {
    const game = this.game();
    const spec = game?.screens;
    const position = game?.position;
    if (!game || !spec || !position) return null;
    const savePointer = this.savePointer(game);
    if (!this.pointerOk(game, savePointer)) return null;
    const field = this.dword(game, savePointer + position.field_system);
    if (!this.pointerOk(game, field)) return null;
    const manager = this.dword(game, field + spec.field_process_manager);
    if (!this.pointerOk(game, manager)) return null;
    let app = this.dword(game, manager + spec.manager_child);
    // The screen the player is in is the innermost application.
    for (let depth = 0; depth < 4 && this.pointerOk(game, app); depth++) {
      const inner = this.dword(game, app + spec.app_child);
      if (!this.pointerOk(game, inner)) break;
      app = inner;
    }
    if (!this.pointerOk(game, app)) return null;
    const main = this.dword(game, app + spec.app_main);
    if (main === spec.party_main) return { kind: "party" };
    if (main !== spec.summary_main) return null;
    const args = this.dword(game, app + spec.app_args);
    const data = this.dword(game, app + spec.app_data);
    if (!this.pointerOk(game, args) || !this.pointerOk(game, data)) return null;
    const list = this.dword(game, args + spec.summary_args_mons);
    const meta = this.ds(game, args + spec.summary_args_type, 4);
    const page = this.ds(game, data + spec.summary_page, 1);
    if (!this.pointerOk(game, list) || !meta || !page) return null;
    const type = meta[0];
    const count = meta[2];
    const index = meta[3];
    // The party is the game's party record (room for six and how many there are, then the Pokémon, whole, 236 bytes each); any other kind of list is not read.
    let pid: number | null = null;
    let key: string | null = null;
    if (type === 1 && index < count && index < (game.trade?.party_slots ?? 6)) {
      const at = list + spec.summary_first_mon + index * PARTY_SIZE;
      pid = this.dword(game, at);
      const raw = this.ds(game, at, BOX_SIZE);
      const read = raw ? readBoxMon(raw.slice()) : null;
      if (read?.kind === "mon") key = read.mon.key;
    }
    return { kind: "summary", type, count, index, page: page[0], pid, key };
  }

  /** Where the player is right now, as the script writes it ({"map":..,"x":..,"z":..,"facing":..}), or null while it cannot be read (a title screen, a battle being set
   *  up): a handful of reads following the game's own pointers from the save to the player's map object. */
  position(): string | null {
    const here = this.where();
    return here ? `{"map":${here.map},"x":${here.x},"z":${here.z},"facing":${here.facing}}` : null;
  }

  /** The same as `position`, as numbers (read often: the live line sends it each time the player takes a step). */
  where(): { map: number; x: number; z: number; facing: number; state?: number } | null {
    const game = this.game();
    const spec = game?.position;
    if (!game || !spec) return null;
    const savePointer = this.savePointer(game);
    if (!this.pointerOk(game, savePointer)) return null;
    const fieldSystem = this.dword(game, savePointer + spec.field_system);
    if (!this.pointerOk(game, fieldSystem)) return null;
    const avatar = this.dword(game, fieldSystem + spec.avatar);
    if (!this.pointerOk(game, avatar)) return null;
    const mapObject = this.dword(game, avatar + spec.map_object);
    const location = this.dword(game, fieldSystem + spec.location);
    if (!this.pointerOk(game, mapObject) || !this.pointerOk(game, location)) return null;
    const numbers = [this.dword(game, location), this.dword(game, mapObject + spec.x), this.dword(game, mapObject + spec.z), this.dword(game, mapObject + spec.facing)];
    if (numbers.includes(null)) return null;
    const [map, x, z, facing] = numbers as number[];
    // What the player is doing (walking, on the bike, surfing...), where the table says it is kept.
    const state = game.overlay?.avatar_state === undefined ? null : this.dword(game, avatar + game.overlay.avatar_state);
    return state === null ? { map, x, z, facing } : { map, x, z, facing, state };
  }
}
