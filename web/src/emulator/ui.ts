// The menus the page shows inside the game (meeting the partner, trading): drawn by the game's worker onto the top screen in the game's own pixels, made like the game's own: the
// list is the look of the game's Start menu (a white panel with a pale green frame and a dark edge, an orange outline on the row the cursor is on), the words are in the dialog box at
// the bottom (white, with the brown edges of the game's window), and both are lettered in the game's own font (gameFont.ts) when it could be read out of the game file. The sizes and
// colours are the game's own, from the table's `ui` block (uiStyle.ts), measured off the real game's screen (Platinum: the Start menu and a person's message window), not guessed, and
// none of them is in this file: another game's windows are another game's numbers. The page decides what is on a screen (a `UiScreen`) and the worker only draws it and says which
// buttons were pressed, so what the player sees is the game's screen, not the page's. Nothing here touches the game's memory.
import type { Emote } from "./followerTalk";
import type { Lettering } from "./gameFont";
import type { MenuPictures } from "./menuArt";
import type { UiStyle } from "./uiStyle";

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

/** The DS's two screens, each 256 by 192 (the bottom one lies under the top one in the picture): the machine's, the same for every game. */
const SCREEN_W = 256;
const SCREEN_H = 192;

const fill = (draw: Context, colour: string, x: number, y: number, w: number, h: number) => {
  draw.fillStyle = colour;
  draw.fillRect(x, y, w, h);
};

/** A rectangle with its corners rounded as the game's windows are: the first rows (and the last) of a window start a little in, by `insets`. */
function rounded(draw: Context, colour: string, x: number, y: number, w: number, h: number, insets: readonly number[]) {
  draw.fillStyle = colour;
  for (let r = 0; r < h; r++) {
    const inset = r < insets.length ? insets[r] : h - 1 - r < insets.length ? insets[h - 1 - r] : 0;
    draw.fillRect(x + inset, y + r, w - 2 * inset, 1);
  }
}

/** The game's list window: a dark edge, a green band, white inside. Returns where the inside starts and how big it is. */
function panel(draw: Context, s: UiStyle, x: number, y: number, w: number, h: number) {
  const { frame, edge, corner } = s.panel;
  rounded(draw, s.colours.edge, x, y, w, h, corner);
  rounded(draw, s.colours.green, x + edge, y + edge, w - 2 * edge, h - 2 * edge, corner);
  fill(draw, s.colours.white, x + frame, y + frame, w - 2 * frame, h - 2 * frame);
  return { x: x + frame, y: y + frame, w: w - 2 * frame, h: h - 2 * frame };
}

/** The orange outline round the row the cursor is on: thick at top and bottom and at the sides, a corner cut. */
function cursorBox(draw: Context, s: UiStyle, x: number, y: number, w: number, h: number) {
  const { bar, side } = s.outline;
  const colour = s.colours.orange;
  fill(draw, colour, x + 1, y, w - 2, bar);
  fill(draw, colour, x + 1, y + h - bar, w - 2, bar);
  fill(draw, colour, x, y + 1, side, h - 2);
  fill(draw, colour, x + w - side, y + 1, side, h - 2);
  fill(draw, colour, x + side, y + bar, 1, 1);
  fill(draw, colour, x + w - side - 1, y + bar, 1, 1);
  fill(draw, colour, x + side, y + h - bar - 1, 1, 1);
  fill(draw, colour, x + w - side - 1, y + h - bar - 1, 1, 1);
}

/** How many letters a message has to print (what `dialog` would draw, the lines it wraps to, without the gaps where a line broke). */
export function lettersOf(lines: readonly string[]): number {
  return lines.join("").replace(/\s/g, "").length;
}

/** The game's dialog box at the bottom of the screen, with up to two lines of words, and the arrow that waits for a button when `more`. With `reveal` only that many letters are drawn so far
 *  (spaces do not count: the game's printer does not wait over a space), and the arrow waits until they all are. */
