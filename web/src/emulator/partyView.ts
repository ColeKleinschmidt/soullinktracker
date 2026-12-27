// Looking at the other player's party in the game's OWN screens (docs/MULTIPLAYER_PLAN.md, "The game's own screens"). The game's Pokémon menu and its summary pages read the party out
// of the player's save data in memory, so while they are up the other player's party is written there: what the player sees is then the game's own screen, to the pixel, with every
// page of the summary, because it is the game drawing it. What keeps this safe for the player's own game:
//   - the party is only written in the moments the player cannot act (the keys are the controller's: it opens the menu, moves to POKéMON, checks it is there, writes, presses A), and
//     put back (together with the bag, which the menus can change) when the menus close, or when anything goes wrong;
//   - the Save entry of the Start menu stops the field just as the Pokémon entry does, so the controller does not trust "the field stopped": it writes only after it has seen the cursor
//     on POKéMON, and takes the keys back from the player until it has seen the party screen (blue bottom screen) or given up and put everything back;
//   - while it is written nothing may read the party as the player's (the tracker's reader, the Pokémon that follows) or take a save state: `swapped` says so.
// What the player sees is only the game's own party and summary screens: the menus on the way there and back are driven behind a curtain (`hides`), and nothing in them can be changed:
// A on a Pokémon goes straight to its summary (the submenu with SWITCH, ITEM and the field moves is answered before it is shown; SUMMARY is its first entry for every Pokémon), and A is
// not passed on while the summary is in the mode that reorders moves.
// The controller has no game inside it: the worker gives it the memory, the two flags of the field system, and the picture of the last frame.
import { BIT } from "./input";
import { PARTY_SIZE, emptyPartyMon, readBoxMon, readVitals, BOX_SIZE } from "./pokemonBytes";
import type { LookSpec } from "./lookSpec";
import type { Rgb } from "./specParse";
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

// What the game's screens look like is the table's `look` block (lookSpec.ts), measured on the real game's screens: the Start menu is a panel at the right with a green band round it and
// rows of a fixed height, an orange outline round the row the cursor is on, and as tall as its entries are many (Platinum: Pokédex, Pokémon, Bag, trainer card, Save, Options, Exit; no
// Pokédex before the player has it). Nothing about one game's screens is in this file: every number comes in with the spec.
const near = (pixels: ArrayLike<number>, x: number, y: number, want: Rgb, slack: number) => {
  const at = (y * 256 + x) * 4;
  return Math.abs(pixels[at] - want[0]) <= slack && Math.abs(pixels[at + 1] - want[1]) <= slack && Math.abs(pixels[at + 2] - want[2]) <= slack;
};

/** Whether the pixel at `at` (an index into the picture) is of the cursor's orange outline. */
const outlined = (pixels: ArrayLike<number>, at: number, outline: LookSpec["outline"]) =>
  pixels[at] > outline.redOver && pixels[at + 1] > outline.greenOver && pixels[at + 1] < outline.greenUnder && pixels[at + 2] < outline.blueUnder;

/** How many entries the Start menu has and which one the cursor is on, from the top screen's pixels (256 by 192 RGBA at least); null when the menu is not there or cannot be read. */
export function readStartMenu(pixels: ArrayLike<number>, look: LookSpec): { rows: number; cursor: number } | null {
  const menu = look.startMenu;
  const same = (y: number, want: Rgb) => near(pixels, menu.column, y, want, look.slack);
  let bottom = -1;
  for (let y = menu.scanFrom; y < menu.scanTo; y++) {
    if (same(y, menu.band) && same(y + menu.edgeBelow, menu.edge) && !same(y - 1, menu.band)) { bottom = y; break; }
  }
  if (bottom < 0) return null;
  const rows = (bottom - menu.bottomPad) / menu.rowHeight;
  if (!Number.isInteger(rows) || rows < menu.minRows || rows > menu.maxRows) return null;
  let top = -1;
  for (let y = 0; y < 192 && top < 0; y++) {
    let orange = 0;
    for (let x = menu.outlineFrom; x < menu.outlineTo; x++) if (outlined(pixels, (y * 256 + x) * 4, look.outline)) orange++;
    if (orange >= look.outline.count) top = y;
  }
  if (top < 0) return null;
  const cursor = (top - menu.firstRowTop) / menu.rowHeight;
  return Number.isInteger(cursor) && cursor >= 0 && cursor < rows ? { rows, cursor } : null;
}

