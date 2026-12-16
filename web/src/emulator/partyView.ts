// Looking at the other player's party in the game's OWN screens (docs/MULTIPLAYER_PLAN.md, "The game's own screens"). The game's Pokémon menu and its summary pages read the party out
// of the player's save data in memory, so while they are up the other player's party is written there: what the player sees is then the game's own screen, to the pixel, with every
// page of the summary, because it is the game drawing it. What keeps this safe for the player's own game:
//   - the party is only written in the moments the player cannot act (the keys are the controller's: it opens the menu, moves to POKéMON, checks it is there, writes, presses A), and
//     put back (together with the bag, which the menus can change) when the menus close, or when anything goes wrong;
//   - the Save entry of the Start menu stops the field just as the Pokémon entry does, so the controller does not trust "the field stopped": it writes only after it has seen the cursor
//     on POKéMON, and takes the keys back from the player until it has seen the party screen (blue bottom screen) or given up and put everything back;
//   - while it is written nothing may read the party as the player's (the tracker's reader, the Pokémon that follows) or take a save state: `swapped` says so.
// The controller has no game inside it: the worker gives it the memory, the two flags of the field system, and the picture of the last frame.
import { BIT } from "./input";
import { PARTY_SIZE, emptyPartyMon, readBoxMon, readVitals, BOX_SIZE } from "./pokemonBytes";
import type { Layout, Ram } from "./tradeStorage";

/** What a party is on the line: the number of Pokémon (one byte), then that many 236-byte Pokémon as the game keeps them in memory. */
export const LOOK_MAX = 1 + 6 * PARTY_SIZE;

/** The party a player has, as it goes down the line (null while the game is writing it, or when it is empty or not believable). */
export function readOwnParty(ram: Ram, layout: Layout): Uint8Array | null {
  const header = ram.read(layout.partyHeader, 8);
  if (!header) return null;
  const capacity = (header[0] | (header[1] << 8) | (header[2] << 16) | (header[3] << 24)) >>> 0;
  const count = (header[4] | (header[5] << 8) | (header[6] << 16) | (header[7] << 24)) >>> 0;
  if (capacity !== layout.partySlots || count < 1 || count > layout.partySlots) return null;
  const slots = ram.read(layout.party, count * PARTY_SIZE);
  if (!slots) return null;
  const out = new Uint8Array(1 + slots.length);
  out[0] = count;
  out.set(slots, 1);
  return checkParty(out).ok ? out : null;
}

/** Whether `bytes` is a party that is safe to put in the game: whole, and every Pokémon in it valid (checksum, species, battle half), because the game's screens trust what they read. */
export function checkParty(bytes: Uint8Array): { ok: true; count: number } | { ok: false; why: string } {
  if (bytes.length < 1 + PARTY_SIZE) return { ok: false, why: "too short" };
  const count = bytes[0];
  if (count < 1 || count > 6) return { ok: false, why: "no Pokémon" };
  if (bytes.length !== 1 + count * PARTY_SIZE) return { ok: false, why: "wrong size" };
  for (let slot = 0; slot < count; slot++) {
    const raw = bytes.subarray(1 + slot * PARTY_SIZE, 1 + (slot + 1) * PARTY_SIZE);
    const mon = readBoxMon(raw.subarray(0, BOX_SIZE));
    if (mon.kind !== "mon") return { ok: false, why: mon.kind === "bad" ? mon.why : "empty slot" };
    if (!readVitals(raw)) return { ok: false, why: "battle half" };
  }
  return { ok: true, count };
}

// What the Start menu looks like, measured on the real game (the top screen is 256 wide): a panel at the right, a green band round it, rows 24 pixels tall from y 7, and an orange
// outline round the row the cursor is on. The panel is as tall as its entries are many (Pokédex, Pokémon, Bag, trainer card, Save, Options, Exit; no Pokédex before the player has it).
const MENU_COLUMN = 246;
const BAND = [165, 231, 222];
const EDGE = [49, 74, 99];
const near = (pixels: ArrayLike<number>, x: number, y: number, want: number[], slack = 6) => {
  const at = (y * 256 + x) * 4;
  return Math.abs(pixels[at] - want[0]) <= slack && Math.abs(pixels[at + 1] - want[1]) <= slack && Math.abs(pixels[at + 2] - want[2]) <= slack;
};
const ENTRIES_BELOW_POKEMON = 5;

