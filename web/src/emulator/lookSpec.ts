// What a game's own screens look like and how its menus answer, as the table's `look` block says (tools/data/reader_<game>.json): the numbers that partyView.ts recognises the Start menu,
// the party list, the summary and its submenu by (pixels and colours measured on the real game's screens), the button that opens the menu, how long each press and wait is, and the fade
// the game puts between its own screens (curtain.ts). None of it is in the code: another game's screens are another game's numbers. The block's numbers are plain JSON numbers (pixels,
// colours as [r, g, b], frames), not hex text.
import { nums, num, obj, optional, rgb, rows, text, type Obj, type Rgb } from "./specParse";

/** The pixels that tell the game's screens apart (the top screen is 256 wide and 192 tall, the bottom screen below it in the same picture: that is the DS's, not a game's). */
export interface LookSpec {
  /** The button that opens the Start menu on the field (a key of input.ts `BIT`). */
  menuButton: string;
  /** How far apart two colours may be, in each of red, green and blue, to count as the same. */
  slack: number;
  startMenu: {
    /** A column of pixels through the panel's right side, the panel's band and edge colours there, and how far below the band's last row the edge's first is. */
    column: number;
    band: Rgb;
    edge: Rgb;
    edgeBelow: number;
    /** The rows of the picture the bottom of the panel is looked for in. */
    scanFrom: number;
    scanTo: number;
    /** From the panel's bottom to the end of its last row's space, the rows' height, how many a menu may have, and where the first row's outline starts. */
    bottomPad: number;
    rowHeight: number;
    minRows: number;
    maxRows: number;
    firstRowTop: number;
    /** The columns the cursor's outline is looked for in. */
    outlineFrom: number;
    outlineTo: number;
    /** How many entries are below POKéMON, and below SAVE. */
    entriesBelowPokemon: number;
    entriesBelowSave: number;
  };
  /** What the cursor's orange outline is: red over, green between, blue under; how many such pixels in a row of the picture make an outline. */
  outline: { redOver: number; greenOver: number; greenUnder: number; blueUnder: number; count: number };
  submenu: { frame: Rgb; dialog: Rgb; left: readonly [number, number]; right: readonly [number, number]; dialogAt: readonly [number, number] };
  switching: { ink: Rgb; white: Rgb; inkAt: readonly (readonly [number, number])[]; whiteAt: readonly (readonly [number, number])[] };
  partyList: {
    cancelAt: readonly [number, number];
    cancel: Rgb;
    cancelChosen: Rgb;
    /** The left edge and the outline's top row of each party place, in party order. */
    places: readonly (readonly [number, number])[];
    placeWidth: number;
  };
  /** A picture is "black" when its mean on a grid is under `perChannel`; the bottom screen is "blue" when blue leads red by `lead` on more than `share` of a grid's samples. */
  topBlack: { start: number; step: number; perChannel: number };
  bottomBlue: { start: number; step: number; lead: number; share: number };
  fade: { ms: number; steps: number; mostBlackMs: number; steadyFrames: number; blackBelow: number };
  /** The text printed in a message: frames per letter, and the least time (ms) the game keeps the player in a talk. */
  talk: { framesPerLetter: number; leastMs: number };
  /** Frames, presses and waits of the controller that drives the menus (partyView.ts). `tap` is [frames held, frames released]. */
  timing: {
    menuWait: number;
    settle: number;
    aimWait: number;
    cursorTap: readonly [number, number];
    cursorTries: number;
    appearWait: number;
    stopWait: number;
    backFor: number;
    watch: number;
    steadyFrames: number;
    listTries: number;
    pressGap: number;
    pressTap: readonly [number, number];
    submenuTries: number;
    submenuBack: readonly [number, number];
    answerWait: number;
    closeWait: number;
    closeAfter: number;
    closeBack: readonly [number, number];
    unwindWait: number;
    unwindBack: readonly [number, number];
    openTap: readonly [number, number];
    commitTap: readonly [number, number];
    saveHide: number;
    saveTap: readonly [number, number];
    saveStart: readonly [number, number];
    saveWait: number;
    saveEvery: number;
  };
}

const pair = (from: Obj, key: string, where: string): readonly [number, number] => {
  const [a, b] = nums(from, key, where, 2);
  return [a, b];
};
const points = (from: Obj, key: string, where: string): (readonly [number, number])[] => rows(from, key, where, 2).map(([a, b]) => [a, b] as const);