/** The party screen's submenu ("Do what with ...?"): its frame down both sides at a height every size of it reaches, and the brown edge of its dialog box. */
export function submenuOpen(pixels: ArrayLike<number>, look: LookSpec): boolean {
  const sub = look.submenu;
  return near(pixels, sub.left[0], sub.left[1], sub.frame, look.slack) && near(pixels, sub.right[0], sub.right[1], sub.frame, look.slack) && near(pixels, sub.dialogAt[0], sub.dialogAt[1], sub.dialog, look.slack);
}
/** The submenu's list is on the screen, though its dialog box ("Do what with ...?") may not be yet (it is drawn two frames later): enough to keep the picture from the player, which
 *  `submenuOpen` (the whole of it, to answer it) is not: those two frames were seen. */
export function submenuShowing(pixels: ArrayLike<number>, look: LookSpec): boolean {
  const sub = look.submenu;
  return near(pixels, sub.left[0], sub.left[1], sub.frame, look.slack) && near(pixels, sub.right[0], sub.right[1], sub.frame, look.slack);
}

/** Whether the summary is in the mode where A on a move picks it up to put it elsewhere (its header says "A SWITCH"). */
export function switchingMoves(pixels: ArrayLike<number>, look: LookSpec): boolean {
  const { ink, white, inkAt, whiteAt } = look.switching;
  return inkAt.every(([x, y]) => near(pixels, x, y, ink, look.slack)) && whiteAt.every(([x, y]) => near(pixels, x, y, white, look.slack));
}

/** Whether the party list is up: CANCEL's blue (lighter with the cursor on it) is where it is. */
export function partyListShowing(pixels: ArrayLike<number>, look: LookSpec): boolean {
  const list = look.partyList;
  return near(pixels, list.cancelAt[0], list.cancelAt[1], list.cancel, look.slack) || near(pixels, list.cancelAt[0], list.cancelAt[1], list.cancelChosen, look.slack);
}

/** Which party place the cursor is on in the party list, or "cancel"; null when this is not the list (or it cannot be told). */
export function partyCursor(pixels: ArrayLike<number>, look: LookSpec): number | "cancel" | null {
  if (!partyListShowing(pixels, look)) return null;
  const list = look.partyList;
  if (near(pixels, list.cancelAt[0], list.cancelAt[1], list.cancelChosen, look.slack)) return "cancel";
  for (let place = 0; place < list.places.length; place++) {
    const [left, top] = list.places[place];
    let orange = 0;
    for (let x = left; x < left + list.placeWidth; x++) if (outlined(pixels, (top * 256 + x) * 4, look.outline)) orange++;
    if (orange >= look.outline.count) return place;
  }
  return null;
}

/** Whether the top screen is all but black (the game is between two of its own screens). */
export function topIsBlack(pixels: ArrayLike<number>, look: LookSpec): boolean {
  const { start, step, perChannel } = look.topBlack;
  let total = 0;
  let count = 0;
  for (let y = start; y < 192; y += step) {
    for (let x = start; x < 256; x += step) {
      const at = (y * 256 + x) * 4;
      total += pixels[at] + pixels[at + 1] + pixels[at + 2];
      count += 3;
    }
  }
  return total < perChannel * count;
}

