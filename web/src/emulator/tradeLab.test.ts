// A trade on the real game, all the way to the game file: the write into the party (tradeStorage.ts), the Pokédex entry, the game's own scene with its evolution (tradeScene.ts), the
// evolved Pokémon kept, the game saved through its own menu (partyView.ts), and then a NEW game started from that file holds it. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set
// (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { GameReader } from "./gameReader";
import { READER_GAMES } from "./games";
import { BIT } from "./input";
import { LookController } from "./partyView";
import { PARTY_SIZE, asReceived, blockOrder, checksum, crypt, readBoxMon } from "./pokemonBytes";
import { registerCaught } from "./pokedex";
import { TradeScene } from "./tradeScene";
import { applyTrade, keepShown, layoutFor, ownedPokemon, type Ram } from "./tradeStorage";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  core: { _getSymbol(id: number): number; HEAPU8: Uint8Array };
  peek(address: number, length: number): Uint8Array;
  poke(address: number, bytes: Uint8Array): void;
  u32(address: number): number;
  frames(count: number, keys?: number, draw?: number): void;
  save(): Uint8Array;
}

/** A party Pokémon under another identity (and species): the blocks move to where the new PID keeps them, and the battle half is keyed by the PID. */
function variant(party: Uint8Array, pid: number, species?: number): Uint8Array {
  const out = party.slice();
  const view = new DataView(out.buffer);
  const oldPid = view.getUint32(0, true);
  const stored = crypt(party.subarray(8, 136), view.getUint16(6, true));
  const from = blockOrder(oldPid), to = blockOrder(pid);
  const moved = new Uint8Array(128);
  for (let letter = 0; letter < 4; letter++) moved.set(stored.subarray(from[letter] * 32, (from[letter] + 1) * 32), to[letter] * 32);
  if (species) {
    moved[to[0] * 32] = species & 255;
    moved[to[0] * 32 + 1] = species >> 8;
  }
  const sum = checksum(moved);
  view.setUint32(0, pid, true);
  view.setUint16(6, sum, true);
  out.set(crypt(moved, sum), 8);
  out.set(crypt(crypt(party.subarray(136, PARTY_SIZE), oldPid), pid), 136);
  return out;
}

describe.skipIf(!ready)("a trade on the real game", () => {
  it("evolves, is saved by the game itself, and a new game from that file has it", { timeout: 600_000 }, async () => {
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(options?: { save?: Uint8Array | null; state?: string | null }): Promise<Lab> };
    const ramOf = (game: Lab): Ram => ({ read: (address, length) => game.peek(address, length), write: (address, bytes) => { game.poke(address, bytes); return true; } });
    const game = await lab.boot();
    game.frames(90, 0, 1);
    const reader = new GameReader((address, length) => game.peek(address, length), READER_GAMES);
    const base = reader.saveBase()!;
    const layout = layoutFor(base.game, base.save)!;
    const ram = ramOf(game);
    const table = base.game.scene!;
    const dex = base.save + table.pokedex;
    const fieldSystem = () => game.u32(game.u32(base.game.basePointer) + base.game.position!.field_system) >>> 0;
    const flags = () => ({ task: game.u32(fieldSystem() + base.game.trade!.field_task) >>> 0, running: game.u32(fieldSystem() + base.game.trade!.field_running_map) >>> 0 });

    // A second Pokémon to give away, and a Kadabra arriving.
    const pip = ram.read(layout.party, PARTY_SIZE)!.slice();
    ram.write(layout.party + PARTY_SIZE, variant(pip, 0x13572468));
    ram.write(layout.partyHeader + 4, Uint8Array.of(2, 0, 0, 0));
    const given = ownedPokemon(ram, layout).find((one) => one.mon.key.startsWith("13572468"))!;
    const sent = ram.read(layout.party + PARTY_SIZE, PARTY_SIZE)!.slice();
    const arriving = asReceived(variant(pip, 0x31415926, 64))!;
    expect(applyTrade(ram, layout, { spot: given.spot, raw: given.raw }, arriving.raw)).toMatchObject({ ok: true, slot: 1 });
    expect(registerCaught(ram, dex, arriving.species, arriving.female)).toBe(true);

    const scene = new TradeScene(ram, { ...table, fieldTask: base.game.trade!.field_task }, fieldSystem);
    let out: Uint8Array | null = null;
    expect(scene.begin({ sent, received: arriving.raw, trainer: game.peek(base.save + base.game.fields.trainer[0], 0x20).slice(), background: 0 }, (mon) => { out = mon; }).ok).toBe(true);
    for (let frame = 0; scene.active && frame < 20_000; frame++) {
      scene.next();
      game.frames(1, frame % 40 < 4 ? 1 << BIT.a : 0, 1);
    }
    expect(keepShown(ram, layout, 1, arriving.raw, out!)).toEqual({ species: 65, evolved: true });

    // Saved through the game's own menu.
    const picture = () => { const at = game.core._getSymbol(4); return game.core.HEAPU8.subarray(at, at + 256 * 384 * 4); };
    const saver = new LookController({ look: base.game.look!, ram, layout, bag: { address: base.save + base.game.fields.bag[0], length: base.game.fields.bag[1] }, flags, picture });
    let saved: { ok: boolean; why: string } | null = null;
    expect(saver.save((outcome) => { saved = outcome; }).ok).toBe(true);
    for (let i = 0; i < 5000 && saver.active; i++) {
      const step = saver.next(0);
      game.frames(1, step.control ? step.keys : 0, 1);
    }
    expect(saved).toEqual({ ok: true, why: "" });
    const file = game.save();

    // A new game from that file.
    const fresh = await lab.boot({ save: file, state: null });
    const freshReader = new GameReader((address, length) => fresh.peek(address, length), READER_GAMES);
    let loaded = false;
    for (let i = 0; i < 600 && !loaded; i++) {
      fresh.frames(3, i % 2 ? 1 << BIT.a : 1 << BIT.start);
      fresh.frames(20);
      const at = freshReader.saveBase();
      loaded = !!at && ownedPokemon(ramOf(fresh), layoutFor(at.game, at.save)!).length > 0;
    }
    expect(loaded).toBe(true);
    const there = freshReader.saveBase()!;
    const thereLayout = layoutFor(there.game, there.save)!;
    const species = [0, 1].map((slot) => { const read = readBoxMon(fresh.peek(thereLayout.party + slot * PARTY_SIZE, 136)); return read.kind === "mon" ? read.mon.species : null; });
    expect(species).toEqual([393, 65]);
    // Seen and caught: the one that arrived, and what it became.
    const bit = (array: number, one: number) => (fresh.peek(there.save + there.game.scene!.pokedex + array + ((one - 1) >> 3), 1)[0] >> ((one - 1) & 7)) & 1;
    for (const one of [64, 65]) expect([bit(0x04, one), bit(0x44, one)], `Pokédex ${one}`).toEqual([1, 1]);
  });
});
