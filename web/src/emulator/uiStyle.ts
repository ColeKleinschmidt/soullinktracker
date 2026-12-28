// How a game's own windows look, as the table's `ui` block says (tools/data/reader_<game>.json), for the menus, message boxes and plates the worker draws in the game's look (ui.ts): its
// colours, the frame of its list windows, its message box (place, bands, the arrow that waits for a button), the Start menu's place, the heights of its rows and where the words go in
// them. All of it was measured on the real game's screens, one game at a time, and none of it is in the code: another game's windows are another game's numbers. Colours are "#rrggbb",
// everything else plain JSON numbers (pixels), not hex text.
import { SpecError, colour, nums, num, obj, optional, rows, type Obj } from "./specParse";

/** A band of the message box's side: `at` pixels from the edge it is counted from, `width` wide, in the colour named. */
export interface Band {
  at: number;
  width: number;
  colour: string;
}

export interface UiStyle {
  colours: {
    ink: string; inkShadow: string; dimInk: string; dimShadow: string; white: string; edge: string; green: string; orange: string;
    dialogEdge: string; brown: string; brownLight: string; brownPale: string; arrowShadow: string;
  };
  /** The list window: the band of `edge` at its edge, the whole `frame` (edge and green band) before the white inside, and how many rows (from the top) its corners are cut by. */
  panel: { frame: number; edge: number; corner: readonly number[] };
  /** The orange outline round the row the cursor is on: the thickness at top and bottom (`bar`) and at the sides, how far it reaches past the row's inside at each side (`over`) and in height (`pad`). */
  outline: { bar: number; side: number; over: number; pad: number };
  /** The message box: its place and size on the top screen, where the words start in it and the distance between lines, the room kept at the sides, and its look. */
  dialog: {
    x: number; y: number; w: number; h: number; textX: number; textY: number; lineStep: number; textRoom: number;
    outerCorner: readonly number[]; innerCorner: readonly number[]; border: number;
    /** The bands down the left side (counted from its edge) and the right (counted from its right edge). */
    leftBands: Band[]; rightBands: Band[];
    /** The arrow that waits for a button: the widths of its rows, the distance of its middle from the right edge and of its top from the box's top, and its shadow's offset. */
    arrow: { widths: readonly number[]; fromRight: number; top: number; shadow: readonly [number, number] };
  };
  rows: {
    /** The pitch of a row of words and of a row with a Pokémon's icon, and the padding added to a panel's rows' height. */
    row: number; iconRow: number; pad: number;
    /** Where words sit in a row of the Start menu's kind (down from its top) and the label's place in a row of icons (`labelY`) and the second line's (`subY`). */
    textLift: number; labelY: number; subY: number;
    iconSize: number; iconX: number; iconY: number; iconTextX: number; bareTextX: number;
    /** The room kept at the right of a row's words. */
    textRoom: number;
    /** The words of an empty list: where they start in the panel and the room round them. */
    emptyX: number; emptyY: number; emptyRoom: number;
    /** The small arrows that say there are more rows: their distance from the right edge, their height (and half their width), and how far they are from the panel's top and bottom. */
    scrollInset: number; scrollRows: number; scrollTop: number; scrollBottom: number;
  };
  /** A panel of short choices without the game's pictures: its least width, where the words start, the room added to the widest word, its distance from the screen's edge, and its gap above the message box. */
  choices: { minWidth: number; textX: number; widthPad: number; margin: number; gap: number; wideGap: number };
  /** The Start menu: its panel on the top screen and, in each row, the middle of the icon and where the words start, and the room after the words. */
  startMenu: { x: number; y: number; w: number; iconX: number; iconY: number; textX: number; textRight: number };
  /** The distance of the screen's own edge from lists and rows, and the gap between the list and the message box. */
  screen: { margin: number; listGap: number };
  /** The plates over the bottom screen of the party and summary screens: how far down they are, and the sizes of the level cap's and the link's. */
  plates: {
    top: number; capPad: number; capHeight: number; capTextX: number; capTextY: number;
    /** The battle's turn clock, on the top screen's top right: how far from the top and from the right edge it is (its size and lettering are the level cap's). */
    clockTop: number; clockInset: number;
    /** The notice's tab (a challenge or an offer from the partner), on the top screen's top right: how far from the top and from the right edge it is when it is in place (its size and lettering are the link plate's). */
    noticeTop: number; noticeInset: number;
    linkInset: number; linkHeight: number; linkIconX: number; linkIconY: number; linkTextX: number; linkBareX: number; linkRoom: number; linkSubY: number;
  };
}

const bands = (from: Obj, key: string, where: string): Band[] => rows(from, key, where, 2).map(([at, width], i) => {
  const names = (from[`${key}_colours`] as unknown[]) ?? [];
  const name = names[i];
  if (typeof name !== "string") throw new SpecError(`${where}.${key}_colours[${i}] is not a colour name`);
  return { at, width, colour: name };
});

