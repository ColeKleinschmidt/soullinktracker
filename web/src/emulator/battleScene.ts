// A battle with the partner, played by the game's own battle (docs/MULTIPLAYER_PLAN.md, Phase 4; proved on the real game by tools/lab/battle_proof.mjs). Nothing new is run in the game:
//   - its own "a trainer wants to battle" field task (the swirl, unload the map, the battle, reload the map, fade in) is pointed at a battle data block written in memory the game never
//     uses, and put in the field system's task slot, as the trade scene does (tradeScene.ts);
//   - the battle is a server (the rules) and a client for each side that answer through two message rings. The partner's side is given the link battle's clients, which only
//     acknowledge, so the server waits; what the partner chose comes down the room line and is written into the server's ring as the game's own clients write theirs;
//   - the host is battler 0 on both machines (a speed tie is broken by index order and one random bit, so the two must number alike). On the guest's machine the sides of the screen are
//     turned round: the guest's Pokémon are drawn at the bottom and the menus are the guest's own (the battler type and the client functions), the numbering stays;
//   - the game's result word is each machine's own (a win here is a loss there), so the machines compare hit points and the random state at every menu the server shows instead.
// This file only moves memory and reads two rings; the caller (core.worker.ts) says when, and carries what is said to the partner. Every address comes from the game's table (battleSpec.ts).
import type { BattleSpec } from "./battleSpec";
import { PARTY_SIZE } from "./pokemonBytes";
import type { SceneTable } from "./tradeScene";
import type { Ram } from "./tradeStorage";

export interface BattleSetup {
  /** The host numbers itself battler 0; the guest is battler 1 (the server says who is who). */
  role: "host" | "guest";
  /** The battle's random seed, chosen by the server so that neither player can pick it. */
  seed: number;
  /** The two parties as party Pokémon of 236 bytes, the host's first, made alike on both machines (battle.ts `battleParty`). */
  parties: [Uint8Array[], Uint8Array[]];
  /** The two trainers' information (32 bytes, the name first), the host's first. */
  trainers: [Uint8Array, Uint8Array];
}

export type BattleEvent =
  /** This player answered the game's nth menu to them (the partner's game gives the word to its copy of this player). */
  | { kind: "answer"; ask: number; word: number }
  /** The nth menu the game showed to a player (battler 0 is the host, 1 the guest, on both machines): a fingerprint of the state, the same on both machines or the battle is not the same battle.
   *  (Numbered for each player: the game asks the two in an order that depends on whose screen it is.) */
  | { kind: "check"; battler: number; ask: number; hash: number }
  /** The game asked a side a menu (`mine`: the player's own side, else the partner's). The turn clock (battleClock.ts) runs from these. */
  | { kind: "asked"; mine: boolean }
  /** A side answered a menu. `final` when the answer ends that side's choice for the turn (a move, or a Pokémon to send out), not a step into another menu or a cancel back out of one. */
  | { kind: "decided"; mine: boolean; final: boolean }
  /** The game has a result (its own: 1 a win for this player, 2 a loss; the map is still coming back). */
  | { kind: "ended"; result: number }
  /** The map is back and the scene is over. */
  | { kind: "done" }
  /** The scene could not go on (it never leaves the game half-way: the caller puts the game back). */
  | { kind: "failed"; why: string };

type Phase = "idle" | "encounter" | "battle" | "returning" | "unpausing" | "fading" | "failed";

/** The game's screens table keys this needs (reader_<game>.json `screens`). */
export interface AppTable {
  field_process_manager: number;
  manager_child: number;
  app_args: number;
  app_data: number;
  app_child: number;
}

const APP_KEYS = ["field_process_manager", "manager_child", "app_args", "app_data", "app_child"] as const;

/** The part of a game's `screens` table the battle needs, or null when the game's table lacks any of it (battling is then off). */
export function appTableOf(screens: Record<string, number> | null | undefined): AppTable | null {
  if (!screens || APP_KEYS.some((key) => typeof screens[key] !== "number")) return null;
  return Object.fromEntries(APP_KEYS.map((key) => [key, screens[key]])) as unknown as AppTable;
}

