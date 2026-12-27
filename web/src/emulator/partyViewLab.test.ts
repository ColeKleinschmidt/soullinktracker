// The other player's party in the game's own Pokémon menu, on the real game: the controller opens the Start menu, goes to POKéMON, writes the party, the game's party screen comes up,
// and when the player leaves it the player's own party and bag are back to the byte. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { GameReader } from "./gameReader";
import { READER_GAMES } from "./games";
import { BIT } from "./input";
import { LookController, bottomIsBlue, partyCursor, partyListShowing, readOwnParty, readStartMenu, submenuOpen, submenuShowing, switchingMoves } from "./partyView";
import { PARTY_SIZE, blockOrder, checksum, crypt } from "./pokemonBytes";
import { layoutFor } from "./tradeStorage";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  core: { _getSymbol(id: number): number; HEAPU8: Uint8Array; _runFrame(draw: number, keys: number, touched: number, x: number, y: number): void };
  frames(count: number, keys?: number, draw?: number): void;
  peek(address: number, length: number): Uint8Array;
  poke(address: number, bytes: Uint8Array): void;
  u32(address: number): number;
  png(path: string): void;
}

/** The same Pokémon as another species with these moves (the checksum and the encryption made again), so that what the screen shows is visibly not the player's. */
function asSpecies(mon: Uint8Array, species: number, moves: number[]): Uint8Array {
  const out = mon.slice();
  const pid = (out[0] | (out[1] << 8) | (out[2] << 16) | (out[3] << 24)) >>> 0;
  const stored = crypt(out.subarray(8, 136), out[6] | (out[7] << 8));
  const [a, b] = blockOrder(pid).map((block) => block * 32);
  stored[a] = species & 255;
  stored[a + 1] = species >> 8;
  for (let i = 0; i < 4; i++) {
    stored[b + i * 2] = (moves[i] ?? 0) & 255;
    stored[b + i * 2 + 1] = (moves[i] ?? 0) >> 8;
    stored[b + 8 + i] = moves[i] ? 10 : 0;
  }
  const sum = checksum(stored);
  out[6] = sum & 255;
  out[7] = sum >> 8;
  out.set(crypt(stored, sum), 8);
  return out;
}

/** The first Pokémon's four moves as the party memory has them now. */
function movesOf(mon: Uint8Array): number[] {
  const pid = (mon[0] | (mon[1] << 8) | (mon[2] << 16) | (mon[3] << 24)) >>> 0;
  const stored = crypt(mon.subarray(8, 136), mon[6] | (mon[7] << 8));
  const b = blockOrder(pid)[1] * 32;
  return [0, 1, 2, 3].map((i) => stored[b + i * 2] | (stored[b + i * 2 + 1] << 8));
}

