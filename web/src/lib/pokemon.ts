import type { Pokemon, StatKey } from "../types";

// Sprites come from PokeAPI's public sprite repository.
const SPRITE_URL = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/";

export const spriteUrl = (mon: Pokemon) =>
  // An egg looks the same whether or not what's inside is shiny.
  `${SPRITE_URL}${mon.is_egg ? "egg" : `${mon.is_shiny ? "shiny/" : ""}${mon.species_id}`}.png`;

export const TYPE_COLORS: Record<string, string> = {
  Normal: "#8f9174", Fire: "#e0702e", Water: "#4f84e0", Electric: "#d1a90f",
  Grass: "#5ca83c", Ice: "#4fb0ae", Fighting: "#b02e28", Poison: "#913b91",
  Ground: "#b8953f", Flying: "#8473d6", Psychic: "#e04a78", Bug: "#8a9a17",
  Rock: "#9c8730", Ghost: "#634e87", Dragon: "#6330e0", Dark: "#63503f",
  Steel: "#8586a6",
};

// Listed in the order the game's summary screen uses.
export const STATS: [StatKey, string][] = [
  ["hp", "HP"], ["attack", "Attack"], ["defense", "Defense"],
  ["sp_attack", "Sp. Atk"], ["sp_defense", "Sp. Def"], ["speed", "Speed"],
];

const statLabel = Object.fromEntries(STATS) as Record<StatKey, string>;

export function natureText(mon: Pokemon): string {
  if (!mon.nature_raises || !mon.nature_lowers) return `${mon.nature} (neutral)`;
  return `${mon.nature} (+${statLabel[mon.nature_raises]}, −${statLabel[mon.nature_lowers]})`;
}

export const isFainted = (mon: Pokemon) =>
  mon.location === "party" && mon.hp === 0 && !mon.is_egg;

export function matches(mon: Pokemon, search: string, type: string): boolean {
  // Eggs hide their species, so they must not match on it or on its type.
  if (type && (mon.is_egg || !mon.types.includes(type))) return false;
  const query = search.trim().toLowerCase();
  if (!query) return true;
  const fields = mon.is_egg
    ? [mon.nickname, mon.met_location]
    : [mon.nickname, mon.species, mon.met_location];
  return fields.some((value) => value.toLowerCase().includes(query));
}

export const bySlot = (a: Pokemon, b: Pokemon) =>
  (a.box ?? 0) - (b.box ?? 0) || (a.slot ?? 0) - (b.slot ?? 0);
