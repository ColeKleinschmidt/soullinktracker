import { describe, expect, it } from "vitest";
import { BIT } from "./input";
import { BOX_SIZE, PARTY_SIZE, blockOrder, checksum, crypt, emptyPartyMon } from "./pokemonBytes";
import { LOOK } from "./testGame";
import { LookController, bottomIsBlue, checkParty, readOwnParty, readStartMenu, type LookHost, type LookOutcome } from "./partyView";
import type { Layout, Ram } from "./tradeStorage";

/** A valid party Pokémon in the form the game keeps it in memory (encrypted, shuffled by its PID). */
function makeMon(species: number, level = 9, pid = 0x12345678 + species): Uint8Array {
  const raw = new Uint8Array(PARTY_SIZE);
  const stored = new Uint8Array(128);
  const a = blockOrder(pid)[0] * 32;
  stored[a] = species & 255;
  stored[a + 1] = species >> 8;
  const sum = checksum(stored);
  raw[0] = pid & 255; raw[1] = (pid >>> 8) & 255; raw[2] = (pid >>> 16) & 255; raw[3] = (pid >>> 24) & 255;
  raw[6] = sum & 255; raw[7] = sum >> 8;
  raw.set(crypt(stored, sum), 8);
  const battle = new Uint8Array(PARTY_SIZE - BOX_SIZE);
  battle[4] = level;
  battle[6] = 28; battle[8] = 28;
  raw.set(crypt(battle, pid), BOX_SIZE);
  return raw;
}

const partyOf = (...species: number[]) => {
  const out = new Uint8Array(1 + species.length * PARTY_SIZE);
  out[0] = species.length;
  species.forEach((one, slot) => out.set(makeMon(one), 1 + slot * PARTY_SIZE));
  return out;
};

const layout: Layout = { partyHeader: 0x1000, party: 0x1008, partySlots: 6, pc: 0, boxes: 0, slotsPerBox: 0, currentBox: 0, fullSaveRequired: 0 };

/** The game's memory for the party and the bag, as a few kilobytes. */
function fakeRam(): Ram & { bytes: Uint8Array } {
  const bytes = new Uint8Array(0x4000);
  return {
    bytes,
    read: (address, length) => bytes.slice(address, address + length),
    write: (address, data) => { bytes.set(data, address); return true; },
  };
}

function putParty(ram: Ram, party: Uint8Array) {
  const count = party[0];
  ram.write(layout.partyHeader, Uint8Array.of(6, 0, 0, 0, count, 0, 0, 0));
  const slots = new Uint8Array(6 * PARTY_SIZE);
  for (let slot = 0; slot < 6; slot++) slots.set(slot < count ? party.subarray(1 + slot * PARTY_SIZE, 1 + (slot + 1) * PARTY_SIZE) : emptyPartyMon(), slot * PARTY_SIZE);
  ram.write(layout.party, slots);
}

/** What the Start menu looks like on the top screen (measured on the real game), and a bottom screen that is tan (the field) or blue (the party screen). */
const pictures = new Map<string, Uint8Array>();
function picture(menu: { rows: number; cursor: number } | null, bottom: "tan" | "blue" | "black", over: "submenu" | "switching" | null = null): Uint8Array {
  const kind = JSON.stringify([menu, bottom, over]);
  const made = pictures.get(kind);
  if (made) return made;
  const px = new Uint8Array(256 * 384 * 4);
  pictures.set(kind, px);
  const paint = (x: number, y: number, [r, g, b]: number[]) => { const at = (y * 256 + x) * 4; px[at] = r; px[at + 1] = g; px[at + 2] = b; px[at + 3] = 255; };
  for (let y = 0; y < 384; y++) for (let x = 0; x < 256; x++) paint(x, y, y < 192 ? [90, 90, 90] : bottom === "tan" ? [190, 160, 100] : bottom === "blue" ? [70, 120, 170] : [0, 0, 0]);
  if (menu) {
    const bottomY = 9 + 24 * menu.rows;
    for (let y = 2; y < bottomY + 5; y++) {
      for (let x = 155; x <= 252; x++) {
        const colour = y < 4 ? [49, 74, 99] : y < 7 ? [165, 231, 222] : y < bottomY ? [255, 255, 255] : y < bottomY + 3 ? [165, 231, 222] : [49, 74, 99];
        paint(x, y, colour);
      }
    }
    const top = 7 + 24 * menu.cursor;
    for (const y of [top, top + 1, top + 24, top + 25]) for (let x = 158; x <= 250; x++) paint(x, y, [255, 107, 16]);
  }
  if (over === "submenu") {
    for (const x of [147, 148, 251, 252]) for (let y = 130; y <= 188; y++) paint(x, y, [74, 99, 123]);
    for (let x = 5; x <= 138; x++) paint(x, 170, [148, 115, 90]);
  }
  if (over === "switching") {
    for (const x of [208, 223, 229]) paint(x, 7, [82, 82, 82]);
    for (const x of [226, 235]) paint(x, 3, [255, 255, 255]);
  }
  return px;
}