/** How many entries the Start menu has and which one the cursor is on, from the top screen's pixels (256 by 192 RGBA at least); null when the menu is not there or cannot be read. */
export function readStartMenu(pixels: ArrayLike<number>): { rows: number; cursor: number } | null {
  let bottom = -1;
  for (let y = 40; y < 186; y++) {
    if (near(pixels, MENU_COLUMN, y, BAND) && near(pixels, MENU_COLUMN, y + 3, EDGE) && !near(pixels, MENU_COLUMN, y - 1, BAND)) { bottom = y; break; }
  }
  if (bottom < 0) return null;
  const rows = (bottom - 9) / 24;
  if (!Number.isInteger(rows) || rows < 3 || rows > 8) return null;
  let top = -1;
  for (let y = 0; y < 192 && top < 0; y++) {
    let orange = 0;
    for (let x = 150; x < 256; x++) {
      const at = (y * 256 + x) * 4;
      if (pixels[at] > 230 && pixels[at + 1] > 80 && pixels[at + 1] < 130 && pixels[at + 2] < 50) orange++;
    }
    if (orange >= 60) top = y;
  }
  if (top < 0) return null;
  const cursor = (top - 7) / 24;
  return Number.isInteger(cursor) && cursor >= 0 && cursor < rows ? { rows, cursor } : null;
}

/** Whether the bottom screen is blue (the party and summary screens' background; the field, the bag, the save screen and the Pokédex are not). */
export function bottomIsBlue(pixels: ArrayLike<number>): boolean {
  let blue = 0;
  let counted = 0;
  for (let y = 192 + 4; y < 384; y += 7) {
    for (let x = 4; x < 256; x += 7) {
      const at = (y * 256 + x) * 4;
      counted++;
      if (pixels[at + 2] > pixels[at] + 40) blue++;
    }
  }
  return counted > 0 && blue > counted * 0.5;
}

export interface LookHost {
  ram: Ram;
  layout: Layout;
  /** The bag, which the menus can change (an item given or taken): put back with the party. */
  bag: { address: number; length: number };
  /** The field system's task (0 when no menu or script is running) and whether its map is running (0 while a screen such as the party is up); null when it cannot be read. */
  flags(): { task: number; running: number } | null;
  /** The two screens of the last frame as the core drew it (256 wide, top screen first, RGBA), or null. */
  picture(): ArrayLike<number> | null;
}

export type LookPhase = "idle" | "open" | "menu" | "settle" | "aim" | "opening" | "viewing" | "unwinding";

export interface LookOutcome {
  ok: boolean;
  why: string;
}

/** What to do with the player's keys for one frame. */
export interface LookFrame {
  /** The buttons held this frame, when `control` is true. */
  keys: number;
  /** The controller has the keys: the player's are not given to the game. */
  control: boolean;
  /** The controller reads the picture this frame: it must be drawn. */
  picture: boolean;
}

const MENU_WAIT = 90;
const SETTLE = 40;
const AIM_WAIT = 150;
const APPEAR_WAIT = 600;
/** Frames the field has to be back before the menus are taken for closed (the screens of the chain pass the game to one another). */
const BACK_FOR = 6;

export class LookController {
  phase: LookPhase = "idle";
  private foreign: Uint8Array | null = null;
  private saved: { party: Uint8Array; bag: Uint8Array } | null = null;
  private plan: { keys: number; left: number }[] = [];
  private frames = 0;
  private presses = 0;
  private reading: { rows: number; cursor: number } | null = null;
  private stoppedSeen = false;
  private back = 0;
  private outcome: LookOutcome | null = null;
  private onDone: ((outcome: LookOutcome) => void) | null = null;

  constructor(private readonly host: LookHost) {}

  get active() {
    return this.phase !== "idle";
  }

  /** The other player's party is in the game's memory now (nothing may read it as the player's, or save a state). */
  get swapped() {
    return this.saved !== null;
  }

  /** Starts: the Start menu is opened, moved to POKéMON, and the party written just before it is chosen. `party` is a party as on the line. */
  begin(party: Uint8Array, done: (outcome: LookOutcome) => void): LookOutcome {
    if (this.active) return { ok: false, why: "Already looking." };
    const checked = checkParty(party);
    if (!checked.ok) return { ok: false, why: `That party cannot be shown (${checked.why}).` };
    const flags = this.host.flags();
    if (!flags || flags.task !== 0 || flags.running !== 1) return { ok: false, why: "Close the menu and stand in the game first." };
    this.foreign = party.slice();
    this.onDone = done;
    this.outcome = null;
    this.plan = [];
    this.frames = 0;
    this.presses = 0;
    this.reading = null;
    this.stoppedSeen = false;
    this.back = 0;
    this.phase = "open";
    return { ok: true, why: "" };
  }

  /** Puts everything back at once and stops (the page went, the player gave up). */
  abort(why = "Stopped."): void {
    if (!this.active) return;
    this.fail(why, false);
  }

  /** Forgets everything without writing (the whole game was replaced: a state loaded, another game started; what was saved belongs to a game that is gone). */
  forget(): void {
    this.saved = null;
    this.plan = [];
    this.foreign = null;
    this.phase = "idle";
    this.outcome = null;
    this.onDone = null;
  }

  /** Called before every frame the game is run: looks at what the last frame did, and says what to press for the next. */
  next(): LookFrame {
    if (this.phase === "idle") return { keys: 0, control: false, picture: false };
    this.frames++;
    if (this.plan.length === 0) this.decide();
    let keys = 0;
    const step = this.plan[0];
    if (step) {
      keys = step.keys;
      step.left -= 1;
      if (step.left <= 0) this.plan.shift();
    }
    // (Read again: the decision above may have moved it on.)
    const phase = this.phase as LookPhase;
    const handed = phase === "viewing" || phase === "idle";
    return { keys: handed ? 0 : keys, control: !handed, picture: phase === "aim" || phase === "opening" };
  }

