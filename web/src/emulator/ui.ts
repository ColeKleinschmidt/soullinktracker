// The menus the page shows inside the game (meeting the partner, trading): drawn by the game's worker onto the top screen in the game's own pixels, made like the game's own: the
// list is the look of the game's Start menu (a white panel with a pale green frame and a dark edge, an orange outline on the row the cursor is on), the words are in the dialog box at
// the bottom (white, with the brown edges of the game's window), and both are lettered in the game's own font (gameFont.ts) when it could be read out of the game file. The sizes and
// colours are measured off the real game's screen (Platinum: the Start menu and a person's message window), not guessed. The page decides what is on a screen (a `UiScreen`) and the
// worker only draws it and says which buttons were pressed, so what the player sees is the game's screen, not the page's. Nothing here touches the game's memory.
import type { Emote } from "./followerTalk";
import type { Lettering } from "./gameFont";
import type { MenuPictures } from "./menuArt";

export interface UiRow {
  label: string;
  /** A second, smaller line under the label (level and place). */
  sub?: string;
  /** The national number of a Pokémon whose party icon is drawn at the start of the row. */
  icon?: number | null;
  /** Greyed out: it cannot be chosen now. */
  dim?: boolean;
}

export type UiScreen =
  /** A short list of choices in a panel at the right, like the game's Start menu, with words in the dialog box under it when there are some. */
  | { kind: "menu"; items: { label: string; enabled?: boolean }[]; cursor: number; prompt?: string[]; /** Low on the screen, as the game puts its own menu over a party screen. */ low?: boolean }
  /** A tall list (Pokémon) a few rows at a time, with words in the dialog box under it. */
  | { kind: "list"; rows: UiRow[]; cursor: number; empty?: string; prompt?: string[] }
  /** Words in the dialog box, with a panel of rows above it at the left (what each side gives) and choices at the right when there are some. `more` shows the arrow of a message that waits for a button. */
  | { kind: "message"; lines: string[]; more?: boolean; rows?: UiRow[]; choices?: string[]; cursor?: number; emote?: Emote; /** The words are printed a letter at a time, as the game prints its own, and buttons do nothing until they are all out. */ typed?: boolean };

export const UI_BUTTONS = ["up", "down", "left", "right", "a", "b"] as const;
export type UiButton = (typeof UI_BUTTONS)[number];

type Context = OffscreenCanvasRenderingContext2D;

// What the real game's windows are made of (read off its screen).
const INK = "#52525a";
const INK_SHADOW = "#a5a5ad";
const DIM_INK = "#a5a5ad";
const DIM_SHADOW = "#d6d6de";
const WHITE = "#ffffff";
const EDGE = "#314a63";
const GREEN = "#a5e7de";
const ORANGE = "#ff6b10";
const DIALOG_EDGE = "#293129";
const BROWN = "#94735a";
const BROWN_LIGHT = "#b5a594";
const BROWN_PALE = "#ded6ce";
const ARROW_SHADOW = "#423121";

const SCREEN_W = 256;
const SCREEN_H = 192;
/** The dialog box: its place on the top screen (the game's own), and where the words start in it. */
const DIALOG = { x: 2, y: 146, w: 252, h: 44, textX: 14, textY: 5, lineStep: 16 };
/** A row of the Start menu's list is 24 pixels apart, its outline 26 tall; a row with a Pokémon icon is 32 apart. */
const ROW = 24;
const ICON_ROW = 32;
/** The frame of a panel: a two pixel dark edge and a three pixel green band. */
const FRAME = 5;

const fill = (draw: Context, colour: string, x: number, y: number, w: number, h: number) => {
  draw.fillStyle = colour;
  draw.fillRect(x, y, w, h);
};

