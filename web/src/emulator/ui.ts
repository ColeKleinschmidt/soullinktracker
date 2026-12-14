// The menus the page shows inside the game (meeting the partner, trading): drawn by the game's worker onto the top screen in the game's own pixels, in windows made to look like
// the game's, with the game's own lettering (gameFont.ts) when it could be read out of the game file. The page decides what is on them (a `UiScreen`) and the worker only draws and
// says which buttons were pressed, so what the player sees is the game's screen, not the page's. Nothing here touches the game's memory.
import type { Lettering } from "./gameFont";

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
  /** A short list of choices in a window at the right, like the game's own menu. */
  | { kind: "menu"; title?: string; items: { label: string; enabled?: boolean }[]; cursor: number }
  /** A tall list (Pokémon), a few rows at a time, with a title bar. */
  | { kind: "list"; title: string; rows: UiRow[]; cursor: number; empty?: string; hint?: string }
  /** Words in the game's text window at the bottom, with choices above it when there are some. */
  | { kind: "message"; title?: string; lines: string[]; choices?: string[]; cursor?: number };

export const UI_BUTTONS = ["up", "down", "left", "right", "a", "b"] as const;
export type UiButton = (typeof UI_BUTTONS)[number];

type Context = OffscreenCanvasRenderingContext2D;

const INK = "#383840";
const INK_SHADOW = "#b8b8c4";
const PAPER = "#f8f8f4";
const FRAME = "#6e93be";
const FRAME_DARK = "#33527f";
const ORANGE = "#f08a1c";
const DIM = "#9aa2b4";
const SCREEN_W = 256;

/** A window of the game's look: a dark edge, a blue frame, paper inside, with its corners cut. */
function windowBox(draw: Context, x: number, y: number, w: number, h: number) {
  draw.fillStyle = FRAME_DARK;
  draw.fillRect(x + 1, y, w - 2, h);
  draw.fillRect(x, y + 1, w, h - 2);
  draw.fillStyle = FRAME;
  draw.fillRect(x + 2, y + 1, w - 4, h - 2);
  draw.fillRect(x + 1, y + 2, w - 2, h - 4);
  draw.fillStyle = PAPER;
  draw.fillRect(x + 3, y + 3, w - 6, h - 6);
  // A lighter line along the top of the frame.
  draw.fillStyle = "rgba(255,255,255,0.35)";
  draw.fillRect(x + 3, y + 1, w - 6, 1);
}

/** The cursor of the game's menus: an orange outline round the row, two pixels thick, corners cut. */
function cursorBox(draw: Context, x: number, y: number, w: number, h: number) {
  draw.fillStyle = ORANGE;
  draw.fillRect(x + 1, y, w - 2, 2);
  draw.fillRect(x + 1, y + h - 2, w - 2, 2);
  draw.fillRect(x, y + 1, 2, h - 2);
  draw.fillRect(x + w - 2, y + 1, 2, h - 2);
  draw.fillStyle = "rgba(255,226,170,0.55)";
  draw.fillRect(x + 2, y + 2, w - 4, h - 4);
}