/** The table's `ui` block, or null when it is missing or incomplete. */
export function parseUiStyle(data: unknown): UiStyle | null {
  return optional(() => {
    const ui = obj(data, "ui");
    const c = obj(ui.colours, "ui.colours");
    const panel = obj(ui.panel, "ui.panel");
    const outline = obj(ui.outline, "ui.outline");
    const d = obj(ui.dialog, "ui.dialog");
    const arrow = obj(d.arrow, "ui.dialog.arrow");
    const r = obj(ui.rows, "ui.rows");
    const ch = obj(ui.choices, "ui.choices");
    const sm = obj(ui.start_menu, "ui.start_menu");
    const sc = obj(ui.screen, "ui.screen");
    const p = obj(ui.plates, "ui.plates");
    const k = (name: string) => colour(c, name, "ui.colours");
    const colours = {
      ink: k("ink"), inkShadow: k("ink_shadow"), dimInk: k("dim_ink"), dimShadow: k("dim_shadow"), white: k("white"), edge: k("edge"), green: k("green"), orange: k("orange"),
      dialogEdge: k("dialog_edge"), brown: k("brown"), brownLight: k("brown_light"), brownPale: k("brown_pale"), arrowShadow: k("arrow_shadow"),
    };
    // A band names its colour by the key of `colours` (written in snake case in the table).
    const named = (list: Band[]) => list.map((band) => {
      const key = band.colour.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()) as keyof typeof colours;
      if (!(key in colours)) throw new SpecError(`ui.dialog: no colour called ${band.colour}`);
      return { ...band, colour: colours[key] };
    });
    const w = "ui.rows";
    const x = "ui.plates";
    return {
      colours,
      panel: { frame: num(panel, "frame", "ui.panel"), edge: num(panel, "edge", "ui.panel"), corner: nums(panel, "corner", "ui.panel") },
      outline: { bar: num(outline, "bar", "ui.outline"), side: num(outline, "side", "ui.outline"), over: num(outline, "over", "ui.outline"), pad: num(outline, "pad", "ui.outline") },
      dialog: {
        x: num(d, "x", "ui.dialog"), y: num(d, "y", "ui.dialog"), w: num(d, "w", "ui.dialog"), h: num(d, "h", "ui.dialog"), textX: num(d, "text_x", "ui.dialog"), textY: num(d, "text_y", "ui.dialog"),
        lineStep: num(d, "line_step", "ui.dialog"), textRoom: num(d, "text_room", "ui.dialog"), outerCorner: nums(d, "outer_corner", "ui.dialog"), innerCorner: nums(d, "inner_corner", "ui.dialog"), border: num(d, "border", "ui.dialog"),
        leftBands: named(bands(d, "left_bands", "ui.dialog")), rightBands: named(bands(d, "right_bands", "ui.dialog")),
        arrow: { widths: nums(arrow, "widths", "ui.dialog.arrow"), fromRight: num(arrow, "from_right", "ui.dialog.arrow"), top: num(arrow, "top", "ui.dialog.arrow"), shadow: nums(arrow, "shadow", "ui.dialog.arrow", 2) as [number, number] },
      },
      rows: {
        row: num(r, "row", w), iconRow: num(r, "icon_row", w), pad: num(r, "pad", w), textLift: num(r, "text_lift", w), labelY: num(r, "label_y", w), subY: num(r, "sub_y", w), iconSize: num(r, "icon_size", w),
        iconX: num(r, "icon_x", w), iconY: num(r, "icon_y", w), iconTextX: num(r, "icon_text_x", w), bareTextX: num(r, "bare_text_x", w), textRoom: num(r, "text_room", w),
        emptyX: num(r, "empty_x", w), emptyY: num(r, "empty_y", w), emptyRoom: num(r, "empty_room", w), scrollInset: num(r, "scroll_inset", w), scrollRows: num(r, "scroll_rows", w), scrollTop: num(r, "scroll_top", w), scrollBottom: num(r, "scroll_bottom", w),
      },
      choices: { minWidth: num(ch, "min_width", "ui.choices"), textX: num(ch, "text_x", "ui.choices"), widthPad: num(ch, "width_pad", "ui.choices"), margin: num(ch, "margin", "ui.choices"), gap: num(ch, "gap", "ui.choices"), wideGap: num(ch, "wide_gap", "ui.choices") },
      startMenu: { x: num(sm, "x", "ui.start_menu"), y: num(sm, "y", "ui.start_menu"), w: num(sm, "w", "ui.start_menu"), iconX: num(sm, "icon_x", "ui.start_menu"), iconY: num(sm, "icon_y", "ui.start_menu"), textX: num(sm, "text_x", "ui.start_menu"), textRight: num(sm, "text_right", "ui.start_menu") },
      screen: { margin: num(sc, "margin", "ui.screen"), listGap: num(sc, "list_gap", "ui.screen") },
      plates: {
        top: num(p, "top", x), capPad: num(p, "cap_pad", x), capHeight: num(p, "cap_height", x), capTextX: num(p, "cap_text_x", x), capTextY: num(p, "cap_text_y", x), clockTop: num(p, "clock_top", x), clockInset: num(p, "clock_inset", x), noticeTop: num(p, "notice_top", x), noticeInset: num(p, "notice_inset", x), linkInset: num(p, "link_inset", x),
        linkHeight: num(p, "link_height", x), linkIconX: num(p, "link_icon_x", x), linkIconY: num(p, "link_icon_y", x), linkTextX: num(p, "link_text_x", x), linkBareX: num(p, "link_bare_x", x),
        linkRoom: num(p, "link_room", x), linkSubY: num(p, "link_sub_y", x),
      },
    };
  });
}
