// The map editor's working copy of a game's map. Nothing here knows about a particular game:
// it works on a pack's pictures, which are squares of game tiles drawn at `detail` pixels a tile.
//
// Every square is one canvas, loaded once. Painting copies tile-sized pieces onto those canvases,
// and each stroke remembers what it covered so it can be undone.
import type { MapPack } from "../preview/mapPack";
import { pictureUrl } from "../preview/mapPack";

/** A block of tiles to paint with: one tile from the palette, or a region copied from the map. */
export interface Stamp {
  width: number;
  height: number;
  /** All of it as one picture, `width` by `height` tiles. */
  canvas: HTMLCanvasElement;
}

/** A stamp of a single tile. */
export const single = (tile: HTMLCanvasElement): Stamp => ({ width: 1, height: 1, canvas: tile });

interface Change { square: string; x: number; y: number; data: ImageData }
interface Operation { changes: Map<string, Change> }

const MOST_UNDO = 300;

export class MapDocument {
  /** Pixels along one game tile, and tiles along one square. */
  readonly tile: number;
  readonly squareTiles: number;
  readonly side: number;
  readonly squares = new Map<string, HTMLCanvasElement>();
  /** Squares changed since the last save, by name such as "3_14.png". */
  readonly dirty = new Set<string>();
  loaded = 0;
  readonly total: number;
  onChange: () => void = () => {};

  private undoStack: Operation[] = [];
  private redoStack: Operation[] = [];
  private stroke: Operation | null = null;

  constructor(readonly pack: MapPack) {
    this.tile = pack.detail;
    this.squareTiles = pack.square;
    this.side = pack.detail * pack.square;
    this.total = pack.have.length;
  }

  // --- loading ----------------------------------------------------------------------

  /** Loads every picture, a few at a time. Squares appear as they arrive. */
  async loadAll(): Promise<void> {
    const queue = [...this.pack.have];
    const next = async () => {
      for (let one = queue.shift(); one; one = queue.shift()) {
        await this.load(one[0], one[1]);
        this.loaded++;
        this.onChange();
      }
    };
    await Promise.all(Array.from({ length: 8 }, next));
  }

  private async load(sx: number, sy: number) {
    // Every square of the map has a picture, so a dropped connection is tried again rather than leaving a hole.
    let image: HTMLImageElement | null = null;
    for (let attempt = 0; attempt < 4 && !image; attempt++) {
      const next = new Image();
      // A failed picture can be remembered by the browser, so a retry asks for it under another address.
      next.src = pictureUrl(this.pack, `${sx}_${sy}.png`) + (attempt ? `&retry=${attempt}` : "");
      try {
        await next.decode();
        image = next;
      } catch {
        await new Promise((done) => setTimeout(done, 300 * (attempt + 1)));
      }
    }
    if (!image) return;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = this.side;
    canvas.getContext("2d")!.drawImage(image, 0, 0, this.side, this.side);
    this.squares.set(`${sx}_${sy}`, canvas);
  }

  /** Puts a square back as the pack's own picture has it (after it was reverted on the server). */
  async reload(sx: number, sy: number) {
    this.squares.delete(`${sx}_${sy}`);
    await this.load(sx, sy);
    this.dirty.delete(`${sx}_${sy}.png`);
    this.onChange();
  }

  // --- reading ----------------------------------------------------------------------

  private find(gx: number, gy: number): { canvas: HTMLCanvasElement; x: number; y: number; name: string } | null {
    const n = this.squareTiles;
    const sx = Math.floor(gx / n), sy = Math.floor(gy / n);
    const canvas = this.squares.get(`${sx}_${sy}`);
    if (!canvas) return null;
    return { canvas, x: (gx - sx * n) * this.tile, y: (gy - sy * n) * this.tile, name: `${sx}_${sy}.png` };
  }

  /** Whether there is a picture to paint on at this tile. */
  has(gx: number, gy: number) {
    return !!this.find(gx, gy);
  }

  /** The picture of one tile, as a new canvas. */
  copyTile(gx: number, gy: number): HTMLCanvasElement | null {
    const at = this.find(gx, gy);
    if (!at) return null;
    const copy = document.createElement("canvas");
    copy.width = copy.height = this.tile;
    copy.getContext("2d")!.drawImage(at.canvas, at.x, at.y, this.tile, this.tile, 0, 0, this.tile, this.tile);
    return copy;
  }