/** A small game: the Start menu opens on X, the cursor moves on Up and Down, A on POKéMON opens the party screen and A on SAVE opens the save question; B closes things. It reads the party
 *  out of the same memory the controller writes to, as the real game does, so what the screen "shows" can be asked of it. */
type Screen = "field" | "menu" | "party" | "sub" | "summary" | "moves" | "save";

class FakeGame {
  task = 0;
  running = 1;
  rows: number;
  cursor: number;
  screen: Screen = "field";
  /** What the entry the controller aims at opens (the real game: the party screen). */
  pokemonRowOpens: "party" | "save" = "party";
  shown: number[] = [];
  /** The party screen's cursor is on CANCEL, the submenu's cursor, and what the player did that changes things (there should be none). */
  onCancel = false;
  subCursor = 0;
  changes: string[] = [];
  private held = 0;
  private timer = 0;
  private pending: Screen | null = null;
  constructor(readonly ram: Ram & { bytes: Uint8Array }, rows = 7, cursor = 0) { this.rows = rows; this.cursor = cursor; }

  step(keys: number) {
    const pressed = keys & ~this.held;
    this.held = keys;
    if (this.pending && --this.timer <= 0) this.arrive(this.pending);
    if (this.pending) return;
    const edge = (button: keyof typeof BIT) => (pressed & (1 << BIT[button])) !== 0;
    switch (this.screen) {
      case "field":
        if (edge("x")) this.go("menu", 12);
        break;
      case "menu":
        if (edge("down")) this.cursor = Math.min(this.rows - 1, this.cursor + 1);
        if (edge("up")) this.cursor = Math.max(0, this.cursor - 1);
        if (edge("a") && this.cursor === this.rows - 6) this.go(this.pokemonRowOpens, 30);
        else if (edge("a") && this.cursor === this.rows - 3) this.go("save", 30);
        if (edge("b")) this.go("field", 10);
        break;
      case "party":
        if (edge("a")) this.go(this.onCancel ? "menu" : "sub", this.onCancel ? 20 : 2);
        if (edge("b")) this.go("menu", 20);
        break;
      case "sub":
        if (edge("down")) this.subCursor += 1;
        if (edge("a")) {
          // SUMMARY is first; anything under it changes things (SWITCH, ITEM, a field move).
          if (this.subCursor === 0) this.go("summary", 20);
          else this.changes.push(`submenu entry ${this.subCursor}`);
        }
        if (edge("b")) this.go("party", 4);
        break;
      case "summary":
        if (edge("right")) this.screen = "moves";
        if (edge("b")) this.go("party", 20);
        break;
      case "moves":
        if (edge("a")) this.changes.push("moves reordered");
        if (edge("b")) this.screen = "summary";
        break;
      case "save":
        if (edge("b")) this.go("menu", 10);
        break;
    }
  }

  private go(next: Screen, frames: number) {
    this.pending = next;
    this.timer = frames;
    if (next === "party" || next === "save" || next === "summary") this.running = 0;
  }

  private arrive(next: Screen) {
    this.pending = null;
    const from = this.screen;
    this.screen = next;
    this.task = next === "field" ? 0 : 1;
    this.running = next === "field" || next === "menu" ? 1 : 0;
    if (next === "sub") this.subCursor = 0;
    if (next === "party" && from === "menu") {
      // What the game's own screen draws: the party out of memory.
      const header = this.ram.read(layout.partyHeader, 8)!;
      this.shown = [];
      for (let slot = 0; slot < header[4]; slot++) {
        const raw = this.ram.read(layout.party + slot * PARTY_SIZE, BOX_SIZE)!;
        const stored = crypt(raw.subarray(8, BOX_SIZE), raw[6] | (raw[7] << 8));
        const pid = raw[0] | (raw[1] << 8) | (raw[2] << 16) | (raw[3] << 24);
        const at = blockOrder(pid >>> 0)[0] * 32;
        this.shown.push(stored[at] | (stored[at + 1] << 8));
      }
    }
  }

