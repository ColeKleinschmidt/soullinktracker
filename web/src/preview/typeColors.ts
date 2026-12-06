// Colors read from Platinum's own type labels, which the preview shows. Some
// labels have two bands, top over bottom.

const BANDS: Record<string, [top: string, bottom: string]> = {
  Normal: ["#b8b8a8", "#b8b8a8"], Fighting: ["#f87070", "#f87070"], Flying: ["#58c8f0", "#b8b8a8"],
  Poison: ["#e090f8", "#e090f8"], Ground: ["#e0e000", "#c8a048"], Rock: ["#c8a048", "#c8a048"],
  Bug: ["#a0c888", "#a0c888"], Ghost: ["#a870f8", "#a870f8"], Steel: ["#b8b8d0", "#b8b8d0"],
  Fire: ["#f89030", "#f89030"], Water: ["#6898f8", "#6898f8"], Grass: ["#90e880", "#90e880"],
  Electric: ["#e0e000", "#e0e000"], Psychic: ["#f838a8", "#f838a8"], Ice: ["#30d8d0", "#30d8d0"],
  Dragon: ["#6898f8", "#f87070"], Dark: ["#908888", "#908888"],
};

/** One color for each type, where there's only room for one. */
export const TYPE_COLORS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(BANDS).map(([type, [top]]) => [type, top])),
  Ground: BANDS.Ground[1], // its top band is the same yellow as Electric
};

/** The soft wash a move's row has: its type's colour fading to white from the left (the Moves tab and a Pokémon's move lists). */
export const moveGradient = (type: string | null | undefined) => {
  const colour = TYPE_COLORS[type ?? ""] ?? "#8da2c8";
  return `linear-gradient(90deg, color-mix(in srgb, ${colour} 42%, white) 0%, color-mix(in srgb, ${colour} 14%, white) 38%, white 78%)`;
};

/** The label's own background, both bands. */
export function typeFill(type: string | null | undefined): string {
  const [top, bottom] = BANDS[type ?? ""] ?? ["#5b6f93", "#5b6f93"];
  return `linear-gradient(${top} 0 50%, ${bottom} 50% 100%)`;
}