function dialog(draw: Context, s: UiStyle, letters: Lettering, lines: readonly string[], more = false, reveal?: number) {
  const d = s.dialog;
  const { x, y, w, h } = d;
  rounded(draw, s.colours.white, x, y, w, h, d.outerCorner);
  rounded(draw, s.colours.dialogEdge, x + 1, y + 1, w - 2, h - 2, d.innerCorner);
  fill(draw, s.colours.white, x + d.border, y + d.border, w - 2 * d.border, h - 2 * d.border);
  // The brown edges: a wide one on the right with a pale step in front of it, a narrow one on the left.
  const inside = h - 2 * d.border;
  for (const band of d.leftBands) fill(draw, band.colour, x + band.at, y + d.border, band.width, inside);
  for (const band of d.rightBands) fill(draw, band.colour, x + w - band.at, y + d.border, band.width, inside);
  let left = reveal ?? Infinity;
  wrap(lines, w - d.textRoom, letters).forEach((text, i) => {
    let shown = text;
    if (left !== Infinity) {
      // Cut after the `left`th letter that is not a space.
      let seen = 0;
      let cut = 0;
      while (cut < text.length && seen < left) { if (text[cut] !== " ") seen++; cut++; }
      shown = text.slice(0, cut);
      left -= seen;
    }
    if (shown) ink(draw, s, letters, shown, x + d.textX, y + d.textY + i * d.lineStep);
  });
  if (more && (reveal === undefined || left > 0 || lettersOf(lines) <= reveal)) {
    // The arrow: a white triangle pointing down, with a dark shadow beside it.
    const centre = x + w - d.arrow.fromRight;
    d.arrow.widths.forEach((width, row) => {
      fill(draw, s.colours.arrowShadow, centre - width / 2 + d.arrow.shadow[0], y + d.arrow.top + row + d.arrow.shadow[1], width, 1);
      fill(draw, s.colours.white, centre - width / 2, y + d.arrow.top + row, width, 1);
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
export function listVisible(s: UiStyle): number {
  return Math.floor((s.dialog.y - s.screen.listGap - 2 * s.panel.frame - s.rows.pad) / s.rows.iconRow);
}

/** How wide a panel of short choices is: the widest word, the room the game leaves either side of its words, and the frame. */
export function choicesWidth(words: readonly string[], letters: Pick<Lettering, "width">, s: UiStyle): number {
  return Math.max(s.choices.minWidth, Math.max(0, ...words.map((word) => letters.width(word))) + s.choices.widthPad + 2 * s.panel.frame);
}

const ink = (draw: Context, s: UiStyle, letters: Lettering, text: string, x: number, y: number, dim = false) =>
  letters.draw(draw, text, x, y, dim ? s.colours.dimInk : s.colours.ink, letters.kind === "game" ? (dim ? s.colours.dimShadow : s.colours.inkShadow) : "rgba(0,0,0,0.25)");

/** The pictures a menu is drawn with, and how long (in the game's frames) the cursor has been where it is, and whether it moved there. */
export interface MenuLook {
  pictures: MenuPictures;
  ticks: number;
  arrived: boolean;
}

/** A panel of short choices. With the game's own pictures it is the Start menu: at the top right, each entry with its icon (grey, the chosen one in colour, swelling and wiggling) under the
 *  game's cursor. Without them (a game whose pictures are not known) a plain list ending at the right, its bottom at `bottom` (the top of the screen when that is null). */
function choices(draw: Context, s: UiStyle, letters: Lettering, items: { label: string; enabled?: boolean }[], cursor: number, bottom: number | null, look: MenuLook | null, low = false) {
  const { row, pad, textLift } = s.rows;
  const start = s.startMenu;
  const h = items.length * row + pad + 2 * s.panel.frame;
  const over = s.outline.over;
  if (look) {
    const { x } = start;
    const y = low && bottom !== null ? Math.max(start.y, bottom - h) : start.y;
    const w = Math.max(start.w, start.textX + start.textRight + Math.max(0, ...items.map((item) => letters.width(item.label))));
    const left = x + start.w - w;
    const inner = panel(draw, s, left, y, w, h);
    items.forEach((item, i) => {
      const middleX = left + start.iconX;
      const middleY = y + start.iconY + i * row;
      if (i === cursor) {
        const outline = look.pictures.cursor;
        if (outline && w === start.w) draw.drawImage(outline.image, middleX + outline.dx, middleY + outline.dy);
        else cursorBox(draw, s, inner.x - over, inner.y + i * row, inner.w + 2 * over, row + s.outline.pad);
      }
      const icon = look.pictures.icon(item.label, i === cursor && item.enabled !== false, look.ticks, look.arrived);
      if (icon) draw.drawImage(icon, middleX - s.rows.iconSize / 2, middleY - s.rows.iconSize / 2);
      ink(draw, s, letters, item.label, left + start.textX, inner.y + i * row + textLift, item.enabled === false);
    });
    return;
  }
  const margin = s.choices.margin;
  const w = choicesWidth(items.map((item) => item.label), letters, s);
  const x = SCREEN_W - margin - w;
  const y = bottom === null ? margin : Math.max(margin, bottom - h);
  const inner = panel(draw, s, x, y, w, h);
  items.forEach((item, i) => {
    const top = inner.y + i * row;
    if (i === cursor) cursorBox(draw, s, inner.x - over, top, inner.w + 2 * over, row + s.outline.pad);
    ink(draw, s, letters, item.label, inner.x + s.choices.textX, top + textLift, item.enabled === false);
  });
}

/** A panel of Pokémon, an icon and two lines each, from `x` and `y`, `visible` rows at a time (the cursor on row `cursor` of the whole list, or none). */
function rowsPanel(draw: Context, s: UiStyle, letters: Lettering, rows: readonly UiRow[], icon: (species: number) => CanvasImageSource | null, x: number, y: number, w: number, visible: number, cursor: number | null, empty?: string) {
  const r = s.rows;
  const shown = Math.max(1, Math.min(visible, rows.length));
  const h = shown * r.iconRow + r.pad + 2 * s.panel.frame;
  const inner = panel(draw, s, x, y, w, h);
  if (!rows.length) {
    ink(draw, s, letters, fit(empty ?? "Nothing here.", inner.w - r.emptyRoom, letters), inner.x + r.emptyX, inner.y + r.emptyY, true);
    return;
  }
  const first = cursor === null ? 0 : listTop(cursor, rows.length, visible);
  for (let i = 0; i < shown; i++) {
    const row = rows[first + i];
    if (!row) break;
    const top = inner.y + i * r.iconRow;
    if (cursor !== null && first + i === cursor) cursorBox(draw, s, inner.x - s.outline.over, top, inner.w + 2 * s.outline.over, r.iconRow + s.outline.pad);
    const picture = row.icon ? icon(row.icon) : null;
    if (picture) {
      draw.imageSmoothingEnabled = false;
      draw.drawImage(picture, inner.x + r.iconX, top + r.iconY, r.iconSize, r.iconSize);
    }
    const textX = inner.x + (row.icon ? r.iconTextX : r.bareTextX);
    ink(draw, s, letters, fit(row.label, inner.w - (textX - inner.x) - r.textRoom, letters), textX, top + r.labelY, row.dim);
    if (row.sub) ink(draw, s, letters, fit(row.sub, inner.w - (textX - inner.x) - r.textRoom, letters), textX, top + r.subY, true);
  }
  // Small arrows at the right edge when there are more rows above or below.
  draw.fillStyle = s.colours.ink;
  const edge = inner.x + inner.w - r.scrollInset;
  const last = r.scrollRows - 1;
  if (first > 0) for (let k = 0; k < r.scrollRows; k++) draw.fillRect(edge + last - k, inner.y + r.scrollTop + k, 1 + 2 * k, 1);
  if (first + shown < rows.length) for (let k = 0; k < r.scrollRows; k++) draw.fillRect(edge + last - k, inner.y + inner.h - r.scrollBottom + (last - k), 1 + 2 * k, 1);
}

function drawMenu(draw: Context, s: UiStyle, screen: Extract<UiScreen, { kind: "menu" }>, letters: Lettering, look: MenuLook | null) {
  if (screen.prompt?.length) dialog(draw, s, letters, screen.prompt);
  choices(draw, s, letters, screen.items, screen.cursor, screen.prompt?.length ? s.dialog.y - s.choices.gap : null, look, screen.low);
}

function drawList(draw: Context, s: UiStyle, screen: Extract<UiScreen, { kind: "list" }>, icon: (species: number) => CanvasImageSource | null, letters: Lettering) {
  if (screen.prompt?.length) dialog(draw, s, letters, screen.prompt);
  const margin = s.screen.margin;
  rowsPanel(draw, s, letters, screen.rows, icon, margin, margin, SCREEN_W - 2 * margin, listVisible(s), screen.cursor, screen.empty);
}

function drawMessage(draw: Context, s: UiStyle, screen: Extract<UiScreen, { kind: "message" }>, icon: (species: number) => CanvasImageSource | null, letters: Lettering, look: MenuLook | null, reveal?: number) {
  dialog(draw, s, letters, screen.lines, screen.more, reveal);
  const margin = s.screen.margin;
  if (screen.rows?.length) {
    const wide = screen.choices?.length ? (look ? SCREEN_W - s.startMenu.x : choicesWidth(screen.choices, letters, s) + s.choices.wideGap) : 0;
    rowsPanel(draw, s, letters, screen.rows, icon, margin, margin, SCREEN_W - 2 * margin - wide, screen.rows.length, null);
  }
  if (screen.choices?.length) choices(draw, s, letters, screen.choices.map((label) => ({ label })), screen.cursor ?? 0, s.dialog.y - s.choices.gap, look);
}

/** Draws a screen over the top of the game (the top screen is 256 by 192; nothing goes beyond it). The game is not dimmed behind it: the game's own menus do not. */
export function drawUi(draw: Context, screen: UiScreen, icon: (species: number) => CanvasImageSource | null, letters: Lettering, style: UiStyle, look: MenuLook | null = null, reveal?: number) {
  draw.save();
  draw.beginPath();
  draw.rect(0, 0, SCREEN_W, SCREEN_H);
  draw.clip();
  draw.imageSmoothingEnabled = false;
  if (screen.kind === "menu") drawMenu(draw, style, screen, letters, look);
  else if (screen.kind === "list") drawList(draw, style, screen, icon, letters);
  else drawMessage(draw, style, screen, icon, letters, look, reveal);
  draw.restore();
}

/** What is drawn over the bottom (touch) screen of the game's own party screen and summary, where there is only plain ground (screenPlates.ts says what and when). */
export type Plate =
  /** The level cap, on the party screen. */
  | { kind: "cap"; level: number }
  /** The Pokémon the one on the summary is linked with: its party icon, who it is, how it is. */
  | { kind: "link"; icon: number | null; title: string; sub: string };

/** The battle's turn clock (battleClock.ts): who is choosing, and the time they have left, as `0:45`. */
export interface ClockPlate { label: string; time: string }

/** Draws the turn clock on the top screen's top right, in the look of the level cap's plate: over the sky of the battle, clear of the Pokémon and their boxes. */
export function drawClock(draw: Context, clock: ClockPlate, letters: Lettering, s: UiStyle) {
  draw.save();
  draw.beginPath();
  draw.rect(0, 0, SCREEN_W, SCREEN_H);
  draw.clip();
  draw.imageSmoothingEnabled = false;
  const p = s.plates;
  const frame = s.panel.frame;
  // The name gives way before the time does.
  const room = SCREEN_W - 2 * p.clockInset - 2 * frame - p.capPad - letters.width(` ${clock.time}`);
  const text = `${fit(clock.label, room, letters)} ${clock.time}`;
  const w = letters.width(text) + 2 * frame + p.capPad;
  const inner = panel(draw, s, SCREEN_W - p.clockInset - w, p.clockTop, w, 2 * frame + p.capHeight);
  ink(draw, s, letters, text, inner.x + p.capTextX, inner.y + p.capTextY);
  draw.restore();
}

/** The tab that says the partner is waiting (partnerNotice.ts): its icon's word, the two lines, how far in it is (0 at the screen's edge, 1 in place) and how many of the game's frames
 *  the icon's animation has run. */
export interface NoticePlate { icon: string; text: string; hint: string; shown: number; ticks: number }

/** Draws the notice's tab on the top screen's top right: a plate in the look of the link plate (the game's list window, a picture at the left and two lines), with the menu's own icon
 *  for the thing the partner wants, swelling and wiggling as the Start menu's chosen icon does, sliding down from the edge of the screen as it comes. The hint is the dim second line. */
export function drawNotice(draw: Context, plate: NoticePlate, look: MenuLook | null, letters: Lettering, s: UiStyle) {
  const p = s.plates;
  const frame = s.panel.frame;
  const picture = look ? look.pictures.icon(plate.icon, true, plate.ticks, true) : null;
  const textX = picture ? p.linkTextX : p.linkBareX;
  const room = SCREEN_W - 2 * p.noticeInset - 2 * frame - textX - p.linkRoom;
  const title = fit(plate.text, room, letters);
  const sub = fit(plate.hint, room, letters);
  const w = Math.max(letters.width(title), letters.width(sub)) + textX + p.linkRoom + 2 * frame;
  const h = 2 * frame + p.linkHeight;
  const y = Math.round(p.noticeTop - (1 - plate.shown) * (h + p.noticeTop));
  draw.save();
  draw.beginPath();
  draw.rect(0, 0, SCREEN_W, SCREEN_H);
  draw.clip();
  draw.imageSmoothingEnabled = false;
  const inner = panel(draw, s, SCREEN_W - p.noticeInset - w, y, w, h);
  if (picture) draw.drawImage(picture, inner.x + p.linkIconX, inner.y + p.linkIconY);
  ink(draw, s, letters, title, inner.x + textX, inner.y + s.rows.labelY);
  ink(draw, s, letters, sub, inner.x + textX, inner.y + p.linkSubY, true);
  draw.restore();
}

/** Draws a plate on the bottom screen (which lies under the top one in the picture), in the look of the game's list windows, along the top of the screen's free ground: above its
 *  rings and buttons (measured on the real party screen and summary). */
export function drawPlate(draw: Context, plate: Plate, icon: (species: number) => CanvasImageSource | null, letters: Lettering, s: UiStyle) {
  draw.save();
  draw.translate(0, SCREEN_H);
  draw.beginPath();
  draw.rect(0, 0, SCREEN_W, SCREEN_H);
  draw.clip();
  draw.imageSmoothingEnabled = false;
  const p = s.plates;
  const frame = s.panel.frame;
  if (plate.kind === "cap") {
    const text = `Level cap ${plate.level}`;
    const w = letters.width(text) + 2 * frame + p.capPad;
    const inner = panel(draw, s, Math.round((SCREEN_W - w) / 2), p.top, w, 2 * frame + p.capHeight);
    ink(draw, s, letters, text, inner.x + p.capTextX, inner.y + p.capTextY);
  } else {
    const inner = panel(draw, s, p.linkInset, p.top, SCREEN_W - 2 * p.linkInset, 2 * frame + p.linkHeight);
    const picture = plate.icon ? icon(plate.icon) : null;
    if (picture) draw.drawImage(picture, inner.x + p.linkIconX, inner.y + p.linkIconY, s.rows.iconSize, s.rows.iconSize);
    const textX = inner.x + (picture ? p.linkTextX : p.linkBareX);
    const room = inner.w - (textX - inner.x) - p.linkRoom;
    ink(draw, s, letters, fit(plate.title, room, letters), textX, inner.y + s.rows.labelY);
    ink(draw, s, letters, fit(plate.sub, room, letters), textX, inner.y + p.linkSubY, true);
  }
  draw.restore();
}