// The layout of the scratch memory (ours: the game never sees it but through the pointers written here).
const TASK = 0x000;
const ZERO = 0x020;
const ENC = 0x040;
const NPC = 0x080;
const WIRELESS = 0x0c0;
const DTO = 0x200;
const TINFO = 0x400;
const OPTIONS = 0x480;
const BAG_CURSOR = 0x4c0;
const SUBSCREEN = 0x500;
const CAPTURE = 0x520;
const PARTY = 0x600;
const CHATOT = 0x1d00;
const BAG = 0x2d00;
const DEX = 0x3500;
const RECORDS = 0x3900;
const SENT = 0x3b00;
const RECEIVED = 0x3c00;
const TRAINER = 0x3d00;
export const BATTLE_SCRATCH_BYTES = 0x4000;
/** The wireless trade task's state in which it does nothing (tradeScene.ts), and the in-game trade task's state that reloads the map. */
const WIRELESS_IDLE = 8;
const NPC_RELOAD = 4;
const NPC_MAP_LOADED = 5;
/** The encounter task's states: 3 is the battle, 4 lets the map's people move again and fades in, 5 would free the data. */
const ENCOUNTER_BATTLE = 3;
const ENCOUNTER_UNPAUSE = 4;
const ENCOUNTER_FREE = 5;

const word = (value: number) => Uint8Array.of(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255);
const MON = PARTY_SIZE;

/** One of the two message rings of the battle: the server's inbox or the clients'. Messages are `{recipient, battler, size (2 bytes)}` and then the bytes. */
export interface RingMessage {
  recipient: number;
  battler: number;
  payload: Uint8Array;
}

export class Ring {
  /** Where the next message to read is. */
  pos = 0;

  constructor(private readonly ram: Ram, private readonly data: number, private readonly indices: number, private readonly bytes: number) {}

  private index(which: 0 | 1 | 2): number {
    const raw = this.ram.read(this.indices + 2 * which, 2);
    return raw ? raw[0] | (raw[1] << 8) : 0;
  }

  /** The messages written since the last call; null when the ring cannot be followed (it wrapped under us): the battle is then ended. */
  drain(): RingMessage[] | null {
    const out: RingMessage[] = [];
    const write = this.index(1);
    // The writer wrapped at the point we have read to: what comes next is at the front (even when it ends where we are, so that the two indices look alike).
    const mark = this.index(2);
    if (mark !== 0 && this.pos === mark) this.pos = 0;
    for (let guard = 0; this.pos !== write && guard < 64; guard++) {
      const end = this.index(2);
      if (end !== 0 && this.pos === end) {
        this.pos = 0;
        continue;
      }
      // The game clears a wrap's end mark as soon as it has read that far: a reader behind it is lost.
      if (write < this.pos && end === 0) return null;
      if (this.pos + 4 > this.bytes) return null;
      const head = this.ram.read(this.data + this.pos, 4);
      if (!head) return null;
      const size = head[2] | (head[3] << 8);
      if (head[0] > 2 || head[1] > 3 || size > 255 || this.pos + 4 + size > this.bytes) return null;
      const payload = this.ram.read(this.data + this.pos + 4, size);
      if (!payload) return null;
      out.push({ recipient: head[0], battler: head[1], payload: payload.slice() });
      this.pos += 4 + size;
    }
    return out;
  }

  /** When everything written has been read, by us and by the game, the ring starts again at the front, so that it never wraps (see drain). Call after `drain`. */
  settle(): void {
    const write = this.index(1);
    if (this.pos === write && write !== 0 && this.index(0) === write && this.index(2) === 0) {
      this.ram.write(this.indices, new Uint8Array(6));
      this.pos = 0;
    }
  }

  /** Writes a message the way the game's own client does (the server's ring only): to the server, from `battler`, four bytes. */
  append(battler: number, value: number): boolean {
    this.settle();
    let write = this.index(1);
    if (write + 9 > this.bytes) {
      this.ram.write(this.indices + 4, Uint8Array.of(write & 255, write >> 8));
      write = 0;
    }
    if (!this.ram.write(this.data + write, Uint8Array.of(0, battler, 4, 0, value & 255, (value >> 8) & 255, 0, 0))) return false;
    write += 8;
    return this.ram.write(this.indices + 2, Uint8Array.of(write & 255, write >> 8));
  }
}

