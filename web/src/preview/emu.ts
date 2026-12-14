// The game player beside the other tabs. With a player given (the website), the game is big in the middle of the Home page and, on every other tab, it is docked in a column on the
// right, below the top bar, so the tab keeps the rest of the window. Without one, this is the old DeSmuME mode: the whole app is squeezed into the left of the window, leaving the
// right free for the emulator to sit over.

import { useCallback, useState } from "react";

export type EmuSize = "small" | "medium" | "large";

/** DeSmuME mode (no player given): how much room the emulator gets on the right: its window at 1x, 2x and 3x the DS's own screen size, with its frame. */
export const EMU_WIDTHS: Record<EmuSize, number> = { small: 290, medium: 540, large: 800 };
export const EMU_SIZES = ["small", "medium", "large"] as const;

/** The dock: the game fills the window's height (a screen as big as the column below the bar has the height for, and the tabs keep about 1200 px: the PC needs that), and the player can drag the
 *  column's edge to make it bigger or smaller (the owner, 2026-12-14: "do the dock size, a and b. may have to revert it"). Turned off, the dock is as it was: one column of 290 px, or 548 in a
 *  window 1800 by 1040, the game the largest whole multiple of the DS's screen that fits, and no grip. The game is drawn at a whole multiple of its size and shown smoothly at any other size. */
export const DOCK_FRACTIONAL = false; // the owner, 2026-12-14: "make the game appearance exactly like how it was before, do not redraw" (the smooth scaling made the game softer): back to whole multiples only. true brings the bigger, smoothly scaled dock back.

/** The column is this much wider than the picture in it: its padding, the panel's border and padding, and the screen's own border. */
export const DOCK_EXTRA_PX = 32;
/** The picture may be this narrow (half the DS's screen) and this wide (three times it). */
export const DOCK_MIN_PIXELS = 128;
export const DOCK_MAX_PIXELS = 768;
/** The tabs keep this much when the size is chosen for the player (the PC needs about 1200 px), and this at the very least when they drag it wider. */
export const DOCK_TABS_KEEP_PX = 1200;
export const DOCK_TABS_FLOOR_PX = 760;
/** What is around the screen in the column besides it: the bar of two buttons above and the strip of buttons below, with their gaps; the room left under it; the gap under the top bar. */
export const DOCK_CHROME_PX = 116;
export const DOCK_BOTTOM_PX = 8;
export const DOCK_TOP_GAP_PX = 16;
const LEGACY_WIDTH_1X = 290;
const LEGACY_WIDTH_2X = 548;
/** A window narrower than this has no room for a column beside a tab: the game is put away, and its handle takes the player Home. */
export const DOCK_MIN_WINDOW = 1000;
/** The handle that brings a put-away game back: how much of the right edge it keeps. */
export const DOCK_HANDLE_PX = 40;
/** How long the game takes to fly between the middle of the Home page and the column. */
export const FLIGHT_MS = 420;

/** The window, and how tall the top bar is (the column starts under it). */
export interface DockRoom {
  width: number;
  height: number;
  header: number;
}

/** How wide the picture can be before the column runs out of window height. */
export const dockHeightPixels = (room: DockRoom) => (room.height - (room.header + DOCK_TOP_GAP_PX) - DOCK_CHROME_PX - DOCK_BOTTOM_PX) * (256 / 384);

/** The widest the picture may be, however it is chosen: the height, three times the screen, and the tabs' least room. Never less than the smallest. */
export const dockMaxPixels = (room: DockRoom) => Math.max(DOCK_MIN_PIXELS, Math.min(DOCK_MAX_PIXELS, dockHeightPixels(room), room.width - DOCK_TABS_FLOOR_PX - DOCK_EXTRA_PX));

/** How wide the picture is in the column: what the player dragged it to (`preferred`, in pixels of picture; null: they have not), within what the window allows; else as big as the height
 *  allows while the tabs keep their room, and not smaller than one screen where the window is tall enough for that. */
export function dockPixels(room: DockRoom, preferred: number | null): number {
  const most = dockMaxPixels(room);
  if (preferred !== null) return Math.round(Math.min(most, Math.max(DOCK_MIN_PIXELS, preferred)));
  const byTabs = room.width - DOCK_TABS_KEEP_PX - DOCK_EXTRA_PX;
  return Math.round(Math.min(most, Math.max(byTabs, Math.min(256, most))));
}

/** How wide the column is, in pixels. */
export const dockWidth = (room: DockRoom, preferred: number | null) =>
  DOCK_FRACTIONAL ? dockPixels(room, preferred) + DOCK_EXTRA_PX : room.width >= 1800 && room.height >= 1040 ? LEGACY_WIDTH_2X : LEGACY_WIDTH_1X;

const PIXELS_KEY = "soul-link-dock-pixels";

/** What the player dragged the picture's width to, kept in this browser (null: not dragged, so it is chosen for them). */
export function useDockPreference(): [number | null, (pixels: number | null) => void] {
  const [pixels, setPixels] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem(PIXELS_KEY));
      return Number.isFinite(saved) && saved >= DOCK_MIN_PIXELS && saved <= DOCK_MAX_PIXELS ? saved : null;
    } catch {
      return null;
    }
  });
  const set = useCallback((next: number | null) => {
    setPixels(next);
    try {
      if (next === null) localStorage.removeItem(PIXELS_KEY);
      else localStorage.setItem(PIXELS_KEY, String(Math.round(next)));
    } catch { /* private mode: it just isn't remembered */ }
  }, []);
  return [pixels, set];
}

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