/** Whether the bottom screen is blue (the party and summary screens' background; the field, the bag, the save screen and the Pokédex are not). */
export function bottomIsBlue(pixels: ArrayLike<number>, look: LookSpec): boolean {
  const { start, step, lead, share } = look.bottomBlue;
  let blue = 0;
  let counted = 0;
  for (let y = 192 + start; y < 384; y += step) {
    for (let x = start; x < 256; x += step) {
      const at = (y * 256 + x) * 4;
      counted++;
      if (pixels[at + 2] > pixels[at] + lead) blue++;
    }
  }
  return counted > 0 && blue > counted * share;
}

export interface LookHost {
  /** What this game's screens look like and how its menus answer (the table's `look` block). */
  look: LookSpec;
  ram: Ram;
  layout: Layout;
  /** The bag, which the menus can change (an item given or taken): put back with the party. */
  bag: { address: number; length: number };
  /** The field system's task (0 when no menu or script is running) and whether its map is running (0 while a screen such as the party is up); null when it cannot be read. */
  flags(): { task: number; running: number } | null;
  /** The two screens of the last frame as the core drew it (256 wide, top screen first, RGBA), or null. */
  picture(): ArrayLike<number> | null;
}

export type LookPhase = "idle" | "open" | "menu" | "settle" | "aim" | "opening" | "viewing" | "answering" | "closing" | "unwinding" | "saving";

export interface LookOutcome {
  ok: boolean;
  why: string;
  /** Choosing: the party place the player chose to trade, when they did. */
  picked?: number;
}

/** What the controller is doing: showing the other player's party, letting the player choose one of their own in their party screen, or saving the game through its menu. */
export type LookMode = "look" | "choose" | "save";

export interface LookOptions {
  /** Straight to the first Pokémon's summary, and closed again when the player goes back from it (the other player's offer). */
  summary?: boolean;
}

/** What to do with the player's keys for one frame. */
export interface LookFrame {
  /** The buttons held this frame, when `control` is true. */
  keys: number;
  /** The controller has the keys: the player's are not given to the game. */
  control: boolean;
  /** The controller reads the picture this frame: it must be drawn. */
  picture: boolean;
  /** Buttons of the player's that are not to reach the game this frame (A while moves could be reordered, or while it is not yet known). */
  mask: number;
}

const A = 1 << BIT.a;

export class LookController {
  phase: LookPhase = "idle";
  mode: LookMode = "look";
  /** Choosing: called when the player presses A on a party place (which the game does not get), to ask them what to do with it. */
  private onPick: ((place: number) => void) | null = null;
  private picked: number | undefined;
  private summaryOnly = false;
  private summaryShown = false;
  /** Summary only: how often the list's Pokémon has been pressed, and for how many frames running something that is neither the list nor the submenu has been up. */
  private opened = 0;
  private steady = 0;
  private foreign: Uint8Array | null = null;
  private saved: { party: Uint8Array; bag: Uint8Array } | null = null;
  private plan: { keys: number; left: number }[] = [];
  private frames = 0;
  private presses = 0;
  private reading: { rows: number; cursor: number } | null = null;
  private stoppedSeen = false;
  private back = 0;
  /** The player's A in the party screens: whether it was down, whether it is being held back (not yet judged, or moves would be reordered), and how long the submenu is watched for. */
  private aWas = false;
  private judging = false;
  private blocking = false;
  private watch = 0;
  private outcome: LookOutcome | null = null;
  private onDone: ((outcome: LookOutcome) => void) | null = null;

  constructor(private readonly host: LookHost) {}

  /** What the game's screens look like and how long its menus take (the table's `look` block): every wait, press and pixel of the controller. */
  private get look() {
    return this.host.look;
  }

  get active() {
    return this.phase !== "idle";
  }

  /** The other player's party is in the game's memory now (nothing may read it as the player's, or save a state). */
  get swapped() {
    return this.saved !== null;
  }

