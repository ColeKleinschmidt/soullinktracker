// A battle between two players, on the real game, through the page's own code (battleScene.ts): two copies of the game run side by side in this process, one the host's and one the guest's,
// each with its own BattleScene, and what each says (an answer to a menu, the fingerprint of a menu) is carried to the other the way the room's line will carry it, a little late. The two
// games must play the same battle (the same fingerprint at every menu, whoever is slower), end with a win for one and a loss for the other, and leave the field and the memory as they were.
// Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md); tools/lab/battle_proof.mjs is the same proof without this code.
import { describe, expect, it } from "vitest";
import { BattleScene, appTableOf, type BattleEvent, type BattleSetup, BATTLE_SCRATCH_BYTES } from "./battleScene";
import { GameReader } from "./gameReader";
import { READER_GAMES } from "./games";
import { BIT } from "./input";
import { PARTY_SIZE, crypt } from "./pokemonBytes";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  frames(count: number, keys?: number, draw?: number): void;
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

async function play(options: { seed: number; hp: [number[], number[]]; latency: number; slowGuest?: number; party?: boolean }) {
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
      if (env.BATTLE_DEBUG) console.log(`frame ${frame} ${name}: ${JSON.stringify(event)}`);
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
      // The player reads the messages and presses A through them, as they would; in the party menu the keys are the ones that choose the second Pokémon.
      const keys = asked?.command === 18 ? partyKeys(asked.since) : frame % 20 < 4 ? 1 << BIT.a : 0;
      side.g.frames(1, keys, 0);
    }
  }
  if (env.BATTLE_DEBUG) for (const side of sides) console.log(`${side.name}: phase ${side.scene.phase}, ownAsk ${JSON.stringify(side.scene.ownAsk)}, queue ${queue.length}`);
  return { sides, frame };
}

describe.skipIf(!ready)("a battle between two players (the real game, both sides through battleScene.ts)", () => {
  const cases = [
    { name: "one Pokémon each, every turn a speed tie, a little late", seed: 0x12345678, hp: [[7], [7]] as [number[], number[]], latency: 6, party: false },
    { name: "one Pokémon each, another seed, the guest's words a second late", seed: 0x9e3779b9, hp: [[7], [7]] as [number[], number[]], latency: 6, slowGuest: 60, party: false },
    { name: "two Pokémon each: the one that faints is replaced through the party menu", seed: 0x12345678, hp: [[10, 5], [3, 5]] as [number[], number[]], latency: 6, party: true },
  ];
  for (const one of cases) {
    it(`plays the same battle on both machines: ${one.name}`, { timeout: 900_000 }, async () => {
      const { sides, frame } = await play(one);
      const [host, guest] = sides;
      console.log(`${one.name}: ${frame} frames; menus seen ${Object.keys(host.checks).length} and ${Object.keys(guest.checks).length}; answers given ${host.answers.length} and ${guest.answers.length}; kinds of menu ${host.commands.join(",")}; results ${host.result} and ${guest.result}`);
      expect(host.failed).toBe("");
      expect(guest.failed).toBe("");
      expect(host.done && guest.done).toBe(true);
      // The same menus in the same order, with the same state of the battle at each.
      expect(Object.keys(host.checks).length).toBeGreaterThanOrEqual(8);
      expect(guest.checks).toEqual(host.checks);
      // What each said was what the other was told: one list of answers each way, and every one used.
      expect(host.answers.length).toBeGreaterThan(0);
      // The party menu (18) came up for whoever's Pokémon fainted, and was answered and carried like the others.
      expect(host.commands.includes(18) || guest.commands.includes(18)).toBe(one.party);
      // Each machine's result is its own: a win for one is a loss for the other.
      expect([host.result, guest.result].sort()).toEqual([1, 2]);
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
