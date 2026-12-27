import { describe, expect, it } from "vitest";
import type { Pokemon } from "../types";
import type { Bond } from "../preview/data";
import type { GameScreen } from "./gameReader";
import { plateData, ScreenWatch } from "./screenPlates";

const mon = (key: string, extra: Partial<Pokemon>): Pokemon => ({
  key, species_id: 393, species: "Piplup", nickname: "Pip", is_egg: false, is_shiny: false, types: ["Water"], level: 9, nature: "Calm", ability: "Torrent", held_item: null, moves: [],
  met_location: "Twinleaf Town", met_level: 5, egg_location: null, original_trainer: "AA", hp: 28, max_hp: 28, status: null, location: "party", box: null, slot: 0, ...extra,
});
const bond = (extra: Partial<Bond> = {}): Bond => ({ id: "b", mine: "mine:aaaa-1111", theirs: "theirs:bbbb-2222", place: "Route 201", linkedAt: "", ...extra });

describe("the link plate's table", () => {
  const state = {
    mons: { "mine:aaaa-1111": mon("mine:aaaa-1111", {}), "theirs:bbbb-2222": mon("theirs:bbbb-2222", { species_id: 396, species: "Starly", nickname: "Wing", level: 12, hp: 20, max_hp: 31, status: "Burned" }) },
    bonds: [bond()],
  };

  it("says to each half what the other is, whoever looks", () => {
    const { links } = plateData(state, null, "Jeff");
    expect(links["aaaa-1111"]).toEqual({ icon: 396, title: "Linked with Jeff's Wing", sub: "Lv. 12, HP 20/31, Burned" });
    expect(links["bbbb-2222"]).toEqual({ icon: 393, title: "Linked with your Pip", sub: "Lv. 9, HP 28/28" });
  });

  it("says where the other half is when it is not in the party, and when it has fainted or the pair has fallen", () => {
    const boxed = { ...state, mons: { ...state.mons, "theirs:bbbb-2222": mon("theirs:bbbb-2222", { nickname: "", species: "Starly", species_id: 396, location: "box", hp: null, max_hp: null, level: 14 }) } };
    expect(plateData(boxed, null, "Jess").links["aaaa-1111"]).toMatchObject({ title: "Linked with Jess' Starly", sub: "Lv. 14, in the PC" });
    const fainted = { ...state, mons: { ...state.mons, "theirs:bbbb-2222": mon("theirs:bbbb-2222", { hp: 0, max_hp: 31, status: "Burned" }) }, bonds: [bond({ fallen: { at: "", date: "", first: null, mons: {} as never } })] };
    expect(plateData(fainted, null, "Jeff").links["aaaa-1111"].sub).toBe("Lv. 9, Fainted, the pair has fallen");
  });

  it("has no plate for a Pokémon that is not linked, carries the cap, and copes with a bond whose half is gone", () => {
    expect(plateData({ mons: {}, bonds: [bond()] }, 24, "Jeff")).toEqual({ cap: 24, links: {} });
    expect(plateData(state, 17, "").cap).toBe(17);
    expect(plateData(state, null, "").links["aaaa-1111"].title).toBe("Linked with your partner's Wing");
  });
});

describe("which screen gets a plate", () => {
  const party: GameScreen = { kind: "party" };
  const summary = (index: number, page = 0): GameScreen => ({ kind: "summary", type: 1, count: 3, index, page, pid: 1, key: `k${index}` });

  it("waits for a new kind of screen to be seen twice, and drops it at once when it is left", () => {
    const watch = new ScreenWatch();
    expect(watch.read(null)).toBeNull();
    expect(watch.read(party)).toBeNull();
    expect(watch.read(party)).toEqual(party);
    expect(watch.read(summary(0))).toBeNull();
    expect(watch.read(summary(0))).toEqual(summary(0));
    expect(watch.read(party)).toBeNull();
    expect(watch.read(null)).toBeNull();
    expect(watch.read(party)).toBeNull();
  });

  it("follows the next Pokémon and the next page of a summary at once", () => {
    const watch = new ScreenWatch();
    watch.read(summary(0));
    watch.read(summary(0));
    expect(watch.read(summary(1))).toEqual(summary(1));
    expect(watch.read(summary(1, 2))).toEqual(summary(1, 2));
  });

  it("forgets what it saw", () => {
    const watch = new ScreenWatch();
    watch.read(party);
    watch.read(party);
    watch.forget();
    expect(watch.read(party)).toBeNull();
  });
});
