// A battle between two players, on the real game, through the page's own code (battleScene.ts): two copies of the game run side by side in this process, one the host's and one the guest's,
// each with its own BattleScene, and what each says (an answer to a menu, the fingerprint of a menu) is carried to the other the way the room's line will carry it, a little late. The two
// games must play the same battle (the same fingerprint at every menu, whoever is slower), end with a win for one and a loss for the other, and leave the field and the memory as they were.
// Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md); tools/lab/battle_proof.mjs is the same proof without this code.
import { describe, expect, it } from "vitest";
import { TurnClock } from "./battleClock";
import { BattleScene, appTableOf, type BattleEvent, type BattleSetup, BATTLE_SCRATCH_BYTES } from "./battleScene";
import { GameReader } from "./gameReader";
import { READER_GAMES } from "./games";
import { BIT } from "./input";
import { PARTY_SIZE, crypt } from "./pokemonBytes";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  core: { _runFrame(draw: number, keys: number, touched: number, x: number, y: number): void };
  frames(count: number, keys?: number, draw?: number): void;
  png(path: string): void;
  peek(address: number, length: number): Uint8Array;
  poke(address: number, bytes: Uint8Array): void;
  u32(address: number): number;
}

/** A party Pokémon with this many hit points now (its battle half is encrypted with its personality value). */
function withHp(mon: Uint8Array, hp: number): Uint8Array {
  const out = mon.slice();
  const pid = (out[0] | (out[1] << 8) | (out[2] << 16) | (out[3] << 24)) >>> 0;
  const plain = crypt(out.subarray(136, 236), pid);
  plain[6] = hp & 255;
  plain[7] = hp >> 8;
  out.set(crypt(plain, pid), 136);
  return out;
}

/** In the party menu, some frames after the game asked, the cursor is on the Pokémon that fainted: Right once, then A to choose the next one and A to send it out. */
const partyKeys = (since: number) => (since >= 80 && since < 84 ? 1 << BIT.right : (since >= 100 && since < 104) || (since >= 130 && since < 134) ? 1 << BIT.a : 0);

/** What a player does in one frame: keys held, or a tap on the bottom screen. */
interface Act {
  keys?: number;
  tap?: [number, number];
}
/** A player: from the menu the game is showing them (the command asked and the frames since) and the frame, what they do. */
type Script = (asked: { command: number; since: number } | null, frame: number) => Act;

const A = 1 << BIT.a;
/** The game's battle menus on the bottom screen, as the touch screen has them: FIGHT, BAG, RUN, POKéMON. */
const BUTTON = { fight: [128, 90], bag: [43, 153], run: [128, 153], pokemon: [213, 153] } as const;
/** Players read the messages and press A through them, as they would, each at their own pace; in the party menu the keys are the ones that choose the second Pokémon. */
const presser = (every: number, offset: number): Script => (asked, frame) => (asked?.command === 18 ? { keys: partyKeys(asked.since) } : { keys: (frame + offset) % every < 4 ? A : 0 });
/** The menu is up (a little over a second after the game asked): one press or tap, held for three frames. */
const when = (asked: { since: number } | null, at: number) => !!asked && asked.since >= at && asked.since < at + 3;
/** In the party menu opened by choosing POKéMON on purpose (the cursor starts on the Pokémon in battle, and keys land on it): touch the second Pokémon and then SHIFT. */
const touchParty = (base: Script): Script => (asked, frame) => (asked?.command === 18 ? (when(asked, 150) ? { tap: [195, 25] } : when(asked, 200) ? { tap: [128, 110] } : {}) : base(asked, frame));
/** A player who does `first` once, at the first menu of the kind `command` (a tap on a button, or a key), and otherwise presses A through. */
const once = (base: Script, command: number, act: Act): Script => {
  let state: "waiting" | "acting" | "done" = "waiting";
  return (asked, frame) => {
    if (asked?.command === command && state !== "done") {
      if (when(asked, 120)) {
        state = "acting";
        return act;
      }
      return state === "acting" ? (state = "done", base(asked, frame)) : {};
    }
    // The menu changed after the act: it is done.
    if (state === "acting") state = "done";
    return base(asked, frame);
  };
};

interface Side {
  name: "host" | "guest";
  g: Lab;
  scene: BattleScene;
  events: BattleEvent[];
  checks: Record<string, number>;
  answers: number[];
  result: number;
  done: boolean;
  failed: string;
  commands: number[];
}

