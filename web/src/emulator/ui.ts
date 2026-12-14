// The menus the page shows inside the game (meeting the partner, trading): drawn by the game's worker onto the top screen in the game's own pixels, in windows made to look like
// the game's, with the site's pixel lettering. The page decides what is on them (a `UiScreen`) and the worker only draws and says which buttons were pressed, so what the player
// sees is the game's screen, not the page's. Nothing here touches the game's memory.
import { drawPixelText, drawShadowedText, textWidth } from "./pixelText";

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

const INK = "#1c2947";
const PAPER = "#f6f4ec";
const FRAME = "#5a86b4";
const FRAME_DARK = "#2c4a78";
const ORANGE = "#f08a1c";
const DIM = "#8a93a6";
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
export function fit(text: string, width: number): string {
  if (textWidth(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && textWidth(`${cut}...`) > width) cut = cut.slice(0, -1);
  return `${cut}...`;
}

/** The first row of a list to show, so that the cursor is on screen with room around it. */
export function listTop(cursor: number, count: number, visible: number): number {
  if (count <= visible) return 0;
  return Math.min(count - visible, Math.max(0, cursor - Math.floor(visible / 2)));
}

export const LIST_VISIBLE = 5;
const ROW_HEIGHT = 30;

function drawMenu(draw: Context, screen: Extract<UiScreen, { kind: "menu" }>) {
  const widest = Math.max(textWidth(screen.title ?? ""), ...screen.items.map((item) => textWidth(item.label)));
  const w = Math.min(160, widest + 30);
  const header = screen.title ? 16 : 0;
  const h = header + screen.items.length * 18 + 10;
  const x = SCREEN_W - 8 - w;
  const y = 8;
  windowBox(draw, x, y, w, h);
  if (screen.title) {
    draw.fillStyle = FRAME;
    draw.fillRect(x + 3, y + 3, w - 6, 13);
    drawShadowedText(draw, fit(screen.title, w - 14), x + 8, y + 4, "#ffffff", "rgba(20,40,80,0.8)");
  }
  screen.items.forEach((item, i) => {
    const top = y + 5 + header + i * 18;
    if (i === screen.cursor) cursorBox(draw, x + 5, top, w - 10, 17);
    drawPixelText(draw, item.label, x + 13, top + 4, item.enabled === false ? DIM : INK);
  });
}

function drawList(draw: Context, screen: Extract<UiScreen, { kind: "list" }>, icon: (species: number) => CanvasImageSource | null) {
  const x = 8;
  const y = 6;
  const w = 240;
  const h = 14 + LIST_VISIBLE * ROW_HEIGHT + 10;
  windowBox(draw, x, y, w, h);
  draw.fillStyle = FRAME;
  draw.fillRect(x + 3, y + 3, w - 6, 13);
  drawShadowedText(draw, screen.title, x + 8, y + 4, "#ffffff", "rgba(20,40,80,0.8)");
  if (screen.hint) {
    const hint = screen.hint;
    drawShadowedText(draw, hint, x + w - 8 - textWidth(hint), y + 4, "#dce8f6", "rgba(20,40,80,0.8)");
  }
  if (!screen.rows.length) {
    drawPixelText(draw, screen.empty ?? "Nothing here.", x + 12, y + 30, DIM);
    return;
  }
  const top = listTop(screen.cursor, screen.rows.length, LIST_VISIBLE);
  for (let i = 0; i < LIST_VISIBLE; i++) {
    const row = screen.rows[top + i];
    if (!row) break;
    const rowY = y + 18 + i * ROW_HEIGHT;
    if (top + i === screen.cursor) cursorBox(draw, x + 5, rowY, w - 10, ROW_HEIGHT - 1);
    const picture = row.icon ? icon(row.icon) : null;
    if (picture) {
      draw.imageSmoothingEnabled = false;
      draw.drawImage(picture, x + 8, rowY - 1, 32, 32);
    }
    const labelX = x + 44;
    const colour = row.dim ? DIM : INK;
    drawPixelText(draw, fit(row.label, w - 56), labelX, rowY + (row.sub ? 3 : 10), colour);
    if (row.sub) drawPixelText(draw, fit(row.sub, w - 56), labelX, rowY + 15, DIM);
  }
  // A mark at the edge when there are more rows above or below.
  if (top > 0) { draw.fillStyle = INK; draw.fillRect(x + w - 12, y + 18, 5, 1); draw.fillRect(x + w - 11, y + 17, 3, 1); draw.fillRect(x + w - 10, y + 16, 1, 1); }
  if (top + LIST_VISIBLE < screen.rows.length) { const by = y + h - 8; draw.fillStyle = INK; draw.fillRect(x + w - 12, by, 5, 1); draw.fillRect(x + w - 11, by + 1, 3, 1); draw.fillRect(x + w - 10, by + 2, 1, 1); }
}

function drawMessage(draw: Context, screen: Extract<UiScreen, { kind: "message" }>) {
  const x = 4;
  const w = 248;
  const lines = screen.lines.slice(0, 4);
  const h = 14 + lines.length * 12 + 6;
  const y = 192 - 4 - h;
  windowBox(draw, x, y, w, h);
  if (screen.title) {
    draw.fillStyle = FRAME;
    draw.fillRect(x + 3, y + 3, w - 6, 13);
    drawShadowedText(draw, fit(screen.title, w - 20), x + 8, y + 4, "#ffffff", "rgba(20,40,80,0.8)");
  }
  lines.forEach((line, i) => drawPixelText(draw, fit(line, w - 20), x + 9, y + (screen.title ? 18 : 6) + i * 12, INK));
  if (screen.choices?.length) {
    const widest = Math.max(...screen.choices.map((choice) => textWidth(choice)));
    const cw = widest + 30;
    const ch = screen.choices.length * 18 + 10;
    const cx = SCREEN_W - 8 - cw;
    const cy = y - 3 - ch;
    windowBox(draw, cx, cy, cw, ch);
    screen.choices.forEach((choice, i) => {
      const top = cy + 5 + i * 18;
      if (i === (screen.cursor ?? 0)) cursorBox(draw, cx + 5, top, cw - 10, 17);
      drawPixelText(draw, choice, cx + 13, top + 4, INK);
    });
  }
}

/** Draws a screen over the top of the game (the top screen is 256 by 192; nothing goes beyond it). */
export function drawUi(draw: Context, screen: UiScreen, icon: (species: number) => CanvasImageSource | null) {
  draw.save();
  draw.beginPath();
  draw.rect(0, 0, 256, 192);
  draw.clip();
  draw.imageSmoothingEnabled = false;
  // The game goes dim behind a menu, as it does behind its own.
  draw.fillStyle = "rgba(10,20,40,0.35)";
  draw.fillRect(0, 0, 256, 192);
  if (screen.kind === "menu") drawMenu(draw, screen);
  else if (screen.kind === "list") drawList(draw, screen, icon);
  else drawMessage(draw, screen);
  draw.restore();
}