  /** A block of tiles copied from the map, in one picture. Where there is no picture it comes out empty. */
  copyRegion(gx: number, gy: number, width: number, height: number): Stamp {
    const canvas = document.createElement("canvas");
    const t = this.tile, n = this.squareTiles;
    canvas.width = width * t;
    canvas.height = height * t;
    const context = canvas.getContext("2d")!;
    // One piece for each square the block overlaps.
    for (let sy = Math.floor(gy / n); sy <= Math.floor((gy + height - 1) / n); sy++) {
      for (let sx = Math.floor(gx / n); sx <= Math.floor((gx + width - 1) / n); sx++) {
        const square = this.squares.get(`${sx}_${sy}`);
        if (!square) continue;
        const x0 = Math.max(gx, sx * n), y0 = Math.max(gy, sy * n);
        const x1 = Math.min(gx + width, (sx + 1) * n), y1 = Math.min(gy + height, (sy + 1) * n);
        context.drawImage(square, (x0 - sx * n) * t, (y0 - sy * n) * t, (x1 - x0) * t, (y1 - y0) * t,
          (x0 - gx) * t, (y0 - gy) * t, (x1 - x0) * t, (y1 - y0) * t);
      }
    }
    return { width, height, canvas };
  }

  /** The colour of one pixel of the map, as [r, g, b, a]. */
  pixelAt(px: number, py: number): [number, number, number, number] | null {
    const sx = Math.floor(px / this.side), sy = Math.floor(py / this.side);
    const canvas = this.squares.get(`${sx}_${sy}`);
    if (!canvas) return null;
    const d = canvas.getContext("2d")!.getImageData(px - sx * this.side, py - sy * this.side, 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
  }

  // --- painting ---------------------------------------------------------------------

  /** Everything painted until `endStroke` is one step of undo. */
  beginStroke() {
    this.stroke = { changes: new Map() };
  }

  endStroke() {
    const stroke = this.stroke;
    this.stroke = null;
    if (!stroke?.changes.size) return;
    this.undoStack.push(stroke);
    if (this.undoStack.length > MOST_UNDO) this.undoStack.shift();
    this.redoStack = [];
    this.onChange();
  }

  private remember(at: { canvas: HTMLCanvasElement; x: number; y: number; name: string }) {
    this.dirty.add(at.name);
    if (!this.stroke) return;
    const key = `${at.name}:${at.x},${at.y}`;
    if (!this.stroke.changes.has(key)) {
      this.stroke.changes.set(key, {
        square: at.name, x: at.x, y: at.y,
        data: at.canvas.getContext("2d")!.getImageData(at.x, at.y, this.tile, this.tile),
      });
    }
  }

  /** Paints one tile-sized piece of a picture (at its pixel position `fromX`, `fromY`) onto the map. */
  paintTile(gx: number, gy: number, from: Stamp, fromX = 0, fromY = 0): boolean {
    const at = this.find(gx, gy);
    if (!at) return false;
    this.remember(at);
    const context = at.canvas.getContext("2d")!;
    // Replace what is there, rather than draw over it.
    context.clearRect(at.x, at.y, this.tile, this.tile);
    context.drawImage(from.canvas, fromX, fromY, this.tile, this.tile, at.x, at.y, this.tile, this.tile);
    return true;
  }

  /** Paints a stamp with its top left at the tile. */
  paintStamp(gx: number, gy: number, stamp: Stamp) {
    for (let y = 0; y < stamp.height; y++) {
      for (let x = 0; x < stamp.width; x++) this.paintTile(gx + x, gy + y, stamp, x * this.tile, y * this.tile);
    }
  }

  /** Fills a block of tiles by repeating the stamp across it, starting at the block's top left. */
  fillRect(x0: number, y0: number, x1: number, y1: number, stamp: Stamp) {
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        this.paintTile(gx, gy, stamp, ((gx - x0) % stamp.width) * this.tile, ((gy - y0) % stamp.height) * this.tile);
      }
    }
  }

  /** Lifts a block off the map: returns it as a stamp and fills the place it was with `gap`, if given. */
  lift(gx: number, gy: number, width: number, height: number, gap: Stamp | null): Stamp {
    const lifted = this.copyRegion(gx, gy, width, height);
    if (gap) this.fillRect(gx, gy, gx + width - 1, gy + height - 1, gap);
    return lifted;
  }

  /** Replaces the joined-up tiles that look like this one with the stamp's pattern. */
  floodFill(gx: number, gy: number, stamp: Stamp, limit = 60000): number {
    const snapshots = new Map<string, ImageData>();
    const n = this.squareTiles, t = this.tile;
    const bytes = (x: number, y: number): Uint8ClampedArray | null => {
      const sx = Math.floor(x / n), sy = Math.floor(y / n);
      const name = `${sx}_${sy}`;
      const canvas = this.squares.get(name);
      if (!canvas) return null;
      let image = snapshots.get(name);
      if (!image) {
        image = canvas.getContext("2d")!.getImageData(0, 0, this.side, this.side);
        snapshots.set(name, image);
      }
      const out = new Uint8ClampedArray(t * t * 4);
      const left = (x - sx * n) * t, top = (y - sy * n) * t;
      for (let row = 0; row < t; row++) {
        const from = ((top + row) * this.side + left) * 4;
        out.set(image.data.subarray(from, from + t * 4), row * t * 4);
      }
      return out;
    };
    const target = bytes(gx, gy);
    if (!target) return 0;
    const same = (other: Uint8ClampedArray) => {
      for (let i = 0; i < target.length; i++) if (other[i] !== target[i]) return false;
      return true;
    };
    const seen = new Set<string>([`${gx},${gy}`]);
    const queue: [number, number][] = [[gx, gy]];
    const found: [number, number][] = [];
    while (queue.length && found.length < limit) {
      const [x, y] = queue.pop()!;
      found.push([x, y]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${x + dx},${y + dy}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const other = bytes(x + dx, y + dy);
        if (other && same(other)) queue.push([x + dx, y + dy]);
      }
    }
    // The pattern lines up with where the click was, so a repeating fill looks the same however far it runs.
    for (const [x, y] of found) {
      const u = (((x - gx) % stamp.width) + stamp.width) % stamp.width;
      const v = (((y - gy) % stamp.height) + stamp.height) % stamp.height;
      this.paintTile(x, y, stamp, u * t, v * t);
    }
    return found.length;
  }

  /** Paints one pixel of the map. */
  paintPixel(px: number, py: number, colour: string) {
    const gx = Math.floor(px / this.tile), gy = Math.floor(py / this.tile);
    const at = this.find(gx, gy);
    if (!at) return;
    this.remember(at);
    const context = at.canvas.getContext("2d")!;
    context.fillStyle = colour;
    context.fillRect(at.x + (px - gx * this.tile), at.y + (py - gy * this.tile), 1, 1);
  }

  // --- undo -------------------------------------------------------------------------

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  /** Trades what is on the map for what the operation remembers, so doing it again undoes it. */
  private swap(operation: Operation) {
    for (const change of operation.changes.values()) {
      const canvas = this.squares.get(change.square.replace(".png", ""));
      if (!canvas) continue;
      const context = canvas.getContext("2d")!;
      const now = context.getImageData(change.x, change.y, this.tile, this.tile);
      context.putImageData(change.data, change.x, change.y);
      change.data = now;
      this.dirty.add(change.square);
    }
  }

  undo() {
    const operation = this.undoStack.pop();
    if (!operation) return;
    this.swap(operation);
    this.redoStack.push(operation);
    this.onChange();
  }

  redo() {
    const operation = this.redoStack.pop();
    if (!operation) return;
    this.swap(operation);
    this.undoStack.push(operation);
    this.onChange();
  }

  // --- saving -----------------------------------------------------------------------

  /** The PNG of one square, ready to send. */
  async png(name: string): Promise<Blob> {
    const canvas = this.squares.get(name.replace(".png", ""))!;
    return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Couldn't make the picture."))), "image/png"));
  }

  /** The overview with the changed squares drawn into it, shrunk the way the overview is. */
  async overview(changed: string[]): Promise<Blob> {
    const scale = this.pack.overview;
    const sheet = document.createElement("canvas");
    sheet.width = this.pack.width * scale;
    sheet.height = this.pack.height * scale;
    const context = sheet.getContext("2d")!;
    const old = new Image();
    old.src = pictureUrl(this.pack, "overview.png");
    await old.decode();
    context.drawImage(old, 0, 0, sheet.width, sheet.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    const small = this.squareTiles * scale;
    for (const name of changed) {
      const [sx, sy] = name.replace(".png", "").split("_").map(Number);
      const canvas = this.squares.get(`${sx}_${sy}`);
      if (canvas) {
        context.clearRect(sx * small, sy * small, small, small);
        context.drawImage(canvas, sx * small, sy * small, small, small);
      }
    }
    return new Promise((resolve, reject) => sheet.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Couldn't make the overview."))), "image/png"));
  }
}