  get picture(): Uint8Array {
    if (this.screen === "party" || this.screen === "summary") return picture(null, "blue");
    if (this.screen === "sub") return picture(null, "blue", "submenu");
    if (this.screen === "moves") return picture(null, "blue", "switching");
    if (this.screen === "menu" || this.screen === "save") return picture({ rows: this.rows, cursor: this.cursor }, "tan");
    return picture(null, "tan");
  }
}

function setup(rows = 7, cursor = 0) {
  const ram = fakeRam();
  const own = partyOf(393, 396);
  putParty(ram, own);
  ram.write(0x2000, Uint8Array.from({ length: 64 }, (_, i) => i + 1));
  const game = new FakeGame(ram, rows, cursor);
  const host: LookHost = {
    look: LOOK,
    ram,
    layout,
    bag: { address: 0x2000, length: 64 },
    flags: () => ({ task: game.task, running: game.running }),
    picture: () => game.picture,
  };
  const look = new LookController(host);
  const result: { outcome: LookOutcome | null } = { outcome: null };
  return { ram, own, game, host, look, result, done: (outcome: LookOutcome) => { result.outcome = outcome; } };
}

/** Runs the controller against the fake game for `frames` frames; the player holds `player` (buttons), which reach the game in the frames the controller leaves to them, less any it
 *  holds back. `seen` says of each frame whether its picture would be shown. */
function run(s: ReturnType<typeof setup>, frames: number, player: (frame: number) => number = () => 0) {
  const log: { frame: number; control: boolean; swapped: boolean; screen: string; shown: boolean }[] = [];
  for (let frame = 0; frame < frames; frame++) {
    const step = s.look.next(player(frame));
    s.game.step(step.control ? step.keys : player(frame) & ~step.mask);
    log.push({ frame, control: step.control, swapped: s.look.swapped, screen: s.game.screen, shown: !s.look.hides(s.game.picture) });
  }
  return log;
}
/** The player presses a button: down for a few frames, then let go. */
const press = (button: keyof typeof BIT) => (frame: number) => (frame < 6 ? 1 << BIT[button] : 0);

describe("the Start menu, read from the picture", () => {
  it("counts the entries and finds the cursor", () => {
    for (const rows of [6, 7]) for (let cursor = 0; cursor < rows; cursor++) expect(readStartMenu(picture({ rows, cursor }, "tan"), LOOK)).toEqual({ rows, cursor });
  });
  it("is nothing when the menu is not on the screen", () => {
    expect(readStartMenu(picture(null, "tan"), LOOK)).toBeNull();
  });
  it("tells the party screen's blue bottom from the field's", () => {
    expect(bottomIsBlue(picture(null, "blue"), LOOK)).toBe(true);
    expect(bottomIsBlue(picture(null, "tan"), LOOK)).toBe(false);
    expect(bottomIsBlue(picture(null, "black"), LOOK)).toBe(false);
  });
});

describe("a party that may be shown", () => {
  it("is whole and every Pokémon in it valid", () => {
    expect(checkParty(partyOf(393, 396, 133))).toEqual({ ok: true, count: 3 });
    expect(checkParty(partyOf(393)).ok).toBe(true);
  });
  it("is refused when it is empty, the wrong size, or a Pokémon in it is damaged", () => {
    expect(checkParty(new Uint8Array(0)).ok).toBe(false);
    expect(checkParty(Uint8Array.of(0)).ok).toBe(false);
    const short = partyOf(393, 396).slice(0, 1 + PARTY_SIZE + 10);
    expect(checkParty(short).ok).toBe(false);
    const bad = partyOf(393);
    bad[1 + 20] ^= 0xff; // a byte of its encrypted blocks: the checksum no longer holds
    expect(checkParty(bad)).toMatchObject({ ok: false, why: "checksum" });
    const odd = partyOf(999);
    expect(checkParty(odd)).toMatchObject({ ok: false, why: "species" });
  });
  it("is read from the game's memory as it goes on the line", () => {
    const ram = fakeRam();
    const own = partyOf(393, 396);
    putParty(ram, own);
    expect(Array.from(readOwnParty(ram, layout)!)).toEqual(Array.from(own));
    ram.write(layout.partyHeader, Uint8Array.of(6, 0, 0, 0, 0, 0, 0, 0));
    expect(readOwnParty(ram, layout)).toBeNull();
  });
});

