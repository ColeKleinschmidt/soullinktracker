// The trade's writes on the real game, through the game's own save. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md): it runs the emulator core in
// Node, writes with tradeStorage.ts, saves through the game's own menu and boots a new game from the file it made.
import { describe, expect, it } from "vitest";
import { GameReader } from "./gameReader";
import { READER_GAMES } from "./games";
import { PARTY_SIZE, blockOrder, checksum, crypt } from "./pokemonBytes";
import { applyTrade, layoutFor, ownedPokemon, readSpot, type Ram } from "./tradeStorage";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  peek(address: number, length: number): Uint8Array;
  poke(address: number, bytes: Uint8Array): void;
  frames(count: number, keys?: number): void;
  save(): Uint8Array;
}

/** The same Pokémon under another PID (a new identity): the blocks move to where the new PID keeps them, the checksum is the same sum, and the party part is keyed by the PID. */
function rekey(party: Uint8Array, pid: number): Uint8Array {
  const out = party.slice();
  const view = new DataView(out.buffer);
  const oldPid = view.getUint32(0, true);
  const sum = view.getUint16(6, true);
  const stored = crypt(party.subarray(8, 136), sum);
  const from = blockOrder(oldPid), to = blockOrder(pid);
  const moved = new Uint8Array(128);
  for (let letter = 0; letter < 4; letter++) moved.set(stored.subarray(from[letter] * 32, (from[letter] + 1) * 32), to[letter] * 32);
  expect(checksum(moved)).toBe(sum);
  view.setUint32(0, pid, true);
  out.set(crypt(moved, sum), 8);
  if (party.length >= PARTY_SIZE) out.set(crypt(crypt(party.subarray(136, PARTY_SIZE), oldPid), pid), 136);
  return out;
}

describe.skipIf(!ready)("a trade on the real game", () => {
  it("survives the game's own save and a fresh start", { timeout: 600_000 }, async () => {
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as {
      boot(options?: { save?: Uint8Array | null; state?: string | null }): Promise<Lab>;
      BIT: Record<string, number>;
    };
    const key = (name: string) => 1 << lab.BIT[name];
    const ramOf = (game: Lab): Ram => ({ read: (address, length) => game.peek(address, length), write: (address, bytes) => { game.poke(address, bytes); return true; } });

    const game = await lab.boot();
    game.frames(90);
    const reader = new GameReader((address, length) => game.peek(address, length), READER_GAMES);
    const base = reader.saveBase()!;
    const layout = layoutFor(base.game, base.save)!;
    const ram = ramOf(game);
    expect(reader.fieldIdle()).toBe(true);

    // The player has Pip, plus a second and a third Pokémon (re-keyed copies of Pip) in the party, and a fourth in box 1.
    const pip = ram.read(layout.party, PARTY_SIZE)!;
    const second = rekey(pip, 0x13572468), third = rekey(pip, 0x24681357), boxed = rekey(pip.subarray(0, 136), 0x0a0b0c0d), incoming = rekey(pip.subarray(0, 136), 0x31415926);
    ram.write(layout.party + PARTY_SIZE, second);
    ram.write(layout.party + 2 * PARTY_SIZE, third);
    ram.write(layout.partyHeader + 4, Uint8Array.of(3, 0, 0, 0));
    ram.write(layout.pc, boxed);
    const owned = ownedPokemon(ram, layout);
    expect(owned.map((one) => one.mon.key.slice(0, 8)).sort()).toEqual(["0a0b0c0d", "13572468", "24681357", "7170f37c"].sort());

    // Give away the second party Pokémon (the party closes up and the new one goes to the first free box slot), then the boxed one (swapped in place).
    const secondOwned = owned.find((one) => one.mon.key.startsWith("13572468"))!;
    const one = applyTrade(ram, layout, { spot: secondOwned.spot, raw: secondOwned.raw }, incoming);
    expect(one).toMatchObject({ ok: true });
    const boxedOwned = ownedPokemon(ram, layout).find((it) => it.mon.key.startsWith("0a0b0c0d"))!;
    const incoming2 = rekey(pip.subarray(0, 136), 0x27182818);
    expect(applyTrade(ram, layout, { spot: boxedOwned.spot, raw: boxedOwned.raw }, incoming2)).toMatchObject({ ok: true });
    expect(reader.fieldIdle()).toBe(true);

    // Save through the game's own menu: X, Save, then A through every question until it has written everything.
    const tap = (name: string, wait: number) => { game.frames(3, key(name)); game.frames(wait); };
    game.frames(3, key("x")); game.frames(40);
    for (let i = 0; i < 4; i++) tap("down", 14);
    for (let i = 0; i < 40; i++) tap("a", 90);
    const file = game.save();

    const fresh = await lab.boot({ save: file, state: null });
    const freshReader = new GameReader((address, length) => fresh.peek(address, length), READER_GAMES);
    let loaded = false;
    for (let i = 0; i < 600 && !loaded; i++) {
      fresh.frames(3, i % 2 ? key("a") : key("start")); fresh.frames(20);
      const at = freshReader.saveBase();
      loaded = !!at && ownedPokemon(ramOf(fresh), layoutFor(at.game, at.save)!).length > 0;
    }
    expect(loaded).toBe(true);
    const there = freshReader.saveBase()!;
    const after = ownedPokemon(ramOf(fresh), layoutFor(there.game, there.save)!).map((it) => `${it.spot.kind}:${it.mon.key.slice(0, 8)}`).sort();
    // Party: Pip and the third (the second went); boxes: the first one that came in (first free slot) and the second (in the boxed one's place).
    expect(after).toEqual(["box:27182818", "box:31415926", "party:24681357", "party:7170f37c"].sort());
    expect(readSpot(ramOf(fresh), layoutFor(there.game, there.save)!, { kind: "box", box: 0, slot: 0 })).toBeTruthy();
  });
});