/** The table's `look` block, or null when it is missing or incomplete. */
export function parseLook(data: unknown): LookSpec | null {
  return optional(() => {
    const look = obj(data, "look");
    const menu = obj(look.start_menu, "look.start_menu");
    const outline = obj(look.outline, "look.outline");
    const sub = obj(look.submenu, "look.submenu");
    const swit = obj(look.switching, "look.switching");
    const list = obj(look.party_list, "look.party_list");
    const black = obj(look.top_black, "look.top_black");
    const blue = obj(look.bottom_blue, "look.bottom_blue");
    const fade = obj(look.fade, "look.fade");
    const talk = obj(look.talk, "look.talk");
    const t = obj(look.timing, "look.timing");
    const w = "look.timing";
    return {
      menuButton: text(look, "menu_button", "look"),
      slack: num(look, "slack", "look"),
      startMenu: {
        column: num(menu, "column", "look.start_menu"), band: rgb(menu, "band", "look.start_menu"), edge: rgb(menu, "edge", "look.start_menu"), edgeBelow: num(menu, "edge_below", "look.start_menu"),
        scanFrom: num(menu, "scan_from", "look.start_menu"), scanTo: num(menu, "scan_to", "look.start_menu"), bottomPad: num(menu, "bottom_pad", "look.start_menu"),
        rowHeight: num(menu, "row_height", "look.start_menu"), minRows: num(menu, "min_rows", "look.start_menu"), maxRows: num(menu, "max_rows", "look.start_menu"),
        firstRowTop: num(menu, "first_row_top", "look.start_menu"), outlineFrom: num(menu, "outline_from", "look.start_menu"), outlineTo: num(menu, "outline_to", "look.start_menu"),
        entriesBelowPokemon: num(menu, "entries_below_pokemon", "look.start_menu"), entriesBelowSave: num(menu, "entries_below_save", "look.start_menu"),
      },
      outline: { redOver: num(outline, "red_over", "look.outline"), greenOver: num(outline, "green_over", "look.outline"), greenUnder: num(outline, "green_under", "look.outline"), blueUnder: num(outline, "blue_under", "look.outline"), count: num(outline, "count", "look.outline") },
      submenu: { frame: rgb(sub, "frame", "look.submenu"), dialog: rgb(sub, "dialog", "look.submenu"), left: pair(sub, "left", "look.submenu"), right: pair(sub, "right", "look.submenu"), dialogAt: pair(sub, "dialog_at", "look.submenu") },
      switching: { ink: rgb(swit, "ink", "look.switching"), white: rgb(swit, "white", "look.switching"), inkAt: points(swit, "ink_at", "look.switching"), whiteAt: points(swit, "white_at", "look.switching") },
      partyList: { cancelAt: pair(list, "cancel_at", "look.party_list"), cancel: rgb(list, "cancel", "look.party_list"), cancelChosen: rgb(list, "cancel_chosen", "look.party_list"), places: points(list, "places", "look.party_list"), placeWidth: num(list, "place_width", "look.party_list") },
      topBlack: { start: num(black, "start", "look.top_black"), step: num(black, "step", "look.top_black"), perChannel: num(black, "per_channel", "look.top_black") },
      bottomBlue: { start: num(blue, "start", "look.bottom_blue"), step: num(blue, "step", "look.bottom_blue"), lead: num(blue, "lead", "look.bottom_blue"), share: num(blue, "share", "look.bottom_blue") },
      fade: { ms: num(fade, "ms", "look.fade"), steps: num(fade, "steps", "look.fade"), mostBlackMs: num(fade, "most_black_ms", "look.fade"), steadyFrames: num(fade, "steady_frames", "look.fade"), blackBelow: num(fade, "black_below", "look.fade") },
      talk: { framesPerLetter: num(talk, "frames_per_letter", "look.talk"), leastMs: num(talk, "least_ms", "look.talk") },
      timing: {
        menuWait: num(t, "menu_wait", w), settle: num(t, "settle", w), aimWait: num(t, "aim_wait", w), cursorTap: pair(t, "cursor_tap", w), cursorTries: num(t, "cursor_tries", w),
        appearWait: num(t, "appear_wait", w), stopWait: num(t, "stop_wait", w), backFor: num(t, "back_for", w), watch: num(t, "watch", w), steadyFrames: num(t, "steady_frames", w), listTries: num(t, "list_tries", w),
        pressGap: num(t, "press_gap", w), pressTap: pair(t, "press_tap", w), submenuTries: num(t, "submenu_tries", w), submenuBack: pair(t, "submenu_back", w), answerWait: num(t, "answer_wait", w),
        closeWait: num(t, "close_wait", w), closeAfter: num(t, "close_after", w), closeBack: pair(t, "close_back", w), unwindWait: num(t, "unwind_wait", w), unwindBack: pair(t, "unwind_back", w),
        openTap: pair(t, "open_tap", w), commitTap: pair(t, "commit_tap", w), saveHide: num(t, "save_hide", w), saveTap: pair(t, "save_tap", w), saveStart: pair(t, "save_start", w), saveWait: num(t, "save_wait", w), saveEvery: num(t, "save_every", w),
      },
    };
  });
}
