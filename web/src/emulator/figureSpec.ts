// How a person is drawn in a game, as the table's `figure` block says (tools/data/reader_<game>.json): where the game's 32 by 32 picture of a person sits on their tile, which of the
// sheet's pictures is which, and how far nearer to the camera than their feet a person's flat picture is (so that what we draw over the game hides behind the same trees and walls the game's
// people do). Measured on the real game, one game at a time. Plain JSON numbers, not hex text. A missing or incomplete block turns the partner and the following Pokémon off for the game.
import { colour, num, obj, optional, nums } from "./specParse";

export interface FigureSpec {
  /** The side of a person's picture (square), and how far its top left is left of and above the point the person's feet are at. */
  picture: number;
  feet: readonly [number, number];
  /** The sheet's pictures: this many for each way of facing (up, down, left, right in that order), the offset of the running set, which one stands, and which two are the steps. */
  perFacing: number;
  runningOffset: number;
  standing: number;
  stepEven: number;
  stepOdd: number;
  /** The facing taken for one the game does not know. */
  defaultFacing: number;
  /** How much nearer than the point its feet stand on (from the camera) a person's flat picture is (a person the game draws is a flat picture facing the camera, at the distance of the middle
   *  of it: on Platinum the player's own is 13.3 units nearer, 666.5 against 653.2), and how much nearer than a figure of ours the game's picture must be at a pixel to hide it there (less
   *  than the step of one tile, about 9 units for the next tile toward the camera). */
  billboardNearer: number;
  hidingMargin: number;
  /** The shadow under a person or a Pokémon: the width of each row from the top, how many pixels the first row is above the feet, and its colour and how much of it is blended in. */
  shadowRows: readonly number[];
  shadowAbove: number;
  shadowColour: string;
  shadowAlpha: number;
}

/** The table's `figure` block, or null when it is missing or incomplete. */
export function parseFigure(data: unknown): FigureSpec | null {
  return optional(() => {
    const f = obj(data, "figure");
    const [left, up] = nums(f, "feet", "figure", 2);
    return {
      picture: num(f, "picture", "figure"), feet: [left, up] as const, perFacing: num(f, "per_facing", "figure"), runningOffset: num(f, "running_offset", "figure"), standing: num(f, "standing", "figure"),
      stepEven: num(f, "step_even", "figure"), stepOdd: num(f, "step_odd", "figure"), defaultFacing: num(f, "default_facing", "figure"),
      billboardNearer: num(f, "billboard_nearer", "figure"), hidingMargin: num(f, "hiding_margin", "figure"),
      shadowRows: nums(f, "shadow_rows", "figure"), shadowAbove: num(f, "shadow_above", "figure"), shadowColour: colour(f, "shadow_colour", "figure"), shadowAlpha: num(f, "shadow_alpha", "figure"),
    };
  });
}