async function play(options: { seed: number; hp: [number[], number[]]; latency: number; slowGuest?: number; guestScript?: Script }) {
  const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab> };
  const sides: Side[] = [];
  let setup: BattleSetup | null = null;
  const queue: { at: number; to: number; ask: number; word: number }[] = [];
  let frame = 0;
  for (const [index, name] of (["host", "guest"] as const).entries()) {
    const g = await lab.boot();
    g.frames(90, 0, 1);
    const reader = new GameReader((address, length) => g.peek(address, length), READER_GAMES);
    const base = reader.saveBase()!;
    const game = base.game;
    const ram = { read: (address: number, length: number) => g.peek(address, length), write: (address: number, bytes: Uint8Array) => { g.poke(address, bytes); return true; } };
    const fieldSystem = () => g.u32(g.u32(game.basePointer) + game.position!.field_system) >>> 0;
    const table = { ...game.scene!, fieldTask: game.trade!.field_task };
    expect(game.battle).not.toBeNull();
    const app = appTableOf(game.screens);
    expect(app).not.toBeNull();
    expect(BattleScene.supported(ram, game.battle!, table)).toBe(true);
    if (!setup) {
      // What both pages build from the bytes they exchanged: the same two parties and trainers, the host's first.
      const mon = ram.read(base.save + game.fields.party[0], PARTY_SIZE)!.slice();
      const trainer = g.peek(base.save + game.fields.trainer[0], 32).slice();
      const guestTrainer = trainer.slice();
      [0x134, 0x149, 0x14a, 0x14a, 0xffff, 0xffff, 0xffff, 0xffff].forEach((c, i) => { guestTrainer[2 * i] = c & 255; guestTrainer[2 * i + 1] = c >> 8; });
      guestTrainer[24] ^= 1;
      const party = (hps: number[]) => hps.map((hp) => withHp(mon, hp));
      setup = { role: "host", seed: options.seed, parties: [party(options.hp[0]), party(options.hp[1])], trainers: [trainer, guestTrainer] };
    }
    const side: Side = { name, g, scene: null as unknown as BattleScene, events: [], checks: {}, answers: [], result: 0, done: false, failed: "", commands: [] };
    const emit = (event: BattleEvent) => {
      side.events.push(event);
      if (event.kind === "check") side.checks[`${event.battler}:${event.ask}`] = event.hash;
      if (event.kind === "answer") { side.answers.push(event.word); queue.push({ at: frame + options.latency + (name === "host" ? 0 : options.slowGuest ?? 0), to: 1 - index, ask: event.ask, word: event.word }); }
      if (event.kind === "ended") side.result = event.result;
      if (event.kind === "done") side.done = true;
      if (event.kind === "failed") side.failed = event.why;
    };
    side.scene = new BattleScene(ram, game.battle!, table, app!, fieldSystem);
    const started = side.scene.begin({ ...setup, role: name }, emit);
    expect(started).toEqual({ ok: true, why: "" });
    sides.push(side);
  }
  const limit = 16_000;
  for (; frame < limit && !sides.every((side) => side.done || side.failed); frame++) {
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i].at <= frame) { sides[queue[i].to].scene.partnerAnswered(queue[i].ask, queue[i].word); queue.splice(i, 1); }
    }
    for (const side of sides) {
      side.scene.next();
      const asked = side.scene.ownAsk;
      if (asked && !side.commands.includes(asked.command)) side.commands.push(asked.command);
      const act = (side.name === "guest" ? options.guestScript ?? presser(27, 11) : presser(20, 0))(asked, frame);
      if (act.tap) side.g.core._runFrame(0, 0, 1, act.tap[0], act.tap[1]);
      else side.g.frames(1, act.keys ?? 0, 0);
    }
  }
  if (env.SOULLINK_OUT) for (const side of sides) side.g.png(`${env.SOULLINK_OUT}/battle-${side.name}-${options.seed.toString(16)}-${frame}.png`);
  return { sides, frame };
}

