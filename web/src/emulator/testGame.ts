// The game the unit tests are written against: Platinum (US), as the table in tools/data parses it. The tests ask the table for the numbers of its screens, windows and timings instead
// of holding their own, so that what a test checks is the table's spec working, not a second copy of it.
import { findGame } from "./gameReader";
import { READER_GAMES } from "./games";

const platinum = findGame(READER_GAMES, "CPUE");
if (!platinum || !platinum.look || !platinum.uiStyle || !platinum.figure) throw new Error("The Platinum table has no usable `look`, `ui` and `figure` blocks.");

export const GAME = platinum;
export const LOOK = platinum.look;
export const STYLE = platinum.uiStyle;
export const FIGURE = platinum.figure;
