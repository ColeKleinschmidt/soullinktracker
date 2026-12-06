import type { CSSProperties } from "react";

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

/** How much of the type's colour each band of a move's wash has, from the left, and how wide a band is (a share of the row). */
const WASH = [46, 36, 27, 19, 12, 6];
const WASH_BAND = 9;

/** The wash a move's row has (the Moves tab and a Pokémon's move lists): the type's colour fading out to white from the left in
 *  hard bands, each seam dithered with a checkerboard of the two colours either side, so it fades like pixel art, not like a blur. */
export function moveWash(type: string | null | undefined): CSSProperties {
  const colour = TYPE_COLORS[type ?? ""] ?? "#8da2c8";
  const mix = (share: number) => share ? `color-mix(in srgb, ${colour} ${share}%, white)` : "white";
  const bands = WASH.map((share, i) => `${mix(share)} ${i * WASH_BAND}% ${(i + 1) * WASH_BAND}%`).join(", ");
  const seams = WASH.map((share, i) => ({ share, next: WASH[i + 1] ?? 0, at: (i + 1) * WASH_BAND }));
  return {
    backgroundImage: [
      ...seams.map(({ share, next }) => `repeating-conic-gradient(${mix(share)} 0 25%, ${mix(next)} 0 50%)`),
      `linear-gradient(90deg, ${bands}, white ${WASH.length * WASH_BAND}%)`,
    ].join(", "),
    backgroundSize: [...seams.map(() => "8px 8px"), "100% 100%"].join(", "),
    backgroundPosition: [...seams.map(({ at }) => `${at}% 0`), "0 0"].join(", "),
    backgroundRepeat: [...seams.map(() => "repeat-y"), "no-repeat"].join(", "),
  };
}

/** The label's own background, both bands. */
export function typeFill(type: string | null | undefined): string {
  const [top, bottom] = BANDS[type ?? ""] ?? ["#5b6f93", "#5b6f93"];
  return `linear-gradient(${top} 0 50%, ${bottom} 50% 100%)`;
}
