// The made-up run the start page shows in its example window. It is a Nuzlocke early in Pokémon Platinum, and what is in it is what the game really has:
// the wild Pokémon and their levels are from the game's own encounter tables and the gym leaders' teams from its trainer data (both read from
// pret/pokeplatinum), so nothing here is a Pokémon the game could not have given at that place. The pictures are loaded as the app loads them (lib/sprites.ts).
// The Pokémon (nicknames, species, levels, places) are the same as the first player's in the seeded example run (tools/seed_mock_run.py), which "Open the full example run" shows.
import { spriteUrl } from "../lib/sprites";
import type { Pokemon } from "../types";

export const RUN_NAME = "Sinnoh Run";
export const GAME_NAME = "Pokémon Platinum";

/** The picture of a species, from the same place the app gets it. */
export const picture = (species: number) => spriteUrl({ species_id: species, is_egg: false, is_shiny: false } as Pokemon);

export interface Member { nick: string; species: string; id: number; level: number; types: string[]; hp: number; max: number; met: string }

export const PARTY: Member[] = [
  { nick: "Sprout", species: "Turtwig", id: 387, level: 17, types: ["Grass"], hp: 49, max: 52, met: "Route 201" },
  { nick: "Pip", species: "Staravia", id: 397, level: 15, types: ["Normal", "Flying"], hp: 41, max: 44, met: "Route 202" },
  { nick: "Volt", species: "Shinx", id: 403, level: 14, types: ["Electric"], hp: 36, max: 38, met: "Route 203" },
  { nick: "Echo", species: "Zubat", id: 41, level: 15, types: ["Poison", "Flying"], hp: 22, max: 46, met: "Oreburgh Gate" },
];

export const BOX: (Member | null)[] = [
  { nick: "Pebble", species: "Geodude", id: 74, level: 14, types: ["Rock", "Ground"], hp: 37, max: 37, met: "Oreburgh Mine" },
  { nick: "Mochi", species: "Bidoof", id: 399, level: 14, types: ["Normal"], hp: 42, max: 42, met: "Lake Verity" },
];

export type Status = "caught" | "missed";
export interface Wild { species: string; id: number; levels: string }
export interface Area { name: string; status: Status; caught?: Member; wild: Wild[] }

const find = (nick: string) => [...PARTY, ...BOX].find((mon) => mon?.nick === nick) ?? undefined;

export const AREAS: Area[] = [
  { name: "Route 201", status: "caught", caught: find("Sprout"), wild: [
    { species: "Bidoof", id: 399, levels: "2–3" }, { species: "Kricketot", id: 401, levels: "3" }, { species: "Starly", id: 396, levels: "2–3" }] },
  { name: "Route 202", status: "caught", caught: find("Pip"), wild: [
    { species: "Bidoof", id: 399, levels: "2–4" }, { species: "Kricketot", id: 401, levels: "3" }, { species: "Shinx", id: 403, levels: "3–4" }, { species: "Starly", id: 396, levels: "2–4" }] },
  { name: "Route 203", status: "caught", caught: find("Volt"), wild: [
    { species: "Abra", id: 63, levels: "4–5" }, { species: "Bidoof", id: 399, levels: "5–7" }, { species: "Kricketot", id: 401, levels: "4" },
    { species: "Shinx", id: 403, levels: "4–5" }, { species: "Starly", id: 396, levels: "4–7" }] },
  { name: "Oreburgh Gate", status: "caught", caught: find("Echo"), wild: [
    { species: "Geodude", id: 74, levels: "5–7" }, { species: "Psyduck", id: 54, levels: "5–7" }, { species: "Zubat", id: 41, levels: "5–8" }] },
  { name: "Oreburgh Mine", status: "caught", caught: find("Pebble"), wild: [
    { species: "Geodude", id: 74, levels: "4–8" }, { species: "Onix", id: 95, levels: "6–8" }, { species: "Zubat", id: 41, levels: "5–7" }] },
  { name: "Lake Verity", status: "caught", caught: find("Mochi"), wild: [
    { species: "Bidoof", id: 399, levels: "4" }, { species: "Starly", id: 396, levels: "4" }] },
  { name: "Route 204", status: "missed", wild: [
    { species: "Bidoof", id: 399, levels: "4–6" }, { species: "Budew", id: 406, levels: "4–5" }, { species: "Kricketot", id: 401, levels: "3" },
    { species: "Shinx", id: 403, levels: "4–5" }, { species: "Starly", id: 396, levels: "4–6" }, { species: "Wurmple", id: 265, levels: "4" }] },
];

export interface Leader { name: string; place: string; beaten: boolean; team: { species: string; id: number; level: number }[] }

export const LEADERS: Leader[] = [
  { name: "Roark", place: "Oreburgh Gym", beaten: true, team: [
    { species: "Geodude", id: 74, level: 12 }, { species: "Onix", id: 95, level: 12 }, { species: "Cranidos", id: 408, level: 14 }] },
  { name: "Gardenia", place: "Eterna Gym", beaten: false, team: [
    { species: "Turtwig", id: 387, level: 20 }, { species: "Cherrim", id: 421, level: 20 }, { species: "Roserade", id: 407, level: 22 }] },
  { name: "Maylene", place: "Veilstone Gym", beaten: false, team: [
    { species: "Meditite", id: 307, level: 28 }, { species: "Machoke", id: 67, level: 29 }, { species: "Lucario", id: 448, level: 32 }] },
];

/** The level cap is the top level of the next key trainer who has not been beaten. */
export const NEXT = LEADERS.find((leader) => !leader.beaten)!;
export const LEVEL_CAP = Math.max(...NEXT.team.map((mon) => mon.level));

export const RULES: [string, boolean][] = [
  ["First encounter only", true], ["Static encounters", true], ["Level cap", true], ["Show key trainers", true],
];

/** Newest first. `icon` is a bag item picture, as on the app's other screens. */
export const JOURNAL: { icon: string; text: string; when: string }[] = [
  { icon: "Escape Rope", text: "The wild Budew on Route 204 ran away. The area is marked missed.", when: "Today" },
  { icon: "Vs Recorder", text: `The level cap is now ${LEVEL_CAP}, for ${NEXT.name}.`, when: "Today" },
  { icon: "Vs Recorder", text: "Beat Roark in the Oreburgh Gym.", when: "Today" },
  { icon: "Poke Ball", text: "Caught a Geodude in Oreburgh Mine and named it Pebble.", when: "Yesterday" },
  { icon: "Poke Ball", text: "Caught a Zubat at Oreburgh Gate and named it Echo.", when: "Yesterday" },
  { icon: "Poke Ball", text: "Caught a Bidoof at Lake Verity and named it Mochi.", when: "2 days ago" },
  { icon: "Poke Ball", text: "Caught a Shinx on Route 203 and named it Volt.", when: "3 days ago" },
  { icon: "Poke Ball", text: "Caught a Starly on Route 202 and named it Pip.", when: "3 days ago" },
];