/** A fingerprint of numbers (FNV-1a over their bytes). */
export function fingerprint(numbers: readonly number[]): number {
  let hash = 0x811c9dc5;
  for (const value of numbers) {
    for (let shift = 0; shift < 32; shift += 8) {
      hash ^= (value >>> shift) & 255;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return hash >>> 0;
}

export class BattleScene {
  phase: Phase = "idle";
  private field = 0;
  private setup: BattleSetup | null = null;
  private emit: ((event: BattleEvent) => void) | null = null;
  private system = 0;
  private swapped = false;
  private client: Ring | null = null;
  private server: Ring | null = null;
  /** How many menus the game has shown to each player, in the order it showed them: the same on both machines. */
  private ownAsks: number[] = [];
  /** The command (the kind of menu) of each of the player's own menus, in the same order. */
  private ownCommands: number[] = [];
  private ownAnswered = 0;
  private ownCount = 0;
  private theirAsks: { n: number; command: number }[] = [];
  private theirCount = 0;
  private inbox = new Map<number, number>();
  private frames = 0;
  /** The menu the game is showing this player now (the command it asks for) and how many frames ago it came up: what a player, or a stand-in pressing the keys, has to answer. */
  ownAsk: { command: number; since: number } | null = null;
  private ownAskAt = 0;

  constructor(
    private readonly ram: Ram,
    private readonly spec: BattleSpec,
    /** The scene table of the game (the trade's: the two field tasks, the scratch, the save), with `fieldTask`. */
    private readonly scene: SceneTable,
    private readonly app: AppTable,
    private readonly fieldSystem: () => number | null,
  ) {}

  get active() {
    return this.phase !== "idle" && this.phase !== "failed";
  }

  private read32(address: number): number {
    const bytes = this.ram.read(address, 4);
    return bytes ? (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0 : 0;
  }

  private write32(address: number, value: number) {
    this.ram.write(address, word(value));
  }

  private get base() {
    return this.scene.scratch;
  }

  /** Whether the game file has the functions the battle uses exactly where the table says (the encounter task, the two trade tasks). */
  static supported(ram: Ram, spec: BattleSpec, scene: SceneTable): boolean {
    const matches = (address: number, signature: Uint8Array) => {
      const bytes = ram.read(address & ~1, signature.length);
      return !!bytes && signature.length >= 16 && signature.every((byte, i) => bytes[i] === byte);
    };
    return matches(spec.encounterTask, spec.encounterSignature) && matches(scene.npcTask, scene.npcSignature) && matches(scene.wirelessTask, scene.wirelessSignature);
  }

  /** Starts the battle. The player must be on the field with nothing open. Events (see BattleEvent) come through `emit`. */
  begin(setup: BattleSetup, emit: (event: BattleEvent) => void): { ok: boolean; why: string } {
    if (this.active) return { ok: false, why: "A battle is already going on." };
    if (!BattleScene.supported(this.ram, this.spec, this.scene)) return { ok: false, why: "This game file cannot battle." };
    for (const party of setup.parties) if (party.length < 1 || party.length > 6 || party.some((mon) => mon.length !== MON)) return { ok: false, why: "A party is not whole." };
    if (setup.trainers.some((one) => one.length !== 32)) return { ok: false, why: "A trainer is not whole." };
    const field = this.fieldSystem();
    if (!field || this.read32(field + this.scene.fieldTask) !== 0) return { ok: false, why: "Close the menu and stand in the game first." };
    const before = this.ram.read(this.base, BATTLE_SCRATCH_BYTES);
    if (!before || before.some((byte) => byte !== 0)) return { ok: false, why: "The game is using the memory the battle needs." };
    const saveData = this.read32(field + this.scene.saveData);
    if (!saveData) return { ok: false, why: "The game could not be read." };
    const pageAt = (page: number) => saveData + this.scene.savePagesBase + this.read32(saveData + this.scene.savePages + 16 * page);
    const pageSize = (page: number) => this.read32(saveData + this.scene.savePages - 4 + 16 * page);

    const { spec } = this;
    const block = new Uint8Array(BATTLE_SCRATCH_BYTES);
    const put = (at: number, value: number) => block.set(word(value), at);
    const putBytes = (at: number, bytes: Uint8Array) => block.set(bytes, at);
    const copyPage = (page: number, at: number, most: number) => {
      const size = Math.min(pageSize(page), most);
      const bytes = size > 0 ? this.ram.read(pageAt(page), size) : null;
      if (bytes) putBytes(at, bytes);
      return !!bytes;
    };
    if (!copyPage(spec.pages.bag, BAG, spec.copyBytes.bag) || !copyPage(spec.pages.pokedex, DEX, spec.copyBytes.pokedex) || !copyPage(spec.pages.records, RECORDS, spec.copyBytes.records)) {
      return { ok: false, why: "The game's save could not be read." };
    }
    // The player's own options, with fast text and the battle scene off (a copy: the saved options are not touched).
    const own = this.ram.read(pageAt(spec.pages.player), 4);
    if (!own) return { ok: false, why: "The game's save could not be read." };
    const options = own.slice();
    const flags = ((options[0] | (options[1] << 8)) & ~spec.fastOptions.mask) | spec.fastOptions.value;
    options[0] = flags & 255;
    options[1] = (flags >> 8) & 255;
    putBytes(OPTIONS, options);
    setup.trainers.forEach((info, i) => putBytes(TINFO + 0x20 * i, info));

    // The parties: the game's party record is a capacity, a count, and room for six.
    setup.parties.forEach((mons, side) => {
      const at = PARTY + spec.party.stride * side;
      put(at, 6);
      put(at + 4, mons.length);
      mons.forEach((mon, slot) => putBytes(at + spec.party.header + slot * spec.party.slotBytes, mon));
    });
    for (const side of [2, 3]) put(PARTY + spec.party.stride * side, 6);

    // The data the battle is given (the game's FieldBattleDTO).
    const { dto, trainer } = spec;
    put(DTO + dto.battleType, spec.battleType);
    for (let i = 0; i < 4; i++) put(DTO + dto.parties + 4 * i, this.base + PARTY + spec.party.stride * i);
    put(DTO + dto.trainerIds + 4, trainer.id); // (trainerIDs[1]) the id the game's own frontier battles use for "the messages are the sentences in the data"
    const trainerRecord = (info: Uint8Array) => {
      const record = new Uint8Array(trainer.size);
      record[trainer.partyCount] = 1;
      record.set(info.subarray(0, 16), trainer.name);
      for (const at of [trainer.win, trainer.lose]) {
        record[at] = trainer.sentenceType;
        for (const w of trainer.sentenceWords) { record[at + w] = 0xff; record[at + w + 1] = 0xff; }
      }
      return record;
    };
    setup.trainers.forEach((info, i) => putBytes(DTO + dto.trainers + trainer.size * i, trainerRecord(info)));
    for (let i = 0; i < 4; i++) put(DTO + dto.trainerInfo + 4 * i, this.base + TINFO + 0x20 * i);
    put(DTO + dto.bag, this.base + BAG);
    put(DTO + dto.bagCursor, this.base + BAG_CURSOR);
    put(DTO + dto.pokedex, this.base + DEX);
    for (let i = 0; i < 4; i++) put(DTO + dto.chatot + 4 * i, this.base + CHATOT + spec.party.chatotBytes * i);
    put(DTO + dto.options, this.base + OPTIONS);
    put(DTO + dto.capture, this.base + CAPTURE);
    put(DTO + dto.records, this.base + RECORDS);
    put(DTO + dto.background, spec.background);
    put(DTO + dto.terrain, spec.terrain);
    put(DTO + dto.visitedHall, 1);
    put(DTO + dto.metBebe, 1);
    put(DTO + dto.seed, setup.seed);
    put(DTO + dto.subscreen, this.base + SUBSCREEN);
    // The encounter the task reads: no result pointer, the intro effect, the music, and the data.
    put(ENC + 0x04, spec.introEffect);
    put(ENC + 0x08, spec.music);
    put(ENC + 0x10, this.base + DTO);
    // The in-game trade task's data, as tradeScene.ts writes it: only its map reload and fade-in run.
    put(NPC + 0x04, NPC_RELOAD);
    put(NPC + 0x0c, this.base + SENT);
    put(NPC + 0x10, this.base + RECEIVED);
    put(NPC + 0x14, this.base + TRAINER);
    put(NPC + 0x1c, 1);
    put(NPC + 0x20, pageAt(spec.pages.player));
    put(WIRELESS + 0x00, WIRELESS_IDLE);
    put(WIRELESS + 0x04, field);
    // The task itself (no task before it, its function, its data, the field system, and a word it may look at).
    put(TASK + 0x04, spec.encounterTask | 1);
    put(TASK + 0x0c, this.base + ENC);
    put(TASK + 0x18, field);
    put(TASK + 0x1c, this.base + ZERO);

    if (!this.ram.write(this.base, block)) return { ok: false, why: "The game could not be written." };
    this.write32(field + this.scene.fieldTask, this.base + TASK);
    this.field = field;
    this.setup = setup;
    this.emit = emit;
    this.phase = "encounter";
    this.system = 0;
    this.swapped = false;
    this.client = null;
    this.server = null;
    this.ownAsks = [];
    this.ownCommands = [];
    this.ownAnswered = 0;
    this.ownCount = 0;
    this.theirAsks = [];
    this.theirCount = 0;
    this.inbox = new Map();
    this.frames = 0;
    this.ownAsk = null;
    return { ok: true, why: "" };
  }

  private point(task: number, data: number) {
    this.write32(this.base + TASK + 0x04, task | 1);
    this.write32(this.base + TASK + 0x0c, data);
  }

  private fail(why: string) {
    if (this.phase === "idle" || this.phase === "failed") return;
    this.phase = "failed";
    this.emit?.({ kind: "failed", why });
  }

  /** The partner's answer to their nth menu (it came down the line). */
  partnerAnswered(ask: number, value: number) {
    if (!this.active || this.inbox.has(ask) || this.inbox.size > 4096) return;
    this.inbox.set(ask, value);
    if (this.phase === "battle" && this.swapped) this.deliver();
  }

  /** Called before every frame the game is run: moves the game's task on, and, while the battle is up, reads the rings. */
  next(): void {
    if (this.phase === "idle" || this.phase === "failed") return;
    const { spec } = this;
    this.frames++;
    if (this.ownAsk) this.ownAsk.since = this.frames - this.ownAskAt;
    const slot = this.read32(this.field + this.scene.fieldTask);
    const ours = slot === this.base + TASK;
    if (slot === 0) {
      // The task is gone from the game without this having done it: there is nothing left to steer.
      if (this.phase === "fading") this.finish();
      else this.fail("The game left the battle.");
      return;
    }
    const taskState = this.read32(this.base + TASK + 8);
    const npc = this.read32(this.base + NPC + 4);
    if (this.phase === "encounter") {
      // The swirl and the loading are the game's; at its battle step the task is pointed at a state in which it does nothing, so that its last steps (copying the result into the
      // save, freeing the data) are never reached.
      if (taskState === ENCOUNTER_BATTLE) {
        this.write32(this.base + WIRELESS, WIRELESS_IDLE);
        this.point(this.scene.wirelessTask, this.base + WIRELESS);
        this.phase = "battle";
      }
    } else if (this.phase === "battle") {
      this.step();
      if (this.phase === "battle" && this.read32(this.base + DTO + spec.dto.result) !== 0) {
        // The battle is over: the in-game trade task's state that loads the map again and fades in.
        const result = this.read32(this.base + DTO + spec.dto.result);
        this.write32(this.base + NPC + 4, NPC_RELOAD);
        this.point(this.scene.npcTask, this.base + NPC);
        this.phase = "returning";
        this.emit?.({ kind: "ended", result });
      }
    } else if (this.phase === "returning" && npc === NPC_MAP_LOADED) {
      // The map is being loaded again. The encounter's own state 4 is next: it lets the map's people move again (its first state paused them) and fades in.
      this.write32(this.base + TASK + 8, ENCOUNTER_UNPAUSE);
      this.point(spec.encounterTask, this.base + ENC);
      this.phase = "unpausing";
    } else if (this.phase === "unpausing" && taskState === ENCOUNTER_FREE) {
      // Its state 5 would free the data: not given the chance.
      this.write32(this.base + WIRELESS, WIRELESS_IDLE);
      this.point(this.scene.wirelessTask, this.base + WIRELESS);
      this.phase = "fading";
    } else if (this.phase === "fading" && ours) {
      this.write32(this.field + this.scene.fieldTask, 0);
      this.finish();
    }
  }

  private get mine() {
    return this.setup?.role === "host" ? 0 : 1;
  }

  /** The BattleSystem: the data of the innermost application of the field's process manager, whose arguments are our data. */
  private locate(): boolean {
    const { app, spec } = this;
    const manager = this.read32(this.field + app.field_process_manager);
    let current = manager ? this.read32(manager + app.manager_child) : 0;
    for (let depth = 0; depth < 4 && current; depth++) {
      const inner = this.read32(current + app.app_child);
      if (!inner) break;
      current = inner;
    }
    if (!current || this.read32(current + app.app_args) !== this.base + DTO) return false;
    const system = this.read32(current + app.app_data);
    if (!system || this.read32(system + spec.system.battleType) !== spec.battleType || this.read32(system + spec.system.seed) !== this.setup?.seed) return false;
    this.system = system;
    this.client = new Ring(this.ram, system + spec.system.clientRing, system + spec.system.clientIndices, spec.system.ringBytes);
    this.server = new Ring(this.ram, system + spec.system.serverRing, system + spec.system.serverIndices, spec.system.ringBytes);
    return true;
  }

  /** Gives the partner's side the link battle's clients, and turns the guest's screen round, as soon as the battle's players exist. */
  private swap(): boolean {
    const { spec } = this;
    // The battle's first two players (BattlerData, in the BattleSystem the pointers themselves, one after the other).
    const b0 = this.read32(this.system + spec.system.battlers);
    const b1 = this.read32(this.system + spec.system.battlers + 4);
    const inRam = (address: number) => address >= 0x02000000 && address < 0x02400000 && (address & 3) === 0;
    if (!inRam(b0) || !inRam(b1) || b0 === b1) return false;
    // Not before the game has set them up as a singles battle's two sides (ours 0, theirs 1) with their menus.
    const sides = [this.ram.read(b0 + spec.battler.type, 1), this.ram.read(b1 + spec.battler.type, 1)];
    if (!sides[0] || !sides[1] || this.read32(b0 + spec.battler.funcs) === 0 || this.read32(b1 + spec.battler.funcs) === 0) return false;
    if (sides[0][0] !== 0 || sides[1][0] !== 1) {
      this.fail("This game's battle is not the one this was made for.");
      return true;
    }
    // Only the game's own link functions are ever written in: the whole set must be exactly where the table says.
    for (const client of spec.linkClients) {
      const bytes = this.ram.read(client.address & ~1, client.signature.length);
      if (!bytes || client.signature.some((byte, i) => bytes[i] !== byte)) {
        this.fail("This game's battle is not the one this was made for.");
        return true;
      }
    }
    const funcs = (battler: number, index: number) => battler + spec.battler.funcs + 4 * index;
    const hostSide = this.setup?.role === "host";
    // Whose answers come from the partner: battler 1 on the host's machine (the guest), battler 0 on the guest's.
    const theirs = hostSide ? b1 : b0;
    if (!hostSide) {
      // The guest plays battler 1: the player's own menus move from battler 0 to battler 1 and the sides of the screen turn round.
      const menus = this.ram.read(b0 + spec.battler.funcs, 4 * spec.battler.funcCount);
      if (!menus) return false;
      this.ram.write(b1 + spec.battler.funcs, menus);
      this.ram.write(b0 + spec.battler.type, Uint8Array.of(1, 2));
      this.ram.write(b1 + spec.battler.type, Uint8Array.of(0, 0));
    }
    spec.linkClients.forEach((client, i) => this.write32(funcs(theirs, i), client.address));
    this.swapped = true;
    return true;
  }

  /** What the battle looks like to both machines: the random state and the two Pokémon's hit points (the game's own copy of them). */
  private state(): number[] | null {
    const { spec } = this;
    const context = this.read32(this.system + spec.system.context);
    if (!context) return null;
    return [this.read32(this.system + spec.system.random), this.read32(context + spec.hp.current), this.read32(context + spec.hp.current + spec.hp.stride)];
  }

  private step() {
    if (!this.system && !this.locate()) return;
    if (!this.swapped && !this.swap()) return;
    if (this.phase !== "battle") return;
    const client = this.client;
    const server = this.server;
    if (!client || !server) return;
    const asks = this.spec.asks;
    const seen = client.drain();
    if (!seen) return this.fail("The battle's messages could not be followed.");
    for (const message of seen) {
      if (message.payload.length < 4) continue;
      // The first byte of a message is what the game is asking for: the menu to show.
      const command = message.payload[0];
      if (![asks.selectCommand, asks.selectMove, asks.selectTarget, asks.bag, asks.party, asks.yesNo].includes(command)) continue;
      const state = this.state();
      const own = message.battler === this.mine;
      if (state && (own || message.battler === 1 - this.mine)) this.emit?.({ kind: "check", battler: message.battler, ask: own ? this.ownCount : this.theirCount, hash: fingerprint([command, ...state]) });
      if (own) {
        this.ownAsks.push(this.ownCount++);
        this.ownCommands.push(command);
        this.ownAsk = { command, since: 0 };
        this.ownAskAt = this.frames;
        this.emit?.({ kind: "asked", mine: true });
      } else if (message.battler === 1 - this.mine) {
        this.theirAsks.push({ n: this.theirCount++, command });
        this.emit?.({ kind: "asked", mine: false });
      }
    }
    client.settle();
    if (!this.readOwn(server)) return;
    server.settle();
    this.deliver();
  }

  /** Reads what this player's own client has answered the server since the last time, and says it (the partner's game gives it to its copy of this player). False when the ring was lost. */
  private readOwn(server: Ring): boolean {
    const answers = server.drain();
    if (!answers) {
      this.fail("The battle's messages could not be followed.");
      return false;
    }
    for (const message of answers) {
      // This player's own client answering the server: four bytes, one word.
      if (message.recipient !== 0 || message.battler !== this.mine || message.payload.length < 4 || this.ownAnswered >= this.ownAsks.length) continue;
      const value = (message.payload[0] | (message.payload[1] << 8) | (message.payload[2] << 16) | (message.payload[3] << 24)) >>> 0;
      const index = this.ownAnswered++;
      this.emit?.({ kind: "answer", ask: this.ownAsks[index], word: value });
      this.emit?.({ kind: "decided", mine: true, final: this.decisive(this.ownCommands[index], value) });
      if (this.ownAnswered === this.ownAsks.length) this.ownAsk = null;
    }
    return true;
  }

  /** Whether an answer ends a side's choice for the turn: a move picked, or a Pokémon to send out (a faint's replacement, or a switch). The command menu, a cancel out of the move or party menu, and the
   *  forfeit question each lead on to another menu, so a player who goes round them is still choosing. */
  private decisive(command: number | undefined, value: number): boolean {
    const asks = this.spec.asks;
    if (command === undefined || value === asks.cancel) return false;
    return command === asks.selectMove || command === asks.party || command === asks.selectTarget;
  }

  /** Whether `value` is a word the game's own client could send in answer to a menu of this kind (a partner's page is not trusted). */
  private plausible(command: number, value: number): boolean {
    const asks = this.spec.asks;
    if (command === asks.selectCommand) return value >= 1 && value <= 4;
    if (command === asks.selectMove) return (value >= 1 && value <= asks.moves) || value === asks.cancel;
    if (command === asks.party || command === asks.selectTarget) return (value >= 1 && value <= 6) || value === asks.cancel;
    // The yes or no of the game's own forfeit question (it is asked when a player chooses RUN in a battle with the frontier's rules): 1 is the first button, 2 the second, 255 is B.
    if (command === asks.yesNo) return value === 1 || value === 2 || value === asks.cancel;
    return false;
  }

  /** Writes the partner's answers for the menus the game has shown their side, in order, as soon as each has come. */
  private deliver() {
    const server = this.server;
    if (!server || !this.swapped) return;
    while (this.theirAsks.length > 0) {
      const ask = this.theirAsks[0];
      const value = this.inbox.get(ask.n);
      if (value === undefined) return;
      if (!this.plausible(ask.command, value)) return this.fail("Your partner's game said something that cannot be right.");
      // The server's ring is read by us first (our own player's answers in it), then written to.
      if (!this.readOwn(server)) return;
      if (!server.append(1 - this.mine, value)) return this.fail("The partner's answer could not be written.");
      server.pos = this.serverWrite();
      this.theirAsks.shift();
      this.inbox.delete(ask.n);
      this.emit?.({ kind: "decided", mine: false, final: this.decisive(ask.command, value) });
    }
  }

  private serverWrite(): number {
    const raw = this.ram.read(this.system + this.spec.system.serverIndices + 2, 2);
    return raw ? raw[0] | (raw[1] << 8) : 0;
  }

  private finish() {
    this.ram.write(this.base, new Uint8Array(BATTLE_SCRATCH_BYTES));
    this.phase = "idle";
    const emit = this.emit;
    this.emit = null;
    this.setup = null;
    emit?.({ kind: "done" });
  }

  /** The whole game was replaced (a state loaded, another game started, the battle called off and the game put back): there is nothing to steer or to read any more. */
  forget(): void {
    this.phase = "idle";
    this.emit = null;
    this.setup = null;
    this.system = 0;
    this.client = null;
    this.server = null;
    this.ownAsk = null;
  }
}