describe.skipIf(!ready)("a battle between two players (the real game, both sides through battleScene.ts)", () => {
  const cases = [
    { name: "one Pokémon each, every turn a speed tie, a little late", seed: 0x12345678, hp: [[7], [7]] as [number[], number[]], latency: 6 },
    { name: "one Pokémon each, another seed, the guest's words a second late", seed: 0x9e3779b9, hp: [[7], [7]] as [number[], number[]], latency: 6, slowGuest: 60 },
    { name: "two Pokémon each: the one that faints is replaced through the party menu", seed: 0x12345678, hp: [[10, 5], [3, 5]] as [number[], number[]], latency: 6, sees: [18] },
    // The guest backs out of the move menu with B (the answer is the game's "cancel", 255) and fights on.
    { name: "the guest backs out of a move menu", seed: 0x12345678, hp: [[7], [7]] as [number[], number[]], latency: 6, guestScript: once(presser(27, 11), 15, { keys: 1 << BIT.b }), sees: [15], said: [255] },
    // The guest chooses POKéMON on purpose (command 3) and sends the second one out.
    { name: "the guest switches Pokémon on purpose", seed: 0x12345678, hp: [[7, 7], [7, 7]] as [number[], number[]], latency: 6, guestScript: touchParty(once(presser(27, 11), 14, { tap: [...BUTTON.pokemon] })), sees: [18], said: [3, 2] },
    // The guest chooses RUN: under the battle's frontier bit the game asks whether to forfeit (a yes or no), and the answer ends the battle for both.
    { name: "the guest runs (forfeits)", seed: 0x12345678, hp: [[7], [7]] as [number[], number[]], latency: 6, guestScript: once(once(presser(27, 11), 14, { tap: [...BUTTON.run] }), 19, { keys: A }), sees: [19], said: [4], forfeit: true },
  ];
  for (const one of cases) {
    it(`plays the same battle on both machines: ${one.name}`, { timeout: 900_000 }, async () => {
      const { sides, frame } = await play(one);
      const [host, guest] = sides;
      console.log(`${one.name}: ${frame} frames; menus seen ${Object.keys(host.checks).length} and ${Object.keys(guest.checks).length}; answers given ${host.answers.length} and ${guest.answers.length}; kinds of menu ${host.commands.join(",")} and ${guest.commands.join(",")}; the guest said ${guest.answers.join(",")}; results ${host.result} and ${guest.result}${host.failed || guest.failed ? `; failed: ${host.failed} / ${guest.failed}` : ""}`);
      expect(host.failed).toBe("");
      expect(guest.failed).toBe("");
      expect(host.done && guest.done).toBe(true);
      // The same menus in the same order, with the same state of the battle at each.
      expect(Object.keys(host.checks).length).toBeGreaterThanOrEqual(one.forfeit ? 2 : 8);
      expect(guest.checks).toEqual(host.checks);
      // What each said was what the other was told: one list of answers each way, and every one used.
      expect(host.answers.length).toBeGreaterThan(0);
      // The party menu (18) came up for whoever's Pokémon fainted, and was answered and carried like the others.
      for (const command of one.sees ?? []) expect(host.commands.includes(command) || guest.commands.includes(command)).toBe(true);
      for (const word of one.said ?? []) expect(guest.answers.includes(word)).toBe(true);
      // Each machine's result is its own: a win for one is a loss for the other.
      if (!one.forfeit) expect([host.result, guest.result].sort()).toEqual([1, 2]);
      for (const side of sides) {
        // The turn clock (battleClock.ts), fed what the scene said as the page's worker feeds it: every answer of the player's is told as decided, and a battle played to its end leaves no
        // side on the clock (every turn, the move menu's cancel and the party menu's replacement included, ended with a final answer).
        expect(side.events.filter((event) => event.kind === "decided" && event.mine).length).toBe(side.answers.length);
        const clock = new TurnClock(undefined, undefined, side.name === "guest" ? ["own", "their"] : ["their", "own"]);
        for (const event of side.events) {
          if (event.kind === "asked") clock.asked(event.mine ? "own" : "their", 0);
          if (event.kind === "decided") clock.decided(event.mine ? "own" : "their", event.final, 0);
          if (event.kind === "ended") break;
        }
        if (!one.forfeit) expect(clock.shown(0)).toBeNull();
      }
      for (const side of sides) {
        // The field is the player's again and nothing of the battle's memory is left.
        const game = new GameReader((address, length) => side.g.peek(address, length), READER_GAMES).saveBase()!.game;
        const field = side.g.u32(side.g.u32(game.basePointer) + game.position!.field_system) >>> 0;
        expect(side.g.u32(field + game.trade!.field_task)).toBe(0);
        expect(Array.from(side.g.peek(game.scene!.scratch, BATTLE_SCRATCH_BYTES)).every((byte) => byte === 0)).toBe(true);
        expect(side.scene.active).toBe(false);
      }
    });
  }
});
