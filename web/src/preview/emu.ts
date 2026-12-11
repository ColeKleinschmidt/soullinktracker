// DeSmuME mode: the whole app is squeezed into the left of the window, leaving the right free for the emulator to sit over.

export type EmuSize = "small" | "medium" | "large";

/** How much room the emulator gets on the right: its window at 1x, 2x and 3x the DS's own screen size, with its frame. */
export const EMU_WIDTHS: Record<EmuSize, number> = { small: 290, medium: 540, large: 800 };
export const EMU_SIZES = ["small", "medium", "large"] as const;

/** Sent (to the window) by anything that wants the game player open: the app turns DeSmuME mode on, which is where the player sits. */
export const OPEN_PLAY = "soul-link-open-play";

/** Where the game player is just now, and what it may ask of the page: it is in the column on the right of the other tabs (`dock`) or in the middle of the Play page (`stage`). */
export interface PlayPlace {
  place: "dock" | "stage";
  /** Closes the column: the game is hidden, and so paused. */
  onHide: () => void;
  /** Opens the Play page, which is where the game is big. */
  onExpand: () => void;
}

/** The room kept for the emulator on the right just now, in pixels (0 when the mode is off). */
export const emuRight = () => Number.parseFloat(document.documentElement.style.getPropertyValue("--emu-right")) || 0;

/** How wide the app has: the window, less what is kept for the emulator. */
export const appWidth = () => document.documentElement.clientWidth - emuRight();

/** Back to the top of the page, which in this mode is the squeezed frame and not the window. */
export function scrollToTop() {
  window.scrollTo({ top: 0 });
  document.querySelector(".emu-frame")?.scrollTo({ top: 0 });
}
