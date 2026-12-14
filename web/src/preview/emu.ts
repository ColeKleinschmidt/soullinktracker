// The game player beside the other tabs. With a player given (the website), the game is big in the middle of the Home page and, on every other tab, it is docked in a column on the
// right, below the top bar, so the tab keeps the rest of the window. Without one, this is the old DeSmuME mode: the whole app is squeezed into the left of the window, leaving the
// right free for the emulator to sit over.

export type EmuSize = "small" | "medium" | "large";

/** DeSmuME mode (no player given): how much room the emulator gets on the right: its window at 1x, 2x and 3x the DS's own screen size, with its frame. */
export const EMU_WIDTHS: Record<EmuSize, number> = { small: 290, medium: 540, large: 800 };
export const EMU_SIZES = ["small", "medium", "large"] as const;

/** The dock: the DS's screen at its own size (1x) in a column this wide, or at twice that where the window has the room for it as well. The tabs need about 1200 px (the PC does). */
export const DOCK_WIDTH_1X = 290;
export const DOCK_WIDTH_2X = 548;
/** A window narrower than this has no room for a column beside a tab: the game is put away, and its handle takes the player Home. */
export const DOCK_MIN_WINDOW = 1000;
/** The handle that brings a put-away game back: how much of the right edge it keeps. */
export const DOCK_HANDLE_PX = 40;
/** How long the game takes to fly between the middle of the Home page and the column. */
export const FLIGHT_MS = 420;

export const dockWidth = (windowWidth: number, windowHeight: number) => (windowWidth >= 1800 && windowHeight >= 1040 ? DOCK_WIDTH_2X : DOCK_WIDTH_1X);

/** Sent (to the window) by anything that wants the game player open: the app goes to the Home page, which is where the game is big (DeSmuME mode: it is turned on). */
export const OPEN_PLAY = "soul-link-open-play";

/** Where the game player is just now, and what it may ask of the page: it is in the column beside the other tabs (`dock`) or in the middle of the Home page (`stage`). */
export interface PlayPlace {
  place: "dock" | "stage";
  /** Puts the column away: the game is paused, and a handle on the right edge brings it back. */
  onHide: () => void;
  /** Goes Home, which is where the game is big. */
  onExpand: () => void;
  /** The player says whether a game is up (loading or playing): there is nothing to dock when there is none. */
  onActive?: (active: boolean) => void;
  /** The page moves the game between its places; the player puts its function that sizes the screen to the place it is in here, and the page calls it as soon as the game has moved. */
  settle?: { current: (() => void) | null };
}

/** The room kept for the emulator on the right just now, in pixels (0 when there is none). */
export const emuRight = () => Number.parseFloat(document.documentElement.style.getPropertyValue("--emu-right")) || 0;

/** How wide the app has: the window, less what is kept for the emulator. */
export const appWidth = () => document.documentElement.clientWidth - emuRight();

/** Back to the top of the page (in DeSmuME mode that is the squeezed frame, not the window). */
export function scrollToTop() {
  window.scrollTo({ top: 0 });
  document.querySelector(".emu-frame")?.scrollTo({ top: 0 });
}