/** A rectangle with its corners rounded as the game's windows are: the first two rows (and the last two) of a window start a little in. */
function rounded(draw: Context, colour: string, x: number, y: number, w: number, h: number, insets: readonly number[]) {
  draw.fillStyle = colour;
  for (let r = 0; r < h; r++) {
    const inset = r < insets.length ? insets[r] : h - 1 - r < insets.length ? insets[h - 1 - r] : 0;
    draw.fillRect(x + inset, y + r, w - 2 * inset, 1);
  }
}

/** The game's list window: a dark edge, a green band, white inside. Returns where the inside starts and how big it is. */
function panel(draw: Context, x: number, y: number, w: number, h: number) {
  rounded(draw, EDGE, x, y, w, h, [2, 1]);
  rounded(draw, GREEN, x + 2, y + 2, w - 4, h - 4, [2, 1]);
  fill(draw, WHITE, x + FRAME, y + FRAME, w - 2 * FRAME, h - 2 * FRAME);
  return { x: x + FRAME, y: y + FRAME, w: w - 2 * FRAME, h: h - 2 * FRAME };
}

/** The orange outline round the row the cursor is on: two pixels thick on top and bottom, three at the sides, a corner cut. */
function cursorBox(draw: Context, x: number, y: number, w: number, h: number) {
  fill(draw, ORANGE, x + 1, y, w - 2, 2);
  fill(draw, ORANGE, x + 1, y + h - 2, w - 2, 2);
  fill(draw, ORANGE, x, y + 1, 3, h - 2);
  fill(draw, ORANGE, x + w - 3, y + 1, 3, h - 2);
  fill(draw, ORANGE, x + 3, y + 2, 1, 1);
  fill(draw, ORANGE, x + w - 4, y + 2, 1, 1);
  fill(draw, ORANGE, x + 3, y + h - 3, 1, 1);
  fill(draw, ORANGE, x + w - 4, y + h - 3, 1, 1);
}

/** How many letters a message has to print (what `dialog` would draw, the lines it wraps to, without the gaps where a line broke). */
export function lettersOf(lines: readonly string[]): number {
  return lines.join("").replace(/\s/g, "").length;
}

/** The game's dialog box at the bottom of the screen, with up to two lines of words, and the arrow that waits for a button when `more`. With `reveal` only that many letters are drawn so far
 *  (spaces do not count: the game's printer does not wait over a space), and the arrow waits until they all are. */
function dialog(draw: Context, letters: Lettering, lines: readonly string[], more = false, reveal?: number) {
  const { x, y, w, h } = DIALOG;
  rounded(draw, WHITE, x, y, w, h, [1]);
  rounded(draw, DIALOG_EDGE, x + 1, y + 1, w - 2, h - 2, [1]);
  fill(draw, WHITE, x + 3, y + 3, w - 6, h - 6);
  // The brown edges: a wide one on the right with a pale step in front of it, a narrow one on the left.
  const inside = h - 6;
  fill(draw, BROWN, x + 3, y + 3, 4, inside);
  fill(draw, BROWN_LIGHT, x + 7, y + 3, 1, inside);
  fill(draw, BROWN_PALE, x + 8, y + 3, 2, inside);
  fill(draw, BROWN_PALE, x + w - 20, y + 3, 2, inside);
  fill(draw, BROWN_LIGHT, x + w - 18, y + 3, 2, inside);
  fill(draw, BROWN, x + w - 16, y + 3, 13, inside);
  let left = reveal ?? Infinity;
  wrap(lines, w - 40, letters).forEach((text, i) => {
    let shown = text;
    if (left !== Infinity) {
      // Cut after the `left`th letter that is not a space.
      let seen = 0;
      let cut = 0;
      while (cut < text.length && seen < left) { if (text[cut] !== " ") seen++; cut++; }
      shown = text.slice(0, cut);
      left -= seen;
    }
    if (shown) ink(draw, letters, shown, x + DIALOG.textX, y + DIALOG.textY + i * DIALOG.lineStep);
  });
  if (more && (reveal === undefined || left > 0 || lettersOf(lines) <= reveal)) {
    // The arrow: a white triangle pointing down, with a dark shadow to its right and under it.
    const widths = [8, 8, 6, 6, 4, 4, 2, 2];
    const centre = x + w - 9;
    widths.forEach((width, row) => {
      fill(draw, ARROW_SHADOW, centre - width / 2 + 1, y + 32 + row, width, 1);
      fill(draw, WHITE, centre - width / 2, y + 32 + row, width, 1);
    });
  }
}

