// A faint design for each type, for the panel behind a Pokémon's evolution line: a light wash of the type's colour with a repeating
// drawing in it (flames for Fire, waves for Water, leaves for Grass, bolts for Electric...). Each drawing is a tiny SVG in the type's colour.

/** The drawing of each type: the size of its repeating tile, and the lines in it (stroked, no fill). */
const TILES: Record<string, { size: [number, number]; draw: string; width?: number }> = {
  Normal: { size: [56, 56], draw: `<path d="M0 56L56 0M-14 14L14-14M42 70L70 42"/>` },
  Fighting: { size: [64, 64], draw: `<path d="M8 52L30 8M24 54L46 10M40 56L62 12"/>`, width: 5 },
  Flying: { size: [84, 64], draw: `<path d="M10 40a8 8 0 0 1 8-8 10 10 0 0 1 19-1 8 8 0 0 1 3 17H18a8 8 0 0 1-8-8z"/><path d="M52 14h22M58 22h16"/>` },
  Poison: { size: [60, 60], draw: `<circle cx="14" cy="16" r="7"/><circle cx="42" cy="30" r="4"/><circle cx="26" cy="47" r="9"/><circle cx="52" cy="8" r="3"/>` },
  Ground: { size: [60, 60], draw: `<path d="M0 12q10-6 20 0t20 0t20 0M0 34q10 6 20 0t20 0t20 0M0 55q10-6 20 0t20 0t20 0"/>` },
  Rock: { size: [64, 64], draw: `<path d="M4 42L18 12L32 42ZM36 58L48 32L60 58ZM38 26L46 8L54 26Z"/>` },
  Bug: { size: [52, 46], draw: `<path d="M13 1l12 7v14L13 29 1 22V8zM39 16l12 7v14L39 44 27 37V23z"/>` },
  Ghost: { size: [64, 64], draw: `<path d="M12 56c-9-14 6-18 2-30s10-16 14-6"/><path d="M46 52c-6-9 4-12 1-20"/><circle cx="50" cy="12" r="3"/>` },
  Steel: { size: [56, 56], draw: `<path d="M0 0L56 56M56 0L0 56"/><circle cx="28" cy="28" r="3"/>` },
  Fire: { size: [56, 60], draw: `<path d="M28 54C13 50 11 34 22 23c0 8 6 8 6 0 10 7 13 26 0 31z"/>` },
  Water: { size: [56, 52], draw: `<path d="M0 14q7-8 14 0t14 0t14 0t14 0M0 38q7-8 14 0t14 0t14 0t14 0"/>` },
  Grass: { size: [56, 56], draw: `<path d="M10 44C10 24 24 12 44 12 44 32 30 46 10 44zM10 44L32 24"/>` },
  Electric: { size: [56, 60], draw: `<path d="M30 4L14 32h13l-6 24L44 24H31z"/>` },
  Psychic: { size: [56, 56], draw: `<circle cx="28" cy="28" r="6"/><circle cx="28" cy="28" r="15"/><circle cx="28" cy="28" r="24"/>` },
  Ice: { size: [56, 56], draw: `<path d="M28 4v48M7 16l42 24M7 40l42-24"/>` },
  Dragon: { size: [56, 28], draw: `<path d="M0 28A14 14 0 0 1 28 28A14 14 0 0 1 56 28M-14 14A14 14 0 0 1 14 14A14 14 0 0 1 42 14A14 14 0 0 1 70 14"/>` },
  Dark: { size: [56, 56], draw: `<path d="M14 6v10M9 11h10M42 32v8M38 36h8M22 48v6M19 51h6"/>` },
};

/** A `background` for the panel behind an evolution line of this type (its colour `color`). */
export function typeBackdrop(type: string | undefined, color: string): string {
  const wash = `linear-gradient(135deg, color-mix(in srgb, ${color} 7%, #fff), color-mix(in srgb, ${color} 20%, #fff))`;
  const tile = TILES[type ?? ""];
  if (!tile) return wash;
  const [width, height] = tile.size;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" stroke="${color}" stroke-opacity=".3" stroke-width="${tile.width ?? 2}" stroke-linecap="round" stroke-linejoin="round">${tile.draw}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0 / ${width}px ${height}px, ${wash}`;
}
