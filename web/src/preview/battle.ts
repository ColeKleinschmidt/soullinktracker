// Team analysis using the type rules of Pokémon Platinum: 17 types, no Fairy,
// and Steel still resists Ghost and Dark.
import type { Pokemon } from "../types";
import type { Rules } from "./data";

export const TYPES = [
  "Normal", "Fire", "Water", "Electric", "Grass", "Ice", "Fighting", "Poison", "Ground",
  "Flying", "Psychic", "Bug", "Rock", "Ghost", "Dragon", "Dark", "Steel",
];

interface Matchups { strong?: string[]; weak?: string[]; none?: string[] }

/** What each attacking type does to each defending type. */
const CHART: Record<string, Matchups> = {
  Normal: { weak: ["Rock", "Steel"], none: ["Ghost"] },
  Fire: { strong: ["Grass", "Ice", "Bug", "Steel"], weak: ["Fire", "Water", "Rock", "Dragon"] },
  Water: { strong: ["Fire", "Ground", "Rock"], weak: ["Water", "Grass", "Dragon"] },
  Electric: { strong: ["Water", "Flying"], weak: ["Electric", "Grass", "Dragon"], none: ["Ground"] },
  Grass: { strong: ["Water", "Ground", "Rock"], weak: ["Fire", "Grass", "Poison", "Flying", "Bug", "Dragon", "Steel"] },
  Ice: { strong: ["Grass", "Ground", "Flying", "Dragon"], weak: ["Fire", "Water", "Ice", "Steel"] },
  Fighting: { strong: ["Normal", "Ice", "Rock", "Dark", "Steel"], weak: ["Poison", "Flying", "Psychic", "Bug"], none: ["Ghost"] },
  Poison: { strong: ["Grass"], weak: ["Poison", "Ground", "Rock", "Ghost"], none: ["Steel"] },
  Ground: { strong: ["Fire", "Electric", "Poison", "Rock", "Steel"], weak: ["Grass", "Bug"], none: ["Flying"] },
  Flying: { strong: ["Grass", "Fighting", "Bug"], weak: ["Electric", "Rock", "Steel"] },
  Psychic: { strong: ["Fighting", "Poison"], weak: ["Psychic", "Steel"], none: ["Dark"] },
  Bug: { strong: ["Grass", "Psychic", "Dark"], weak: ["Fire", "Fighting", "Poison", "Flying", "Ghost", "Steel"] },
  Rock: { strong: ["Fire", "Ice", "Flying", "Bug"], weak: ["Fighting", "Ground", "Steel"] },
  Ghost: { strong: ["Psychic", "Ghost"], weak: ["Dark", "Steel"], none: ["Normal"] },
  Dragon: { strong: ["Dragon"], weak: ["Steel"] },
  Dark: { strong: ["Psychic", "Ghost"], weak: ["Fighting", "Dark", "Steel"] },
  Steel: { strong: ["Ice", "Rock"], weak: ["Fire", "Water", "Electric", "Steel"] },
};

/** A game's types and how they match up. */
export interface TypeChart {
  types: string[];
  effect: (attack: string, defend: string) => number;
}

export function typeEffect(attack: string, defend: string): number {
  const row = CHART[attack];
  // A type the built-in chart does not have (a hack's Fairy, with no table of its own read from the game) hits for the usual amount.
  if (!row) return 1;
  if (row.none?.includes(defend)) return 0;
  if (row.strong?.includes(defend)) return 2;
  return row.weak?.includes(defend) ? 0.5 : 1;
}

export const GEN4_CHART: TypeChart = { types: TYPES, effect: typeEffect };

/** The game's own type table (`dex.typeChart`, read from the game's battle code by tools/build_dex.py): its types and every matchup that is not 1. A type this list
    does not know (a hack's own) comes after the usual ones. */
