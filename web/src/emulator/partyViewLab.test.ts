// The other player's party in the game's own Pokémon menu, on the real game: the controller opens the Start menu, goes to POKéMON, writes the party, the game's party screen comes up,
// and when the player leaves it the player's own party and bag are back to the byte. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { GameReader } from "./gameReader";
import { READER_GAMES } from "./games";
import { BIT } from "./input";
import { LookController, bottomIsBlue, readOwnParty } from "./partyView";
import { PARTY_SIZE, blockOrder, checksum, crypt } from "./pokemonBytes";
import { layoutFor } from "./tradeStorage";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  core: { _getSymbol(id: number): number; HEAPU8: Uint8Array };
  frames(count: number, keys?: number, draw?: number): void;
  peek(address: number, length: number): Uint8Array;
  poke(address: number, bytes: Uint8Array): void;
  u32(address: number): number;
  png(path: string): void;
}

/** The same Pokémon as another species (the checksum and the encryption made again), so that what the screen shows is visibly not the player's. */
function asSpecies(mon: Uint8Array, species: number): Uint8Array {
  const out = mon.slice();
  const pid = (out[0] | (out[1] << 8) | (out[2] << 16) | (out[3] << 24)) >>> 0;
  const stored = crypt(out.subarray(8, 136), out[6] | (out[7] << 8));
  const at = blockOrder(pid)[0] * 32;
  stored[at] = species & 255;
  stored[at + 1] = species >> 8;
  const sum = checksum(stored);
  out[6] = sum & 255;
  out[7] = sum >> 8;
  out.set(crypt(stored, sum), 8);
  return out;
}

describe.skipIf(!ready)("looking at another party in the game's own screens (the real game)", () => {
  it("shows it in the game's party screen and puts the player's party and bag back to the byte", { timeout: 240_000 }, async () => {
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab> };
    const g = await lab.boot();
    g.frames(90, 0, 1);
    const reader = new GameReader((address, length) => g.peek(address, length), READER_GAMES);
    const base = reader.saveBase()!;
    const layout = layoutFor(base.game, base.save)!;
    const ram = { read: (address: number, length: number) => g.peek(address, length), write: (address: number, bytes: Uint8Array) => { g.poke(address, bytes); return true; } };
    const own = readOwnParty(ram, layout)!;
    expect(own).not.toBeNull();
    const bag = { address: base.save + base.game.fields.bag[0], length: base.game.fields.bag[1] };
    const partyBefore = g.peek(layout.partyHeader, 8 + layout.partySlots * PARTY_SIZE);
    const bagBefore = g.peek(bag.address, bag.length);
    // Another party: the player's own first Pokémon, as an Eevee.
    const theirs = new Uint8Array(own.length);
    theirs[0] = own[0];
    theirs.set(asSpecies(own.subarray(1, 1 + PARTY_SIZE), 133), 1);
    theirs.set(own.subarray(1 + PARTY_SIZE), 1 + PARTY_SIZE);

    const savePointer = () => g.u32(base.game.basePointer);
    const fieldSystem = () => g.u32(savePointer() + base.game.position!.field_system);
    const host = {
      ram,
      layout,
      bag,
      flags: () => { const field = fieldSystem(); return field ? { task: g.u32(field + base.game.trade!.field_task), running: g.u32(field + base.game.trade!.field_running_map) } : null; },
      picture: () => { const at = g.core._getSymbol(4); return g.core.HEAPU8.subarray(at, at + 256 * 384 * 4); },
    };
    const look = new LookController(host);
    let outcome: { ok: boolean; why: string } | null = null;
    expect(look.begin(theirs, (o) => { outcome = o; }).ok).toBe(true);
    let viewingAt = -1;
    let wasSwappedBeforeViewing = false;
    const phase = () => look.phase as string;
    for (let frame = 0; frame < 1500 && phase() !== "viewing"; frame++) {
      const step = look.next();
      g.frames(1, step.control ? step.keys : 0, 1);
      if (phase() === "viewing" && viewingAt < 0) viewingAt = frame;
      if (look.swapped && phase() !== "opening" && phase() !== "viewing") wasSwappedBeforeViewing = true;
    }
    expect(phase()).toBe("viewing");
    expect(wasSwappedBeforeViewing).toBe(false);
    // The game's own party screen is up with the other party in memory.
    g.frames(60, 0, 1);
    expect(bottomIsBlue(host.picture())).toBe(true);
    expect(Array.from(g.peek(layout.party, 8))).not.toEqual(Array.from(partyBefore.subarray(8, 16)));
    if (env.SOULLINK_OUT) g.png(`${env.SOULLINK_OUT}/look-party.png`);
    // The player opens the summary and comes back out of every screen with B.
    const press = (button: keyof typeof BIT, hold = 6, wait = 60) => { g.frames(hold, 1 << BIT[button], 1); g.frames(wait, 0, 1); };
    press("a"); press("a", 6, 120);
    if (env.SOULLINK_OUT) g.png(`${env.SOULLINK_OUT}/look-summary.png`);
    expect(look.swapped).toBe(true);
    for (let i = 0; i < 6 && look.active; i++) {
      press("b", 6, 50);
      for (let k = 0; k < 20 && look.active; k++) { const step = look.next(); g.frames(1, step.control ? step.keys : 0, 1); }
    }
    for (let k = 0; k < 120 && look.active; k++) { const step = look.next(); g.frames(1, step.control ? step.keys : 0, 1); }
    expect(look.active).toBe(false);
    expect(outcome).toEqual({ ok: true, why: "" });
    expect(look.swapped).toBe(false);
    // Back to the byte.
    expect(Array.from(g.peek(layout.partyHeader, 8 + layout.partySlots * PARTY_SIZE))).toEqual(Array.from(partyBefore));
    expect(Array.from(g.peek(bag.address, bag.length))).toEqual(Array.from(bagBefore));
  });
});
