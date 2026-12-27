// The game's own trade animation and evolution (tradeScene.ts) on the real game: a plain trade, a trade evolution, an Everstone that stops one, an item used up by one; and afterwards
// the game is whole: it runs on, its menus open, it saves through its own menu (partyView.ts "save") and a save state goes and comes back. Skipped unless SOULLINK_ROM and SOULLINK_STATE
// are set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { GameReader } from "./gameReader";
import { READER_GAMES } from "./games";
import { BIT } from "./input";
import { LookController } from "./partyView";
import { PARTY_SIZE, asReceived, blockOrder, checksum, crypt, readBoxMon } from "./pokemonBytes";
import { registerCaught } from "./pokedex";
import { TradeScene, SCRATCH_BYTES } from "./tradeScene";
import { layoutFor } from "./tradeStorage";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  core: { _getSymbol(id: number): number; HEAPU8: Uint8Array; _stateSave(level: number): number; _stateGetPointer(size: number): number; _stateLoad(size: number): number };
  frames(count: number, keys?: number, draw?: number): void;
  peek(address: number, length: number): Uint8Array;
  poke(address: number, bytes: Uint8Array): void;
  u32(address: number): number;
  png(path: string): void;
}

/** A party Pokémon as another species, holding an item (made from the save's first one), and an Egg if asked. */
function variant(mon: Uint8Array, species: number, item: number, pid: number, egg = false): Uint8Array {
  const out = mon.slice();
  const oldPid = (out[0] | (out[1] << 8) | (out[2] << 16) | (out[3] << 24)) >>> 0;
  const stored = crypt(out.subarray(8, 136), out[6] | (out[7] << 8));
  const from = blockOrder(oldPid);
  const to = blockOrder(pid);
  const moved = new Uint8Array(128);
  for (let letter = 0; letter < 4; letter++) moved.set(stored.subarray(from[letter] * 32, from[letter] * 32 + 32), to[letter] * 32);
  const a = to[0] * 32;
  moved[a] = species & 255;
  moved[a + 1] = species >> 8;
  moved[a + 2] = item & 255;
  moved[a + 3] = item >> 8;
  // The Egg flag is bit 30 of the word of individual values, in the second block.
  if (egg) moved[to[1] * 32 + 0x10 + 3] |= 0x40;
  const sum = checksum(moved);
  out[0] = pid & 255; out[1] = (pid >>> 8) & 255; out[2] = (pid >>> 16) & 255; out[3] = (pid >>> 24) & 255;
  out[6] = sum & 255;
  out[7] = sum >> 8;
  out.set(crypt(moved, sum), 8);
  out.set(crypt(crypt(mon.subarray(136, 236), oldPid), pid), 136);
  return out;
}

const heldItem = (mon: Uint8Array) => {
  const stored = crypt(mon.subarray(8, 136), mon[6] | (mon[7] << 8));
  const pid = (mon[0] | (mon[1] << 8) | (mon[2] << 16) | (mon[3] << 24)) >>> 0;
  const a = blockOrder(pid)[0] * 32;
  return stored[a + 2] | (stored[a + 3] << 8);
};
const speciesOf = (mon: Uint8Array) => {
  const read = readBoxMon(mon.subarray(0, 136));
  return read.kind === "mon" ? read.mon.species : null;
};

const EVERSTONE = 229;
const METAL_COAT = 233;
const CASES = [
  { name: "Kadabra evolves", species: 64, item: 0, becomes: 65, keeps: 0 },
  // Machoke, not Kadabra: the game evolves a Kadabra even holding an Everstone (pokeplatinum, src/pokemon.c).
  { name: "an Everstone stops Machoke", species: 67, item: EVERSTONE, becomes: 67, keeps: EVERSTONE },
  { name: "Scyther uses up its Metal Coat", species: 123, item: METAL_COAT, becomes: 212, keeps: 0 },
  { name: "Pikachu just arrives", species: 25, item: 0, becomes: 25, keeps: 0 },
  // Eggs are traded in the Union Room too: an Egg arrives as an Egg and is not entered in the Pokédex. (A forged Kadabra Egg does evolve in the game's own scene, but an Egg is
  // always the first stage of its line, and no first stage evolves by trade without an item, which an Egg cannot hold.)
  { name: "an Egg arrives", species: 25, item: 0, becomes: 25, keeps: 0, egg: true },
  { name: "an Egg is given away", species: 25, item: 0, becomes: 25, keeps: 0, giveEgg: true },
];