describe.skipIf(!ready)("looking at another party in the game's own screens (the real game)", () => {
  it("shows only the game's party and summary screens, changes nothing, and puts the player's party and bag back to the byte", { timeout: 240_000 }, async () => {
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
    // Another party: the player's own first Pokémon as an Eevee that knows field moves (which the submenu would offer, if the player ever saw it).
    const theirs = new Uint8Array(own.length);
    theirs[0] = own[0];
    theirs.set(asSpecies(own.subarray(1, 1 + PARTY_SIZE), 133, [15, 19, 33, 57]), 1);
    theirs.set(own.subarray(1 + PARTY_SIZE), 1 + PARTY_SIZE);

    const savePointer = () => g.u32(base.game.basePointer);
    const fieldSystem = () => g.u32(savePointer() + base.game.position!.field_system);
    const picture = () => { const at = g.core._getSymbol(4); return g.core.HEAPU8.subarray(at, at + 256 * 384 * 4); };
    const host = {
      look: base.game.look!,
      ram,
      layout,
      bag,
      flags: () => { const field = fieldSystem(); return field ? { task: g.u32(field + base.game.trade!.field_task), running: g.u32(field + base.game.trade!.field_running_map) } : null; },
      picture,
    };
    const look = new LookController(host);
    let outcome: { ok: boolean; why: string } | null = null;
    const seen: string[] = [];
    let frames = 0;
    /** One frame as the worker runs it, with the buttons the player holds. */
    const frame = (keys = 0) => {
      const step = look.next(keys);
      g.frames(1, step.control ? step.keys : keys & ~step.mask, 1);
      frames += 1;
      if (look.active && !look.hides(picture())) {
        if (submenuShowing(picture(), base.game.look!)) seen.push(`submenu at ${frames}`);
        if (readStartMenu(picture(), base.game.look!)) seen.push(`start menu at ${frames}`);
      }
    };
    const run = (count: number, keys = 0) => { for (let i = 0; i < count; i++) frame(keys); };
    const tap = (button: keyof typeof BIT, after = 60) => { run(6, 1 << BIT[button]); run(after); };
    const shot = (name: string) => { if (env.SOULLINK_OUT) { g.png(`${env.SOULLINK_OUT}/${name}.png`); } };

    expect(look.begin(theirs, (o) => { outcome = o; }).ok).toBe(true);
    const phase = () => look.phase as string;
    for (let i = 0; i < 1500 && phase() !== "viewing"; i++) frame();
    expect(phase()).toBe("viewing");
    const took = frames;
    run(60);
    expect(bottomIsBlue(picture(), base.game.look!)).toBe(true);
    expect(Array.from(g.peek(layout.party, 8))).not.toEqual(Array.from(partyBefore.subarray(8, 16)));
    shot("look-party");
    // Every other button on the list and in the summary, and the bottom screen touched all over: nothing of theirs moves while it is on the screen.
    const theirsNow = () => Array.from(g.peek(layout.partyHeader, 8 + layout.partySlots * PARTY_SIZE));
    const prod = () => {
      const before = theirsNow();
      for (const button of ["select", "start", "x", "y", "l", "r"] as const) tap(button, 40);
      for (let x = 20; x < 256; x += 55) for (let y = 20; y < 192; y += 50) { g.core._runFrame(0, 0, 1, x, y); g.frames(3); g.frames(12, 0, 1); }
      expect(theirsNow()).toEqual(before);
      expect(look.swapped).toBe(true);
    };
    prod();
    // A on the Pokémon: its summary, with no submenu on the way.
    tap("a", 150);
    expect(submenuOpen(picture(), base.game.look!)).toBe(false);
    shot("look-summary");
    prod();
    const moves = movesOf(g.peek(layout.party, PARTY_SIZE));
    expect(moves).toEqual([15, 19, 33, 57]);
    // To the moves page, into the mode where A reorders moves, and try to reorder.
    tap("right", 40); tap("right", 40); tap("right", 40);
    tap("a");
    expect(switchingMoves(picture(), base.game.look!)).toBe(true);
    shot("look-moves");
    tap("a"); tap("down", 30); tap("a"); tap("down", 30); tap("a");
    expect(movesOf(g.peek(layout.party, PARTY_SIZE))).toEqual(moves);
    // Back out of everything with B: the moves mode, the summary, the party screen.
    tap("b"); tap("b", 150); tap("b", 30);
    for (let i = 0; i < 600 && look.active; i++) frame();
    console.log(`frames to the party screen: ${took}; seen that should not be: ${seen.join(", ") || "nothing"}`);
    expect(seen).toEqual([]);
    expect(look.active).toBe(false);
    expect(outcome).toEqual({ ok: true, why: "" });
    expect(look.swapped).toBe(false);
    g.frames(30, 0, 1);
    expect(host.flags()).toEqual({ task: 0, running: 1 });
    shot("look-after");
    // Back to the byte.
    expect(Array.from(g.peek(layout.partyHeader, 8 + layout.partySlots * PARTY_SIZE))).toEqual(Array.from(partyBefore));
    expect(Array.from(g.peek(bag.address, bag.length))).toEqual(Array.from(bagBefore));
  });


  it("chooses from the player's own party screen, and shows an offered Pokémon's summary and nothing else", { timeout: 240_000 }, async () => {
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab> };
    const g = await lab.boot();
    g.frames(90, 0, 1);
    const reader = new GameReader((address, length) => g.peek(address, length), READER_GAMES);
    const base = reader.saveBase()!;
    const layout = layoutFor(base.game, base.save)!;
    const ram = { read: (address: number, length: number) => g.peek(address, length), write: (address: number, bytes: Uint8Array) => { g.poke(address, bytes); return true; } };
    const own = readOwnParty(ram, layout)!;
    // Two Pokémon to choose between.
    const second = asSpecies(own.subarray(1, 1 + PARTY_SIZE), 133, [33]);
    g.poke(layout.party + PARTY_SIZE, second);
    g.poke(layout.partyHeader + 4, Uint8Array.of(2, 0, 0, 0));
    const partyBefore = g.peek(layout.partyHeader, 8 + layout.partySlots * PARTY_SIZE).slice();
    const fieldSystem = () => g.u32(g.u32(base.game.basePointer) + base.game.position!.field_system);
    const picture = () => { const at = g.core._getSymbol(4); return g.core.HEAPU8.subarray(at, at + 256 * 384 * 4); };
    const host = {
      look: base.game.look!,
      ram,
      layout,
      bag: { address: base.save + base.game.fields.bag[0], length: base.game.fields.bag[1] },
      flags: () => { const field = fieldSystem(); return field ? { task: g.u32(field + base.game.trade!.field_task), running: g.u32(field + base.game.trade!.field_running_map) } : null; },
      picture,
    };
    const look = new LookController(host);
    const picks: number[] = [];
    let end: { ok: boolean; why: string; picked?: number } | null = null;
    const seen: string[] = [];
    let frames = 0;
    const frame = (keys = 0) => {
      const step = look.next(keys);
      g.frames(1, step.control ? step.keys : keys & ~step.mask, 1);
      frames += 1;
      if (look.active && !look.hides(picture())) {
        if (submenuShowing(picture(), base.game.look!)) seen.push(`submenu at ${frames}`);
        if (readStartMenu(picture(), base.game.look!)) seen.push(`start menu at ${frames}`);
      }
    };
    const run = (count: number, keys = 0) => { for (let i = 0; i < count; i++) frame(keys); };
    const tap = (button: keyof typeof BIT, after = 60) => { run(6, 1 << BIT[button]); run(after); };
    const phase = () => look.phase as string;
    const shot = (name: string) => { if (env.SOULLINK_OUT) g.png(`${env.SOULLINK_OUT}/${name}.png`); };

    expect(look.choose((place) => picks.push(place), (o) => { end = o; }).ok).toBe(true);
    for (let i = 0; i < 1500 && phase() !== "viewing"; i++) frame();
    run(60);
    // Right to the second Pokémon, A: the program is asked, the game does not get it.
    tap("right", 30);
    expect(partyCursor(picture(), base.game.look!)).toBe(1);
    tap("a");
    expect(picks).toEqual([1]);
    expect(partyCursor(picture(), base.game.look!)).toBe(1);
    shot("choose-picked");
    look.answer("summary", 1);
    run(200);
    expect(partyListShowing(picture(), base.game.look!)).toBe(false);
    expect(bottomIsBlue(picture(), base.game.look!)).toBe(true);
    shot("choose-summary");
    tap("b", 150);
    expect(partyListShowing(picture(), base.game.look!)).toBe(true);
    tap("left", 30);
    tap("a");
    expect(picks).toEqual([1, 0]);
    look.answer("trade", 0);
    for (let i = 0; i < 900 && look.active; i++) frame();
    expect(end).toEqual({ ok: true, why: "", picked: 0 });
    g.frames(30, 0, 1);
    expect(host.flags()).toEqual({ task: 0, running: 1 });
    expect(Array.from(g.peek(layout.partyHeader, 8 + layout.partySlots * PARTY_SIZE))).toEqual(Array.from(partyBefore));
    expect(seen).toEqual([]);

    // Backing out of the party screen chooses nothing.
    end = null;
    expect(look.choose(() => undefined, (o) => { end = o; }).ok).toBe(true);
    for (let i = 0; i < 1500 && phase() !== "viewing"; i++) frame();
    run(30);
    tap("b", 30);
    for (let i = 0; i < 900 && look.active; i++) frame();
    expect(end).toEqual({ ok: true, why: "", picked: undefined });

    // Their offer: straight to its summary; B from it closes everything.
    const offered = new Uint8Array(1 + PARTY_SIZE);
    offered[0] = 1;
    offered.set(asSpecies(own.subarray(1, 1 + PARTY_SIZE), 64, [100]), 1);
    end = null;
    const shownBefore = frames;
    let firstShown = -1;
    expect(look.begin(offered, (o) => { end = o; }, { summary: true }).ok).toBe(true);
    for (let i = 0; i < 1500 && firstShown < 0; i++) { frame(); if (look.active && !look.hides(picture())) firstShown = frames - shownBefore; }
    run(60);
    // What is first shown is the summary, not the party list.
    expect(partyListShowing(picture(), base.game.look!)).toBe(false);
    expect(bottomIsBlue(picture(), base.game.look!)).toBe(true);
    shot("offer-summary");
    run(6, 1 << BIT.b);
    let listShown = false;
    for (let i = 0; i < 900 && look.active; i++) { frame(); if (look.active && !look.hides(picture()) && partyListShowing(picture(), base.game.look!)) listShown = true; }
    console.log(`the offered Pokémon's summary after ${firstShown} frames; list shown: ${listShown}; seen that should not be: ${seen.join(", ") || "nothing"}`);
    expect(listShown).toBe(false);
    expect(end).toEqual({ ok: true, why: "", picked: undefined });
    g.frames(30, 0, 1);
    expect(host.flags()).toEqual({ task: 0, running: 1 });
    expect(Array.from(g.peek(layout.partyHeader, 8 + layout.partySlots * PARTY_SIZE))).toEqual(Array.from(partyBefore));
    expect(seen).toEqual([]);
  });
});