export function chartFromDex(table: { types: string[]; effects: [attack: string, defend: string, times: number][] }): TypeChart {
  const times = new Map(table.effects.map(([attack, defend, many]) => [`${attack}>${defend}`, many]));
  return {
    types: [...TYPES.filter((one) => table.types.includes(one)), ...table.types.filter((one) => !TYPES.includes(one))],
    effect: (attack, defend) => times.get(`${attack}>${defend}`) ?? 1,
  };
}

/** Abilities that change how much damage a type does. */
const ABILITIES: Record<string, Record<string, number>> = {
  Levitate: { Ground: 0 },
  "Flash Fire": { Fire: 0 },
  "Water Absorb": { Water: 0 },
  "Volt Absorb": { Electric: 0 },
  "Motor Drive": { Electric: 0 },
  "Dry Skin": { Water: 0, Fire: 1.25 },
  "Thick Fat": { Fire: 0.5, Ice: 0.5 },
  Heatproof: { Fire: 0.5 },
};

export function damageTaken(attack: string, mon: Pick<Pokemon, "types" | "ability">,
  chart: TypeChart = GEN4_CHART): number {
  const fromTypes = mon.types.reduce((total, type) => total * chart.effect(attack, type), 1);
  return fromTypes * (ABILITIES[mon.ability]?.[attack] ?? 1);
}

export interface Defence {
  type: string;
  weak: Pokemon[];
  /** Takes reduced damage, or none. */
  covered: Pokemon[];
  /** How many more are hurt badly than can safely switch in. */
  net: number;
  level: "danger" | "watch" | "ok";
}

export function defence(team: Pokemon[], chart: TypeChart = GEN4_CHART): Defence[] {
  return chart.types.map((type) => {
    const weak = team.filter((mon) => damageTaken(type, mon, chart) > 1);
    const covered = team.filter((mon) => damageTaken(type, mon, chart) < 1);
    // A four-times weakness counts twice.
    const weight = weak.reduce((sum, mon) => sum + (damageTaken(type, mon, chart) >= 4 ? 2 : 1), 0);
    const net = weight - covered.length;
    const level = (weak.length >= 2 && !covered.length) || net >= 2 ? "danger"
      : net === 1 ? "watch" : "ok";
    return { type, weak, covered, net, level };
  });
}

export const threats = (team: Pokemon[], chart: TypeChart = GEN4_CHART) =>
  defence(team, chart).filter((row) => row.level === "danger").sort((a, b) => b.net - a.net);

const attacks = (mon: Pokemon) => (mon.move_details ?? []).flatMap((move) =>
  move.type && move.category !== "status"
    ? [{ name: move.name, type: move.type, category: move.category, fixed: move.fixed_damage }]
    : []);

/** For each defending type, which of the team can hit it super effectively. */
export function offence(team: Pokemon[], chart: TypeChart = GEN4_CHART) {
  return chart.types.map((type) => ({
    type,
    hitters: team.flatMap((mon) => {
      const hit = attacks(mon).find((a) => !a.fixed && chart.effect(a.type, type) > 1);
      return hit ? [{ mon, move: hit.name }] : [];
    }),
  }));
}

export function balance(team: Pokemon[]) {
  const all = team.flatMap(attacks).filter((a) => !a.fixed);
  return {
    physical: all.filter((a) => a.category === "physical").length,
    special: all.filter((a) => a.category === "special").length,
  };
}

/** The type both would share, which stops two Pokémon being linked. */
export const sharedPrimary = (a: Pokemon, b: Pokemon) =>
  a.types[0] === b.types[0] ? a.types[0] : null;

/** The type that stops these two being linked under the run's rules, if any. */
export const linkBlock = (rules: Pick<Rules, "typeClause" | "shinyExemption">, a: Pokemon, b: Pokemon) =>
  !rules.typeClause || (rules.shinyExemption && (a.is_shiny || b.is_shiny)) ? null : sharedPrimary(a, b);

/** A linked pair as it stands on a team. */
export interface Duo { id: string; mine: Pokemon; theirs: Pokemon }
