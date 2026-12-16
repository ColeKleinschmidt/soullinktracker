// A trade as the game does it: its own trade animation ("Bye-bye, PIP!", the ball through the wormhole, "Take good care of...") and its own trade evolution, with everything that goes with
// that (the Pokédex, new moves to learn, a held item used up, an Everstone stopping it). Nothing new is run in the game: two of its own field tasks are pointed at copies of the two
// Pokémon, by writing the game's memory (docs/MULTIPLAYER_PLAN.md, "The game's own screens"):
//   - the in-game (NPC) trade's task fades out, unloads the map, plays the trade animation, loads the map again and fades in;
//   - the wireless trade's task has the step that checks for a trade evolution and runs the evolution, which is slipped in while the animation plays.
// The player's party is never touched by any of it: the game works on the copies, and the caller takes the received Pokémon (evolved if it was) from the result. Both tasks would free
// their data when they end, which these copies must not be, so the task is taken out of the game's hands before either gets there.
import type { Ram } from "./tradeStorage";

/** Where this game keeps what the scene needs (tools/data/reader_<game>.json `scene`). */
export interface SceneTable {
  /** The two field tasks' addresses, and the first bytes of each: nothing is run in a game file where they are not exactly there. */
  npcTask: number;
  npcSignature: Uint8Array;
  wirelessTask: number;
  wirelessSignature: Uint8Array;
  /** A stretch of memory the game never uses, for the copies (checked empty before every use). */
  scratch: number;
  /** In the field system: the running task and the save data. */
  fieldTask: number;
  saveData: number;
  /** In the save data: the table of its pages, where the pages start, and which page holds the options. */
  savePages: number;
  savePagesBase: number;
  optionsPage: number;
}

export interface SceneCast {
  /** The Pokémon given away and the one received, each as the 236 bytes of a party slot. */
  sent: Uint8Array;
  received: Uint8Array;
  /** The other player's trainer block (name first), as their save has it. */
  trainer: Uint8Array;
  /** The sky behind the animation: 0 day, 1 evening, 2 night (the game's own three). */
  background: 0 | 1 | 2;
}

export type ScenePhase = "idle" | "animating" | "evolving" | "returning" | "fading";

const MON = 236;
// The layout of the scratch memory.
const TASK = 0x000;
const ZERO = 0x020;
const NPC = 0x040;
const WIRELESS = 0x080;
const TRAINER = 0x100;
const SENT = 0x140;
const RECEIVED = 0x240;
const PARTY = 0x340;
export const SCRATCH_BYTES = 0x900;
// The two tasks' states that matter (from the game's code, and watched on the real game).
const NPC_FADE_OUT = 1;
const NPC_RELOAD = 4;
const NPC_OVER = 6;
const WIRELESS_EVOLVE = 5;
const WIRELESS_AFTER = 7;
/** A state the wireless task does nothing in. */
const WIRELESS_IDLE = 8;

const word = (value: number) => Uint8Array.of(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255);

export class TradeScene {
  phase: ScenePhase = "idle";
  private field = 0;
  private done: ((received: Uint8Array) => void) | null = null;

  constructor(private readonly ram: Ram, private readonly table: SceneTable, private readonly fieldSystem: () => number | null) {}

  get active() {
    return this.phase !== "idle";
  }