/** `text` cut to fit `width` pixels, with "..." if it had to be. */
export function fit(text: string, width: number, letters: Pick<Lettering, "width">): string {
  if (letters.width(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && letters.width(`${cut}...`) > width) cut = cut.slice(0, -1);
  return `${cut}...`;
}

/** The first row of a list to show, so that the cursor is on screen with room around it. */
export function listTop(cursor: number, count: number, visible: number): number {
  if (count <= visible) return 0;
  return Math.min(count - visible, Math.max(0, cursor - Math.floor(visible / 2)));
}

/** How the screens are laid out for a lettering: the rows of a list are two lines and an icon tall, and as many fit as the top screen has room for. */
export function layout(letters: Pick<Lettering, "height">) {
  const line = letters.height;
  const header = line + 4;
  const rowHeight = Math.max(32, 2 * line + 3);
  return { line, header, rowHeight, choiceHeight: line + 5, visible: Math.max(3, Math.floor((192 - 14 - header - 8) / rowHeight)) };
}

const ink = (draw: Context, letters: Lettering, text: string, x: number, y: number, colour = INK) => letters.draw(draw, text, x, y, colour, letters.kind === "game" ? INK_SHADOW : "rgba(0,0,0,0.25)");
const onBlue = (draw: Context, letters: Lettering, text: string, x: number, y: number) => letters.draw(draw, text, x, y, "#ffffff", "rgba(20,40,80,0.85)");

function drawMenu(draw: Context, screen: Extract<UiScreen, { kind: "menu" }>, letters: Lettering) {
  const { header, choiceHeight } = layout(letters);
  const widest = Math.max(letters.width(screen.title ?? ""), ...screen.items.map((item) => letters.width(item.label)));
  const w = Math.min(176, widest + 34);
  const top = screen.title ? header + 1 : 0;
  const h = top + screen.items.length * choiceHeight + 10;
  const x = SCREEN_W - 8 - w;
  const y = 8;
  windowBox(draw, x, y, w, h);
  if (screen.title) {
    draw.fillStyle = FRAME;
    draw.fillRect(x + 3, y + 3, w - 6, header - 2);
    onBlue(draw, letters, fit(screen.title, w - 16, letters), x + 8, y + 3);
  }
  screen.items.forEach((item, i) => {
    const rowTop = y + 5 + top + i * choiceHeight;
    if (i === screen.cursor) cursorBox(draw, x + 5, rowTop, w - 10, choiceHeight - 1);
    ink(draw, letters, item.label, x + 13, rowTop + 2, item.enabled === false ? DIM : INK);
  });
}

function drawList(draw: Context, screen: Extract<UiScreen, { kind: "list" }>, icon: (species: number) => CanvasImageSource | null, letters: Lettering) {
  const { header, rowHeight, visible, line } = layout(letters);
  const x = 8;
  const y = 6;
  const w = 240;
  const h = header + 6 + visible * rowHeight + 8;
  windowBox(draw, x, y, w, h);
  draw.fillStyle = FRAME;
  draw.fillRect(x + 3, y + 3, w - 6, header - 2);
  onBlue(draw, letters, screen.title, x + 8, y + 3);
  if (screen.hint) letters.draw(draw, screen.hint, x + w - 8 - letters.width(screen.hint), y + 3, "#dce8f6", "rgba(20,40,80,0.85)");
  if (!screen.rows.length) {
    ink(draw, letters, screen.empty ?? "Nothing here.", x + 12, y + header + 10, DIM);
    return;
  }
  const first = listTop(screen.cursor, screen.rows.length, visible);
  for (let i = 0; i < visible; i++) {
    const row = screen.rows[first + i];
    if (!row) break;
    const rowY = y + header + 5 + i * rowHeight;
    if (first + i === screen.cursor) cursorBox(draw, x + 5, rowY, w - 10, rowHeight - 1);
    const picture = row.icon ? icon(row.icon) : null;
    if (picture) {
      draw.imageSmoothingEnabled = false;
      draw.drawImage(picture, x + 8, rowY + Math.round((rowHeight - 32) / 2), 32, 32);
    }
    const colour = row.dim ? DIM : INK;
    ink(draw, letters, fit(row.label, w - 58, letters), x + 44, rowY + 1, colour);
    if (row.sub) ink(draw, letters, fit(row.sub, w - 58, letters), x + 44, rowY + 1 + line, DIM);
  }
  // A mark at the edge when there are more rows above or below.
  draw.fillStyle = INK;
  if (first > 0) { draw.fillRect(x + w - 14, y + header + 6, 7, 1); draw.fillRect(x + w - 13, y + header + 5, 5, 1); draw.fillRect(x + w - 12, y + header + 4, 3, 1); draw.fillRect(x + w - 11, y + header + 3, 1, 1); }
  if (first + visible < screen.rows.length) { const by = y + h - 7; draw.fillRect(x + w - 14, by, 7, 1); draw.fillRect(x + w - 13, by + 1, 5, 1); draw.fillRect(x + w - 12, by + 2, 3, 1); draw.fillRect(x + w - 11, by + 3, 1, 1); }
}

function drawMessage(draw: Context, screen: Extract<UiScreen, { kind: "message" }>, letters: Lettering) {
  const { header, line, choiceHeight } = layout(letters);
  const x = 4;
  const w = 248;
  const lines = screen.lines.slice(0, 4);
  const top = screen.title ? header + 1 : 0;
  const h = top + 8 + lines.length * (line + 1) + 4;
  const y = 192 - 4 - h;
  windowBox(draw, x, y, w, h);
  if (screen.title) {
    draw.fillStyle = FRAME;
    draw.fillRect(x + 3, y + 3, w - 6, header - 2);
    onBlue(draw, letters, fit(screen.title, w - 20, letters), x + 8, y + 3);
  }
  lines.forEach((text, i) => ink(draw, letters, fit(text, w - 20, letters), x + 9, y + top + 5 + i * (line + 1)));
  if (screen.choices?.length) {
    const widest = Math.max(...screen.choices.map((choice) => letters.width(choice)));
    const cw = widest + 34;
    const ch = screen.choices.length * choiceHeight + 10;
    const cx = SCREEN_W - 8 - cw;
    const cy = y - 3 - ch;
    windowBox(draw, cx, cy, cw, ch);
    screen.choices.forEach((choice, i) => {
      const rowTop = cy + 5 + i * choiceHeight;
      if (i === (screen.cursor ?? 0)) cursorBox(draw, cx + 5, rowTop, cw - 10, choiceHeight - 1);
      ink(draw, letters, choice, cx + 13, rowTop + 2);
    });
  }
}

/** Draws a screen over the top of the game (the top screen is 256 by 192; nothing goes beyond it). */
export function drawUi(draw: Context, screen: UiScreen, icon: (species: number) => CanvasImageSource | null, letters: Lettering) {
  draw.save();
  draw.beginPath();
  draw.rect(0, 0, 256, 192);
  draw.clip();
  draw.imageSmoothingEnabled = false;
  // The game goes dim behind a menu, as it does behind its own.
  draw.fillStyle = "rgba(10,20,40,0.35)";
  draw.fillRect(0, 0, 256, 192);
  if (screen.kind === "menu") drawMenu(draw, screen, letters);
  else if (screen.kind === "list") drawList(draw, screen, icon, letters);
  else drawMessage(draw, screen, letters);
  draw.restore();
}