describe.skipIf(!ready)("the game's own trade and evolution (the real game)", () => {
  for (const [index, one] of CASES.entries()) {
    it(`plays the whole scene: ${one.name}`, { timeout: 300_000 }, async () => {
      const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab> };
      const g = await lab.boot();
      g.frames(90, 0, 1);
      const reader = new GameReader((address, length) => g.peek(address, length), READER_GAMES);
      const base = reader.saveBase()!;
      const layout = layoutFor(base.game, base.save)!;
      const table = { ...base.game.scene!, fieldTask: base.game.trade!.field_task };
      const ram = { read: (address: number, length: number) => g.peek(address, length), write: (address: number, bytes: Uint8Array) => { g.poke(address, bytes); return true; } };
      const fieldSystem = () => g.u32(g.u32(base.game.basePointer) + base.game.position!.field_system) >>> 0;
      const flags = () => ({ task: g.u32(fieldSystem() + base.game.trade!.field_task) >>> 0, running: g.u32(fieldSystem() + base.game.trade!.field_running_map) >>> 0 });
      expect(TradeScene.supported(ram, table)).toBe(true);
      const own = ram.read(layout.party, PARTY_SIZE)!.slice();
      const arriving = asReceived(variant(own, one.species, one.item, 0x0badf00d + index, one.egg))!;
      // What goes away: the player's own first Pokémon, made an Egg for the case that gives one.
      const given = one.giveEgg ? variant(own, speciesOf(own)!, heldItem(own), (own[0] | (own[1] << 8) | (own[2] << 16) | (own[3] << 24)) >>> 0, true) : own;
      const trainer = g.peek(base.save + base.game.fields.trainer[0], 0x20).slice();
      const scene = new TradeScene(ram, table, fieldSystem);
      let result: Uint8Array | null = null;
      expect(scene.begin({ sent: given, received: arriving.raw, trainer, background: 0 }, (mon) => { result = mon; })).toEqual({ ok: true, why: "" });
      let frames = 0;
      let shots = 0;
      for (; scene.active && frames < 20_000; frames++) {
        scene.next();
        // The player reads the messages and presses A through them, as they would.
        g.frames(1, frames % 40 < 4 ? 1 << BIT.a : 0, 1);
        if (env.SOULLINK_OUT && frames % 600 === 300) g.png(`${env.SOULLINK_OUT}/scene-${index}-${shots++}.png`);
      }
      expect(scene.active).toBe(false);
      expect(result).not.toBeNull();
      console.log(`${one.name}: ${frames} frames; came out species ${speciesOf(result!)} holding ${heldItem(result!)}`);
      expect(speciesOf(result!)).toBe(one.becomes);
      expect(heldItem(result!)).toBe(one.keeps);
      const hatched = readBoxMon(result!.subarray(0, 136));
      expect(hatched.kind === "mon" && hatched.mon.isEgg).toBe(!!one.egg);
      // The player's party was never touched, the field is theirs again, and nothing of the copies is left behind.
      expect(Array.from(ram.read(layout.party, PARTY_SIZE)!)).toEqual(Array.from(own));
      expect(flags()).toEqual({ task: 0, running: 1 });
      expect(ram.read(table.scratch, SCRATCH_BYTES)!.every((byte) => byte === 0)).toBe(true);
      // The game is whole: it runs on, saves through its own menu, and a save state goes out and comes back.
      g.frames(600, 0, 1);
      const picture = () => { const at = g.core._getSymbol(4); return g.core.HEAPU8.subarray(at, at + 256 * 384 * 4); };
      const look = new LookController({ look: base.game.look!, ram, layout, bag: { address: base.save + base.game.fields.bag[0], length: base.game.fields.bag[1] }, flags, picture });
      let saved: { ok: boolean; why: string } | null = null;
      const saveMemory = () => { const core = g.core as unknown as { _savGetSize(): number; _savGetPointer(n: number): number; HEAPU8: Uint8Array }; const at = core._savGetPointer(0); return core.HEAPU8.slice(at, at + core._savGetSize()); };
      const savedBefore = saveMemory();
      expect(look.save((outcome) => { saved = outcome; }).ok).toBe(true);
      for (let i = 0; i < 5000 && look.active; i++) {
        const step = look.next(0);
        g.frames(1, step.control ? step.keys : 0, 1);
      }
      expect(saved).toEqual({ ok: true, why: "" });
      const savedAfter = saveMemory();
      expect(savedAfter.length).toBeGreaterThan(0);
      expect(savedAfter.some((byte, i) => byte !== savedBefore[i])).toBe(true);
      const size = g.core._stateSave(0);
      const at = g.core._stateGetPointer(0);
      const state = g.core.HEAPU8.slice(at, at + size);
      g.frames(60, 1 << BIT.down, 1);
      const to = g.core._stateGetPointer(state.length);
      g.core.HEAPU8.set(state, to);
      expect(g.core._stateLoad(state.length)).toBe(1);
      g.frames(30, 0, 1);
      expect(flags()).toEqual({ task: 0, running: 1 });
      // The Pokédex takes an entry the way the game's own does.
      const dex = base.save + base.game.scene!.pokedex;
      if (!one.egg) expect(registerCaught(ram, dex, one.becomes, arriving.female)).toBe(true);
    });
  }
});