  private tap(button: keyof typeof BIT, hold = 5, release = 10) {
    this.plan.push({ keys: 1 << BIT[button], left: hold }, { keys: 0, left: release });
  }

  private go(phase: LookPhase) {
    this.phase = phase;
    this.frames = 0;
  }

  private decide() {
    const flags = this.host.flags();
    switch (this.phase) {
      case "open":
        this.tap("x", 6, 2);
        this.go("menu");
        break;
      case "menu":
        if (flags && flags.task !== 0) this.go("settle");
        else if (this.frames > MENU_WAIT) this.fail("The menu did not open.", false);
        break;
      case "settle":
        if (this.frames >= SETTLE) {
          this.go("aim");
          this.reading = null;
        }
        break;
      case "aim": {
        const pixels = this.host.picture();
        const now = pixels ? readStartMenu(pixels) : null;
        if (!now) {
          this.reading = null;
          if (this.frames > AIM_WAIT) this.fail("The menu could not be read.", true);
          break;
        }
        // The same twice running (the cursor's outline can be in the middle of a blink).
        const same = this.reading && this.reading.rows === now.rows && this.reading.cursor === now.cursor;
        this.reading = now;
        if (!same) break;
        const target = now.rows - 1 - ENTRIES_BELOW_POKEMON;
        if (target < 0) return this.fail("There is no POKéMON entry in the menu.", true);
        if (now.cursor === target) return this.commit();
        if (this.presses >= 10) return this.fail("The cursor would not go to POKéMON.", true);
        this.presses += 1;
        this.reading = null;
        this.tap(now.cursor < target ? "down" : "up", 4, 16);
        break;
      }
      case "opening": {
        if (flags && flags.running === 0) this.stoppedSeen = true;
        const pixels = this.host.picture();
        if (this.stoppedSeen && pixels && bottomIsBlue(pixels)) {
          this.back = 0;
          this.go("viewing");
        } else if (this.frames > APPEAR_WAIT || (!this.stoppedSeen && this.frames > 240)) this.fail("The POKéMON screen did not open.", true);
        break;
      }
      case "viewing":
        if (flags && flags.running === 1) this.back += 1;
        else this.back = 0;
        if (this.back >= BACK_FOR) this.finish({ ok: true, why: "" });
        break;
      case "unwinding":
        if ((flags && flags.task === 0 && flags.running === 1) || this.frames > 240) this.finish(this.outcome ?? { ok: false, why: "Stopped." });
        else if (this.plan.length === 0) this.tap("b", 5, 25);
        break;
    }
  }

  /** The cursor is on POKéMON: the party is written (the player cannot act: the keys are ours), and A is pressed. */
  private commit() {
    const { ram, layout, bag } = this.host;
    const party = ram.read(layout.partyHeader, 8 + layout.partySlots * PARTY_SIZE);
    const items = ram.read(bag.address, bag.length);
    if (!party || !items || !this.foreign) return this.fail("The game's memory could not be read.", true);
    const count = this.foreign[0];
    const header = new Uint8Array(8);
    header.set([layout.partySlots & 255, 0, 0, 0, count, 0, 0, 0]);
    const slots = new Uint8Array(layout.partySlots * PARTY_SIZE);
    for (let slot = 0; slot < layout.partySlots; slot++) slots.set(slot < count ? this.foreign.subarray(1 + slot * PARTY_SIZE, 1 + (slot + 1) * PARTY_SIZE) : emptyPartyMon(), slot * PARTY_SIZE);
    this.saved = { party, bag: items };
    if (!ram.write(layout.partyHeader, header) || !ram.write(layout.party, slots)) return this.fail("The game's memory could not be written.", true);
    this.tap("a", 6, 0);
    this.go("opening");
  }

  /** The menus are closed: the player's own party and bag go back. */
  private finish(outcome: LookOutcome) {
    this.putBack();
    this.phase = "idle";
    this.plan = [];
    this.foreign = null;
    const done = this.onDone;
    this.onDone = null;
    this.outcome = null;
    done?.(outcome);
  }

  /** Something went wrong (or the player gave up): put back what was written and, if a menu is still open, close it (B), then say so. */
  private fail(why: string, close: boolean) {
    this.putBack();
    this.outcome = { ok: false, why };
    this.plan = [];
    const flags = this.host.flags();
    if (close && flags && flags.task !== 0) this.go("unwinding");
    else this.finish(this.outcome);
  }

  private putBack() {
    const saved = this.saved;
    if (!saved) return;
    const { ram, layout, bag } = this.host;
    ram.write(layout.partyHeader, saved.party);
    ram.write(bag.address, saved.bag);
    this.saved = null;
  }
}