describe("looking at the other player's party in the game's own screens", () => {
  it("opens the menu, goes to POKéMON, writes the party only then, hands the screen over, and puts everything back when the menus close", () => {
    const s = setup();
    const theirs = partyOf(133, 25, 4);
    expect(s.look.begin(theirs, s.done)).toEqual({ ok: true, why: "" });
    // Until the party is written (the cursor is on POKéMON) the player's own party is untouched.
    const log = run(s, 400, () => 0);
    expect(s.game.shown).toEqual([133, 25, 4]);
    const written = log.findIndex((one) => one.swapped);
    expect(written).toBeGreaterThan(15);
    // The player cannot act while it is written and the menu is not yet the party screen: the controller holds the keys until then.
    expect(log.slice(0, written).every((one) => one.control)).toBe(true);
    expect(s.look.phase).toBe("viewing");
    expect(log[log.length - 1].control).toBe(false);
    expect(s.look.swapped).toBe(true);
    // The player closes the party screen with B (the game's own B), and the field's flags come back: the player's party and bag are back at once.
    const before = Array.from(s.ram.read(layout.partyHeader, 8 + 6 * PARTY_SIZE)!);
    expect(before.slice(4, 5)).toEqual([3]);
    run(s, 300, press("b"));
    expect(s.look.active).toBe(false);
    expect(s.result.outcome).toEqual({ ok: true, why: "" });
    const putBack = s.ram.read(layout.partyHeader, 8 + 6 * PARTY_SIZE)!;
    expect(Array.from(putBack.subarray(8, 8 + 2 * PARTY_SIZE))).toEqual(Array.from(s.own.subarray(1)));
    expect(putBack[4]).toBe(2);
  });

  it("shows the player nothing but the party screen: not the menu on the way, not the submenu, not the menu on the way out", () => {
    const s = setup();
    s.look.begin(partyOf(133, 25), s.done);
    const on = run(s, 400);
    expect(on.filter((one) => one.shown && (one.screen === "menu" || one.screen === "sub"))).toEqual([]);
    expect(s.look.phase).toBe("viewing");
    // A on a Pokémon: straight to its summary. The submenu is answered before it is shown, and the player never has the keys in it.
    const chosen = run(s, 120, press("a"));
    expect(s.game.screen).toBe("summary");
    expect(chosen.filter((one) => one.screen === "sub" && one.shown)).toEqual([]);
    expect(s.game.changes).toEqual([]);
    expect(s.look.phase).toBe("viewing");
    // B back to the list, B out: the Start menu it came from is closed without being seen, and the player's party is back.
    run(s, 60, press("b"));
    expect(s.game.screen).toBe("party");
    const out = run(s, 200, press("b"));
    expect(out.filter((one) => one.shown && one.screen === "menu")).toEqual([]);
    expect(s.game.screen).toBe("field");
    expect(s.look.active).toBe(false);
    expect(s.result.outcome).toEqual({ ok: true, why: "" });
    expect(Array.from(s.ram.read(layout.partyHeader + 8, 2 * PARTY_SIZE)!)).toEqual(Array.from(s.own.subarray(1)));
  });

  it("never lets A through where it would reorder moves, and lets it through again after", () => {
    const s = setup();
    s.look.begin(partyOf(133), s.done);
    run(s, 400);
    run(s, 120, press("a"));
    run(s, 30, press("right"));
    expect(s.game.screen).toBe("moves");
    for (let i = 0; i < 3; i++) run(s, 20, press("a"));
    // Held down, too.
    run(s, 40, () => 1 << BIT.a);
    run(s, 10);
    expect(s.game.changes).toEqual([]);
    run(s, 40, press("b"));
    expect(s.game.screen).toBe("summary");
    run(s, 40, press("b"));
    expect(s.game.screen).toBe("party");
    // On the list again A works (and goes to the summary).
    run(s, 120, press("a"));
    expect(s.game.screen).toBe("summary");
  });

  it("answers a submenu however it came up, even from an A it was not watching for", () => {
    const s = setup();
    s.look.begin(partyOf(133), s.done);
    run(s, 400);
    // The game shows the submenu by itself (an A from a moment the controller was not judging).
    s.game.screen = "sub";
    s.game.subCursor = 0;
    run(s, 120);
    expect(s.game.screen).toBe("summary");
    expect(s.game.changes).toEqual([]);
  });

  it("closes from CANCEL as from B", () => {
    const s = setup();
    s.look.begin(partyOf(133), s.done);
    run(s, 400);
    s.game.onCancel = true;
    run(s, 200, press("a"));
    expect(s.game.screen).toBe("field");
    expect(s.result.outcome).toEqual({ ok: true, why: "" });
  });

  it("puts the bag back too (what the party screen's Item menu may change)", () => {
    const s = setup();
    s.look.begin(partyOf(133), s.done);
    run(s, 400);
    s.ram.write(0x2000, Uint8Array.of(99, 99, 99));
    run(s, 300, (frame) => (frame < 3 ? 1 << BIT.b : 0));
    expect(Array.from(s.ram.read(0x2000, 4)!)).toEqual([1, 2, 3, 4]);
  });

  it("goes to POKéMON from wherever the cursor was, in a menu with or without the Pokédex", () => {
    for (const [rows, cursor] of [[7, 0], [7, 4], [7, 6], [6, 5], [6, 0]] as const) {
      const s = setup(rows, cursor);
      s.look.begin(partyOf(133), s.done);
      run(s, 500);
      expect(s.look.phase, `rows ${rows} cursor ${cursor}`).toBe("viewing");
      expect(s.game.shown).toEqual([133]);
    }
  });

  it("never writes the party where the cursor could not be put on POKéMON, and closes the menu", () => {
    // A menu this cannot read (no panel): it gives up, the player's party was never touched.
    const s = setup();
    s.host.picture = () => picture(null, "tan");
    s.look.begin(partyOf(133), s.done);
    const log = run(s, 600);
    expect(log.some((one) => one.swapped)).toBe(false);
    expect(s.result.outcome).toMatchObject({ ok: false });
    expect(s.game.task).toBe(0);
    expect(s.look.active).toBe(false);
    expect(Array.from(s.ram.read(layout.partyHeader + 8, PARTY_SIZE)!)).toEqual(Array.from(s.own.subarray(1, 1 + PARTY_SIZE)));
  });

  it("puts everything back and closes the menu when the screen that opened was not the party screen (the Save question, say)", () => {
    const s = setup();
    // A game whose POKéMON row opens the save question: the party is written, A is pressed, the save question opens and the bottom screen stays tan.
    s.game.pokemonRowOpens = "save";
    s.look.begin(partyOf(133, 25), s.done);
    const log = run(s, 900);
    expect(log.some((one) => one.swapped)).toBe(true);
    expect(s.result.outcome).toMatchObject({ ok: false });
    expect(s.look.swapped).toBe(false);
    expect(s.game.task).toBe(0);
    expect(s.look.active).toBe(false);
    expect(Array.from(s.ram.read(layout.partyHeader + 8, 2 * PARTY_SIZE)!)).toEqual(Array.from(s.own.subarray(1)));
  });

  it("will not start while a menu is open or with a party that is not valid", () => {
    const s = setup();
    s.game.task = 1;
    expect(s.look.begin(partyOf(133), s.done).ok).toBe(false);
    s.game.task = 0;
    expect(s.look.begin(new Uint8Array(5), s.done).ok).toBe(false);
    expect(s.look.begin(partyOf(133), s.done).ok).toBe(true);
    expect(s.look.begin(partyOf(133), s.done).ok).toBe(false);
  });

  it("puts everything back at once when it is stopped, or forgets it when the game was replaced", () => {
    const s = setup();
    s.look.begin(partyOf(133, 25, 4), s.done);
    run(s, 400);
    expect(s.look.swapped).toBe(true);
    s.look.abort("The page went.");
    expect(s.look.swapped).toBe(false);
    expect(Array.from(s.ram.read(layout.partyHeader + 8, 2 * PARTY_SIZE)!)).toEqual(Array.from(s.own.subarray(1)));
    const t = setup();
    t.look.begin(partyOf(133), t.done);
    run(t, 400);
    t.look.forget();
    expect(t.look.active).toBe(false);
    expect(t.look.swapped).toBe(false);
  });
});