  /** Starts showing the other player's party: the Start menu is opened, moved to POKéMON, and the party written just before it is chosen. `party` is a party as on the line. */
  begin(party: Uint8Array, done: (outcome: LookOutcome) => void, options: LookOptions = {}): LookOutcome {
    if (this.active) return { ok: false, why: "Already looking." };
    const checked = checkParty(party);
    if (!checked.ok) return { ok: false, why: `That party cannot be shown (${checked.why}).` };
    return this.start("look", done, party, options);
  }

  /** Starts choosing: the player's own party screen. A on a Pokémon calls `pick` (the game does not get it); `answer` says what was decided. */
  choose(pick: (place: number) => void, done: (outcome: LookOutcome) => void): LookOutcome {
    if (this.active) return { ok: false, why: "Already looking." };
    const started = this.start("choose", done, null, {});
    if (started.ok) this.onPick = pick;
    return started;
  }

  /** Saves the game through its own menu (SAVE, and yes to its questions). */
  save(done: (outcome: LookOutcome) => void): LookOutcome {
    if (this.active) return { ok: false, why: "Already busy." };
    return this.start("save", done, null, {});
  }

  /** Choosing: what the player decided about the place they pressed A on. */
  answer(choice: "summary" | "trade" | "cancel", place: number): void {
    if (this.mode !== "choose" || this.phase !== "viewing") return;
    if (choice === "summary") {
      // A opens the submenu, which is answered with SUMMARY as always.
      this.presses = 0;
      const { pressGap, pressTap } = this.look.timing;
      this.plan = [{ keys: 0, left: pressGap }, { keys: A, left: pressTap[0] }, { keys: 0, left: pressTap[1] }];
      this.go("answering");
    } else if (choice === "trade") {
      this.picked = place;
      this.plan = [];
      this.go("closing");
    }
  }

  private start(mode: LookMode, done: (outcome: LookOutcome) => void, party: Uint8Array | null, options: LookOptions): LookOutcome {
    const flags = this.host.flags();
    if (!flags || flags.task !== 0 || flags.running !== 1) return { ok: false, why: "Close the menu and stand in the game first." };
    if (!(this.look.menuButton in BIT)) return { ok: false, why: "This game's table names a button that does not exist." };
    this.mode = mode;
    this.foreign = party ? party.slice() : null;
    this.onDone = done;
    this.onPick = null;
    this.picked = undefined;
    this.summaryOnly = !!options.summary;
    this.summaryShown = false;
    this.opened = 0;
    this.steady = 0;
    this.outcome = null;
    this.plan = [];
    this.frames = 0;
    this.presses = 0;
    this.reading = null;
    this.stoppedSeen = false;
    this.back = 0;
    this.aWas = false;
    this.judging = false;
    this.blocking = false;
    this.watch = 0;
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
    this.watch = 0;
    this.judging = false;
    this.blocking = false;
    this.outcome = null;
    this.onDone = null;
    this.onPick = null;
  }

  /** Behind the curtain: the menus are being driven, and what the game draws is not for showing. */
  get hiding(): boolean {
    const phase = this.phase;
    // (A moment of "saving" is hidden too: the Start menu is still up after SAVE is pressed, before the game's save window.)
    return phase === "open" || phase === "menu" || phase === "settle" || phase === "aim" || phase === "opening" || phase === "answering" || phase === "closing" || phase === "unwinding" || (phase === "saving" && this.frames < this.look.timing.saveHide);
  }

  /** Whether the picture of the frame just run is to be kept from the player (asked after running it: the submenu shows the moment the game draws it). */
  hides(pixels: ArrayLike<number> | null): boolean {
    if (this.hiding) return true;
    if (this.phase !== "viewing") return false;
    // Only the summary was asked for: the list behind it is not shown, before or after.
    if (this.summaryOnly && (!this.summaryShown || (!!pixels && (partyListShowing(pixels, this.look) || topIsBlack(pixels, this.look))))) return true;
    // The field back under the party screen is the Start menu about to show (asked of the game now, not of what was seen a frame ago: it must not flash).
    return this.back > 0 || this.host.flags()?.running === 1 || (!!pixels && submenuShowing(pixels, this.look));
  }