/** `text` cut to fit `width` pixels, with "..." if it had to be. */
export function fit(text: string, width: number, letters: Pick<Lettering, "width">): string {
  if (letters.width(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && letters.width(`${cut}...`) > width) cut = cut.slice(0, -1);
  return `${cut}...`;
}

/** `lines` as the dialog box shows them: words that do not fit go on to the next line, two lines in all (more would be cut at the end of the second). Each given line starts a line. */
export function wrap(lines: readonly string[], width: number, letters: Pick<Lettering, "width">, most = 2): string[] {
  const out: string[] = [];
  for (const line of lines) {
    let now = "";
    for (const word of line.split(" ")) {
      const longer = now ? `${now} ${word}` : word;
      if (now && letters.width(longer) > width) {
        out.push(now);
        now = word;
      } else now = longer;
    }
    if (now) out.push(now);
  }
  const shown = out.slice(0, most).map((text) => fit(text, width, letters));
  if (out.length > most) shown[most - 1] = fit(`${out[most - 1]} ${out.slice(most).join(" ")}`, width, letters);
  return shown;
}

/** The first row of a list to show, so that the cursor is on screen with room around it. */
export function listTop(cursor: number, count: number, visible: number): number {
  if (count <= visible) return 0;
  return Math.min(count - visible, Math.max(0, cursor - Math.floor(visible / 2)));
}

/** How many rows of Pokémon the tall list shows: the panel runs from the top of the screen to the dialog box. */
export const LIST_VISIBLE = Math.floor((DIALOG.y - 4 - 2 * FRAME - 2) / ICON_ROW);

/** How wide a panel of short choices is: the widest word, the room the game leaves either side of its words, and the frame. */
export function choicesWidth(words: readonly string[], letters: Pick<Lettering, "width">): number {
  return Math.max(66, Math.max(0, ...words.map((word) => letters.width(word))) + 24 + 2 * FRAME);
}

const ink = (draw: Context, letters: Lettering, text: string, x: number, y: number, dim = false) =>
  letters.draw(draw, text, x, y, dim ? DIM_INK : INK, letters.kind === "game" ? (dim ? DIM_SHADOW : INK_SHADOW) : "rgba(0,0,0,0.25)");

/** Where the game's Start menu is on the screen (measured): its panel, and in each row the middle of the icon and where the words start. */
const START_MENU = { x: 154, y: 2, w: 100, iconX: 20, iconY: 18, textX: 34 };

/** The pictures a menu is drawn with, and how long (in the game's frames) the cursor has been where it is, and whether it moved there. */
export interface MenuLook {
  pictures: MenuPictures;
  ticks: number;
  arrived: boolean;
}

/** A panel of short choices. With the game's own pictures it is the Start menu: at the top right, each entry with its icon (grey, the chosen one in colour, swelling and wiggling) under the
 *  game's cursor. Without them (a game whose pictures are not known) a plain list ending at the right, its bottom at `bottom` (the top of the screen when that is null). */
function choices(draw: Context, letters: Lettering, items: { label: string; enabled?: boolean }[], cursor: number, bottom: number | null, look: MenuLook | null, low = false) {
  const h = items.length * ROW + 2 + 2 * FRAME;
  if (look) {
    const { x } = START_MENU;
    const y = low && bottom !== null ? Math.max(START_MENU.y, bottom - h) : START_MENU.y;
    const w = Math.max(START_MENU.w, START_MENU.textX + 14 + Math.max(0, ...items.map((item) => letters.width(item.label))));
    const left = x + START_MENU.w - w;
    const inner = panel(draw, left, y, w, h);
    items.forEach((item, i) => {
      const middleX = left + START_MENU.iconX;
      const middleY = y + START_MENU.iconY + i * ROW;
      if (i === cursor) {
        const outline = look.pictures.cursor;
        if (outline && w === START_MENU.w) draw.drawImage(outline.image, middleX + outline.dx, middleY + outline.dy);
        else cursorBox(draw, inner.x - 1, inner.y + i * ROW, inner.w + 2, ROW + 2);
      }
      const icon = look.pictures.icon(item.label, i === cursor && item.enabled !== false, look.ticks, look.arrived);
      if (icon) draw.drawImage(icon, middleX - 16, middleY - 16);
      ink(draw, letters, item.label, left + START_MENU.textX, inner.y + i * ROW + 5, item.enabled === false);
    });
    return;
  }
  const w = choicesWidth(items.map((item) => item.label), letters);
  const x = SCREEN_W - 2 - w;
  const y = bottom === null ? 2 : Math.max(2, bottom - h);
  const inner = panel(draw, x, y, w, h);
  items.forEach((item, i) => {
    const top = inner.y + i * ROW;
    if (i === cursor) cursorBox(draw, inner.x - 1, top, inner.w + 2, ROW + 2);
    ink(draw, letters, item.label, inner.x + 12, top + 5, item.enabled === false);
  });
}

/** A panel of Pokémon, an icon and two lines each, from `x` and `y`, `visible` rows at a time (the cursor on row `cursor` of the whole list, or none). */
function rowsPanel(draw: Context, letters: Lettering, rows: readonly UiRow[], icon: (species: number) => CanvasImageSource | null, x: number, y: number, w: number, visible: number, cursor: number | null, empty?: string) {
  const shown = Math.max(1, Math.min(visible, rows.length));
  const h = shown * ICON_ROW + 2 + 2 * FRAME;
  const inner = panel(draw, x, y, w, h);
  if (!rows.length) {
    ink(draw, letters, fit(empty ?? "Nothing here.", inner.w - 16, letters), inner.x + 8, inner.y + 8, true);
    return;
  }
  const first = cursor === null ? 0 : listTop(cursor, rows.length, visible);
  for (let i = 0; i < shown; i++) {
    const row = rows[first + i];
    if (!row) break;
    const top = inner.y + i * ICON_ROW;
    if (cursor !== null && first + i === cursor) cursorBox(draw, inner.x - 1, top, inner.w + 2, ICON_ROW + 2);
    const picture = row.icon ? icon(row.icon) : null;
    if (picture) {
      draw.imageSmoothingEnabled = false;
      draw.drawImage(picture, inner.x + 3, top + 1, 32, 32);
    }
    const textX = inner.x + (row.icon ? 40 : 10);
    ink(draw, letters, fit(row.label, inner.w - (textX - inner.x) - 12, letters), textX, top + 1, row.dim);
    if (row.sub) ink(draw, letters, fit(row.sub, inner.w - (textX - inner.x) - 12, letters), textX, top + 17, true);
  }
  // Small arrows at the right edge when there are more rows above or below.
  draw.fillStyle = INK;
  const edge = inner.x + inner.w - 11;
  if (first > 0) for (let k = 0; k < 4; k++) draw.fillRect(edge + 3 - k, inner.y + 3 + k, 1 + 2 * k, 1);
  if (first + shown < rows.length) for (let k = 0; k < 4; k++) draw.fillRect(edge + 3 - k, inner.y + inner.h - 7 + (3 - k), 1 + 2 * k, 1);
}

function drawMenu(draw: Context, screen: Extract<UiScreen, { kind: "menu" }>, letters: Lettering, look: MenuLook | null) {
  if (screen.prompt?.length) dialog(draw, letters, screen.prompt);
  choices(draw, letters, screen.items, screen.cursor, screen.prompt?.length ? DIALOG.y - 2 : null, look, screen.low);
}

function drawList(draw: Context, screen: Extract<UiScreen, { kind: "list" }>, icon: (species: number) => CanvasImageSource | null, letters: Lettering) {
  if (screen.prompt?.length) dialog(draw, letters, screen.prompt);
  rowsPanel(draw, letters, screen.rows, icon, 2, 2, SCREEN_W - 4, LIST_VISIBLE, screen.cursor, screen.empty);
}

function drawMessage(draw: Context, screen: Extract<UiScreen, { kind: "message" }>, icon: (species: number) => CanvasImageSource | null, letters: Lettering, look: MenuLook | null, reveal?: number) {
  dialog(draw, letters, screen.lines, screen.more, reveal);
  if (screen.rows?.length) {
    const wide = screen.choices?.length ? (look ? SCREEN_W - START_MENU.x : choicesWidth(screen.choices, letters) + 6) : 0;
    rowsPanel(draw, letters, screen.rows, icon, 2, 2, SCREEN_W - 4 - wide, screen.rows.length, null);
  }
  if (screen.choices?.length) choices(draw, letters, screen.choices.map((label) => ({ label })), screen.cursor ?? 0, DIALOG.y - 2, look);
}

/** Draws a screen over the top of the game (the top screen is 256 by 192; nothing goes beyond it). The game is not dimmed behind it: the game's own menus do not. */
export function drawUi(draw: Context, screen: UiScreen, icon: (species: number) => CanvasImageSource | null, letters: Lettering, look: MenuLook | null = null, reveal?: number) {
  draw.save();
  draw.beginPath();
  draw.rect(0, 0, SCREEN_W, SCREEN_H);
  draw.clip();
  draw.imageSmoothingEnabled = false;
  if (screen.kind === "menu") drawMenu(draw, screen, letters, look);
  else if (screen.kind === "list") drawList(draw, screen, icon, letters);
  else drawMessage(draw, screen, icon, letters, look, reveal);
  draw.restore();
}

/** What is drawn over the bottom (touch) screen of the game's own party screen and summary, where there is only plain ground (screenPlates.ts says what and when). */
export type Plate =
  /** The level cap, on the party screen. */
  | { kind: "cap"; level: number }
  /** The Pokémon the one on the summary is linked with: its party icon, who it is, how it is. */
  | { kind: "link"; icon: number | null; title: string; sub: string };

/** Draws a plate on the bottom screen (which lies under the top one in the picture), in the look of the game's list windows, along the top of the screen's free ground: above its
 *  rings and buttons (measured on the real party screen and summary). */
export function drawPlate(draw: Context, plate: Plate, icon: (species: number) => CanvasImageSource | null, letters: Lettering) {
  draw.save();
  draw.translate(0, SCREEN_H);
  draw.beginPath();
  draw.rect(0, 0, SCREEN_W, SCREEN_H);
  draw.clip();
  draw.imageSmoothingEnabled = false;
  const top = 3;
  if (plate.kind === "cap") {
    const text = `Level cap ${plate.level}`;
    const w = letters.width(text) + 2 * FRAME + 20;
    const inner = panel(draw, Math.round((SCREEN_W - w) / 2), top, w, 2 * FRAME + 18);
    ink(draw, letters, text, inner.x + 10, inner.y + 1);
  } else {
    const inner = panel(draw, 4, top, SCREEN_W - 8, 2 * FRAME + 34);
    const picture = plate.icon ? icon(plate.icon) : null;
    if (picture) draw.drawImage(picture, inner.x + 3, inner.y + 1, 32, 32);
    const textX = inner.x + (picture ? 40 : 10);
    const room = inner.w - (textX - inner.x) - 8;
    ink(draw, letters, fit(plate.title, room, letters), textX, inner.y + 1);
    ink(draw, letters, fit(plate.sub, room, letters), textX, inner.y + 17, true);
  }
  draw.restore();
}
