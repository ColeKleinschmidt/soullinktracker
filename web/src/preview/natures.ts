// The 25 natures, in the game's own order: a Pokémon's personality value modulo 25.
const NAMES = ["Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile", "Relaxed", "Impish", "Lax", "Timid", "Hasty", "Serious",
  "Jolly", "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash", "Calm", "Gentle", "Sassy", "Careful", "Quirky"];
const STATS = ["Attack", "Defense", "Speed", "Sp. Atk", "Sp. Def"];

/** A nature by its number: its name, and the stat it raises and the one it lowers (neither, for the five neutral natures). */
export function natureInfo(index: number | undefined): { name: string; plus: string | null; minus: string | null; text: string } | null {
  if (index === undefined || index < 0 || index >= NAMES.length) return null;
  const [up, down] = [Math.floor(index / 5), index % 5];
  const [plus, minus] = up === down ? [null, null] : [STATS[up], STATS[down]];
  return { name: NAMES[index], plus, minus, text: plus ? `${NAMES[index]} (+${plus}, −${minus})` : `${NAMES[index]} (no change)` };
}