  /** Called before every frame the game is run, with the buttons the player holds: looks at what the last frame did, and says what to press for the next. */
  next(playerKeys = 0): LookFrame {
    if (this.phase === "idle") return { keys: 0, control: false, picture: false, mask: 0 };
    this.frames++;
    if (this.phase === "viewing") this.playerA(playerKeys);
    else this.aWas = (playerKeys & A) !== 0;
    // Closing the Start menu: the moment the field is the player's again nothing more is pressed (the rest of a tap's wait is not waited out: the curtain is still down).
    if (this.plan.length > 0 && (this.phase === "closing" || this.phase === "unwinding")) {
      const flags = this.host.flags();
      if (flags && flags.task === 0 && flags.running === 1) this.plan = [];
    }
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
    const picture = phase === "aim" || phase === "opening" || phase === "answering" || phase === "saving" || (phase === "viewing" && (this.judging || this.watch > 0 || this.summaryOnly));
    return { keys: handed ? 0 : keys, control: !handed, picture, mask: handed && (this.judging || this.blocking) ? A : 0 };
  }

  /** The player's A on the party screens: held back one frame until the picture says where they are. Where moves are being reordered it never reaches the game; anywhere else it does,
   *  and the submenu it may open is watched for. */
  private playerA(playerKeys: number) {
    const down = (playerKeys & A) !== 0;
    const pressed = down && !this.aWas;
    this.aWas = down;
    if (!down) {
      this.judging = false;
      this.blocking = false;
    }
    if (this.judging) {
      this.judging = false;
      const pixels = this.host.picture();
      // Choosing: A on a Pokémon of the list is this program's to answer (what to do with it), not the game's.
      const place = pixels && this.mode === "choose" ? partyCursor(pixels, this.look) : null;
      if (typeof place === "number") {
        this.blocking = true;
        this.onPick?.(place);
        return;
      }
      this.blocking = !!pixels && switchingMoves(pixels, this.look);
      if (!this.blocking) this.watch = this.look.timing.watch;
    } else if (pressed) this.judging = true;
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
    const look = this.look;
    const t = look.timing;
    switch (this.phase) {
      case "open":
        this.tap(look.menuButton as keyof typeof BIT, ...t.openTap);
        this.go("menu");
        break;
      case "menu":
        if (flags && flags.task !== 0) this.go("settle");
        else if (this.frames > t.menuWait) this.fail("The menu did not open.", false);
        break;
      case "settle":
        if (this.frames >= t.settle) {
          this.go("aim");
          this.reading = null;
        }
        break;
      case "aim": {
        const pixels = this.host.picture();
        const now = pixels ? readStartMenu(pixels, look) : null;
        if (!now) {
          this.reading = null;
          if (this.frames > t.aimWait) this.fail("The menu could not be read.", true);
          break;
        }
        // The same twice running (the cursor's outline can be in the middle of a blink).
        const same = this.reading && this.reading.rows === now.rows && this.reading.cursor === now.cursor;
        this.reading = now;
        if (!same) break;
        const target = now.rows - 1 - (this.mode === "save" ? look.startMenu.entriesBelowSave : look.startMenu.entriesBelowPokemon);
        if (target < 0) return this.fail("The menu does not have what is needed.", true);
        if (now.cursor === target) return this.commit();
        if (this.presses >= t.cursorTries) return this.fail("The cursor would not get there.", true);
        this.presses += 1;
        this.reading = null;
        this.tap(now.cursor < target ? "down" : "up", ...t.cursorTap);
        break;
      }
      case "opening": {
        if (flags && flags.running === 0) this.stoppedSeen = true;
        const pixels = this.host.picture();
        if (this.stoppedSeen && pixels && bottomIsBlue(pixels, look)) {
          this.back = 0;
          this.go("viewing");
        } else if (this.frames > t.appearWait || (!this.stoppedSeen && this.frames > t.stopWait)) this.fail("The POKéMON screen did not open.", true);
        break;
      }
      case "viewing": {
        if (this.summaryOnly) {
          const shown = this.host.picture();
          const list = !!shown && partyListShowing(shown, look);
          if (!this.summaryShown) {
            if (list) {
              // The list is up (not still fading in, when the game takes no button): the Pokémon is pressed.
              this.steady = 0;
              if (this.opened >= t.listTries) {
                this.go("closing");
                break;
              }
              this.opened += 1;
              this.presses = 0;
              this.plan.push({ keys: 0, left: t.pressGap });
              this.tap("a", ...t.pressTap);
              this.go("answering");
              break;
            }
            this.steady = this.opened > 0 && !!shown && !submenuShowing(shown, look) && bottomIsBlue(shown, look) ? this.steady + 1 : 0;
            if (this.steady >= t.steadyFrames) this.summaryShown = true;
          } else if (list || (!!shown && topIsBlack(shown, look))) {
            // Back from the summary (the game has faded it away): that was all that was asked for.
            this.go("closing");
            break;
          }
        }
        if (flags && flags.running === 1) this.back += 1;
        else this.back = 0;
        if (this.back >= t.backFor) {
          // The party screen is closed: the player's own party goes back at once, and the Start menu is closed behind the curtain.
          this.putBack();
          this.go("closing");
          break;
        }
        // Every picture is looked at, however the submenu came to be (watching only makes sure that there is a picture to look at).
        const pixels = this.host.picture();
        if (this.watch > 0) this.watch -= 1;
        if (pixels && submenuOpen(pixels, look)) {
          // The submenu: SUMMARY is under the cursor. Let go, then A.
          this.watch = 0;
          this.presses = 0;
          this.plan.push({ keys: 0, left: t.pressGap });
          this.tap("a", ...t.pressTap);
          this.go("answering");
        }
        break;
      }
      case "answering": {
        const pixels = this.host.picture();
        if (pixels && submenuOpen(pixels, look)) {
          if (this.presses >= t.submenuTries) {
            // It will not take the answer: close the submenu, which changes nothing.
            this.tap("b", ...t.submenuBack);
          } else {
            this.presses += 1;
            this.tap("a", ...t.pressTap);
          }
          this.frames = 0;
        } else if (this.frames > t.answerWait) this.go("viewing");
        break;
      }
      case "closing":
        // The player's own party goes back the moment the field does (its Start menu is up then).
        if (flags && flags.running === 1) this.putBack();
        if ((flags && flags.task === 0 && flags.running === 1) || this.frames > t.closeWait) this.finish({ ok: true, why: "", picked: this.picked });
        else if (this.frames > t.closeAfter) {
          this.tap("b", ...t.closeBack);
        }
        break;
      case "saving":
        // Yes to each question, until the menu has gone and the field is the player's again.
        if (flags && flags.task === 0 && flags.running === 1) this.finish({ ok: true, why: "" });
        else if (this.frames > t.saveWait) this.fail("The game did not finish saving.", true);
        else if (this.frames % t.saveEvery === t.saveEvery - 1) this.tap("a", ...t.saveTap);
        break;
      case "unwinding":
        if ((flags && flags.task === 0 && flags.running === 1) || this.frames > t.unwindWait) this.finish(this.outcome ?? { ok: false, why: "Stopped." });
        else if (this.plan.length === 0) this.tap("b", ...t.unwindBack);
        break;
    }
  }

  /** The cursor is where it was wanted. Showing another party: it is written (the player cannot act: the keys are ours) just before A is pressed. */
  private commit() {
    const t = this.look.timing;
    if (this.mode === "save") {
      this.tap("a", ...t.saveStart);
      this.go("saving");
      return;
    }
    if (this.mode === "choose") {
      this.tap("a", ...t.commitTap);
      this.go("opening");
      return;
    }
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
    this.tap("a", ...t.commitTap);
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