  private read32(address: number): number {
    const bytes = this.ram.read(address, 4);
    return bytes ? (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0 : 0;
  }

  private write32(address: number, value: number) {
    this.ram.write(address, word(value));
  }

  /** Whether this game file has the two tasks exactly where the table says. */
  static supported(ram: Ram, table: SceneTable): boolean {
    const matches = (address: number, signature: Uint8Array) => {
      const bytes = ram.read(address, signature.length);
      return !!bytes && signature.length >= 16 && signature.every((byte, i) => bytes[i] === byte);
    };
    return matches(table.npcTask, table.npcSignature) && matches(table.wirelessTask, table.wirelessSignature);
  }

  /** Starts the scene. The player must be on the field with nothing open. `done` is given the received Pokémon as the game left it (evolved, if it did). */
  begin(cast: SceneCast, done: (received: Uint8Array) => void): { ok: boolean; why: string } {
    if (this.active) return { ok: false, why: "A trade is already being shown." };
    if (!TradeScene.supported(this.ram, this.table)) return { ok: false, why: "This game file cannot show the trade." };
    if (cast.sent.length !== MON || cast.received.length !== MON) return { ok: false, why: "The Pokémon are not whole." };
    const field = this.fieldSystem();
    if (!field || this.read32(field + this.table.fieldTask) !== 0) return { ok: false, why: "Close the menu and stand in the game first." };
    const { scratch } = this.table;
    const before = this.ram.read(scratch, SCRATCH_BYTES);
    if (!before || before.some((byte) => byte !== 0)) return { ok: false, why: "The game is using the memory the trade needs." };
    const saveData = this.read32(field + this.table.saveData);
    if (!saveData) return { ok: false, why: "The game could not be read." };
    // Where the game's options are (the message speed and frame the scene's messages follow): the save data's page table says.
    const options = saveData + this.table.savePagesBase + this.read32(saveData + this.table.savePages + 16 * this.table.optionsPage);

    const block = new Uint8Array(SCRATCH_BYTES);
    const put = (at: number, value: number) => block.set(word(value), at);
    block.set(cast.trainer.subarray(0, 0x20), TRAINER);
    block.set(cast.sent, SENT);
    block.set(cast.received, RECEIVED);
    // A party of one, for the wireless task to copy the evolved Pokémon into (as it would the player's: this one is not).
    put(PARTY, 6);
    put(PARTY + 4, 1);
    block.set(cast.received, PARTY + 8);
    // The NPC trade's data: its state, and what the animation shows.
    put(NPC + 0x04, NPC_FADE_OUT);
    put(NPC + 0x0c, scratch + SENT);
    put(NPC + 0x10, scratch + RECEIVED);
    put(NPC + 0x14, scratch + TRAINER);
    put(NPC + 0x18, cast.background);
    put(NPC + 0x1c, 1); // a normal trade
    put(NPC + 0x20, options);
    // The wireless trade's data: only what its evolution step reads.
    put(WIRELESS + 0x04, field);
    put(WIRELESS + 0x0c, scratch + PARTY);
    put(WIRELESS + 0x30, 0); // the received Pokémon's slot in that party
    put(WIRELESS + 0x3c, scratch + TRAINER);
    put(WIRELESS + 0x40, scratch + SENT);
    put(WIRELESS + 0x44, scratch + RECEIVED);
    // The task itself (no task before it, its function, its data, the field system, and a word it may look at).
    put(TASK + 0x04, this.table.npcTask | 1);
    put(TASK + 0x0c, scratch + NPC);
    put(TASK + 0x18, field);
    put(TASK + 0x1c, scratch + ZERO);
    if (!this.ram.write(scratch, block)) return { ok: false, why: "The game could not be written." };
    this.write32(field + this.table.fieldTask, scratch + TASK);
    this.field = field;
    this.done = done;
    this.phase = "animating";
    return { ok: true, why: "" };
  }

  private point(task: number, data: number) {
    this.write32(this.table.scratch + TASK + 0x04, task | 1);
    this.write32(this.table.scratch + TASK + 0x0c, data);
  }

  /** Called before every frame the game is run: moves the game's task on from one part of the scene to the next. */
  next(): void {
    if (this.phase === "idle") return;
    const { scratch, fieldTask, npcTask, wirelessTask } = this.table;
    const top = this.read32(this.field + fieldTask);
    // The task is gone from the game without this having done it: there is nothing left to steer.
    if (top === 0) {
      this.finish();
      return;
    }
    const ours = top === scratch + TASK;
    const npc = this.read32(scratch + NPC + 0x04);
    const wireless = this.read32(scratch + WIRELESS);
    if (this.phase === "animating" && npc === NPC_RELOAD) {
      // The animation is playing (a task of the game's own on top of this one): when it ends, the evolution step comes next.
      this.write32(scratch + WIRELESS, WIRELESS_EVOLVE);
      this.point(wirelessTask, scratch + WIRELESS);
      this.phase = "evolving";
    } else if (this.phase === "evolving" && ours && wireless === WIRELESS_AFTER) {
      this.point(npcTask, scratch + NPC);
      this.phase = "returning";
    } else if (this.phase === "returning" && npc === NPC_OVER) {
      // The map is back and fading in. The next thing the NPC task would do is free the copies: it is not given the chance.
      this.write32(scratch + WIRELESS, WIRELESS_IDLE);
      this.point(wirelessTask, scratch + WIRELESS);
      this.phase = "fading";
    } else if (this.phase === "fading" && ours) {
      this.write32(this.field + fieldTask, 0);
      this.finish();
    }
  }

  private finish() {
    const received = this.ram.read(this.table.scratch + RECEIVED, MON)?.slice();
    this.ram.write(this.table.scratch, new Uint8Array(SCRATCH_BYTES));
    this.phase = "idle";
    const done = this.done;
    this.done = null;
    if (received) done?.(received);
  }

  /** The whole game was replaced (a state loaded, another game started): there is nothing to steer or to read any more. */
  forget(): void {
    this.phase = "idle";
    this.done = null;
  }
}
