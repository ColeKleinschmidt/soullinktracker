// The map editor's document logic (editorCore.ts): painting, filling, copying, lifting, and undo and redo. The document works on browser canvases, and these
// tests run without a browser, so a small canvas made of plain pixels stands in for them: it does what the document asks of a canvas (clear, fill, copy a piece
// of one picture onto another with the usual "draw over", read and put back pixels) and nothing more. The games' real pictures are never needed.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { MapPack } from "../preview/mapPack";
import { MapDocument, single, type Stamp } from "./editorCore";

type Colour = [number, number, number, number];

/** One pixel colour from the strings the document paints with ("#00ff00") and the ones these tests do ("rgb(1, 2, 3)"). */
function parse(style: string): Colour {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(style);
  if (hex) return [parseInt(hex[1], 16), parseInt(hex[2], 16), parseInt(hex[3], 16), 255];
  const rgb = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/.exec(style);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), Math.round(255 * Number(rgb[4] ?? 1))];
  throw new Error(`The test canvas does not know the colour ${style}.`);
}

class FakeContext {
  fillStyle = "#000000";
  constructor(private readonly canvas: FakeCanvas) {}

  clearRect(x: number, y: number, width: number, height: number) {
    this.each(x, y, width, height, (at) => this.canvas.data.fill(0, at, at + 4));
  }

  fillRect(x: number, y: number, width: number, height: number) {
    const colour = parse(this.fillStyle);
    this.each(x, y, width, height, (at) => this.canvas.data.set(colour, at));
  }

  getImageData(x: number, y: number, width: number, height: number) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < height; row++) {
      const from = ((y + row) * this.canvas.width + x) * 4;
      data.set(this.canvas.data.subarray(from, from + width * 4), row * width * 4);
    }
    return { data, width, height };
  }

  putImageData(image: { data: Uint8ClampedArray; width: number; height: number }, x: number, y: number) {
    for (let row = 0; row < image.height; row++) {
      this.canvas.data.set(image.data.subarray(row * image.width * 4, (row + 1) * image.width * 4), ((y + row) * this.canvas.width + x) * 4);
    }
  }

  /** The nine-number form of drawImage, at the same size, drawn over what is there (a clear pixel leaves it as it was). */
  drawImage(from: FakeCanvas, sx: number, sy: number, width: number, height: number, dx: number, dy: number, dWidth: number, dHeight: number) {
    expect([dWidth, dHeight]).toEqual([width, height]);
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const s = ((sy + row) * from.width + sx + column) * 4, d = ((dy + row) * this.canvas.width + dx + column) * 4;
        const sa = from.data[s + 3] / 255, da = this.canvas.data[d + 3] / 255, out = sa + da * (1 - sa);
        for (let channel = 0; channel < 3; channel++) {
          this.canvas.data[d + channel] = out === 0 ? 0 : Math.round((from.data[s + channel] * sa + this.canvas.data[d + channel] * da * (1 - sa)) / out);
        }
        this.canvas.data[d + 3] = Math.round(out * 255);
      }
    }
  }

  private each(x: number, y: number, width: number, height: number, act: (at: number) => void) {
    for (let row = y; row < y + height; row++) for (let column = x; column < x + width; column++) act((row * this.canvas.width + column) * 4);
  }
}

class FakeCanvas {
  data = new Uint8ClampedArray(0);
  private wide = 0;
  private high = 0;
  private context = new FakeContext(this);
  constructor(width = 0, height = 0) {
    this.width = width;
    this.height = height;
  }
  // The editor makes a canvas and then sizes it, so a new size gives it new, clear pixels.
  get width() { return this.wide; }
  set width(value: number) { this.wide = value; this.data = new Uint8ClampedArray(this.wide * this.high * 4); }
  get height() { return this.high; }
  set height(value: number) { this.high = value; this.data = new Uint8ClampedArray(this.wide * this.high * 4); }
  getContext() { return this.context; }
}

/** `copyRegion` and `copyTile` make their canvases with `document.createElement`. */
function useFakeDocument() {
  vi.stubGlobal("document", { createElement: () => new FakeCanvas() });
}

/** Pixels along a tile, tiles along a square: small, so a test can see every pixel. */
const T = 2, N = 3;
const RED: Colour = [255, 0, 0, 255], GREEN: Colour = [0, 255, 0, 255], BLUE: Colour = [0, 0, 255, 255], CLEAR: Colour = [0, 0, 0, 0];

const canvas = (width: number, height: number) => new FakeCanvas(width, height) as unknown as HTMLCanvasElement;
const context = (from: HTMLCanvasElement) => from.getContext("2d") as unknown as FakeContext;

/** A document of the squares named ("0_0", "1_0"...), every pixel clear. */
function newDocument(names = ["0_0", "1_0", "0_1"]) {
  const pack = { detail: T, square: N, have: names.map((name) => name.split("_").map(Number)) } as unknown as MapPack;
  const doc = new MapDocument(pack);
  for (const name of names) doc.squares.set(name, canvas(T * N, T * N));
  return doc;
}

/** A canvas of tiles, each one colour: `colours[row][column]`. */
function picture(colours: Colour[][]): HTMLCanvasElement {
  const made = canvas(colours[0].length * T, colours.length * T);
  colours.forEach((row, y) => row.forEach((colour, x) => {
    context(made).fillStyle = `rgb(${colour[0]}, ${colour[1]}, ${colour[2]}, ${colour[3] / 255})`;
    context(made).fillRect(x * T, y * T, T, T);
  }));
  return made;
}
const solid = (colour: Colour): Stamp => single(picture([[colour]]));
const stampOf = (colours: Colour[][]): Stamp => ({ width: colours[0].length, height: colours.length, canvas: picture(colours) });

/** Paints a block of the map straight onto its squares: the start of a test, not an edit (it is not undone and marks nothing). */
function lay(doc: MapDocument, gx: number, gy: number, width: number, height: number, colour: Colour) {
  for (let y = gy; y < gy + height; y++) {
    for (let x = gx; x < gx + width; x++) {
      const square = doc.squares.get(`${Math.floor(x / N)}_${Math.floor(y / N)}`)!;
      context(square).fillStyle = `rgb(${colour[0]}, ${colour[1]}, ${colour[2]}, ${colour[3] / 255})`;
      context(square).fillRect((x % N) * T, (y % N) * T, T, T);
    }
  }
}

/** The colour of a tile (its top left pixel; the tests paint whole tiles). */
const tileAt = (doc: MapDocument, gx: number, gy: number) => doc.pixelAt(gx * T, gy * T);
const pixelsOf = (stamp: Stamp, x: number, y: number) => Array.from(context(stamp.canvas).getImageData(x * T, y * T, 1, 1).data);

beforeEach(useFakeDocument);
afterEach(() => vi.unstubAllGlobals());

describe("painting", () => {
  test("a painted tile replaces what was there instead of blending with it", () => {
    const doc = newDocument();
    lay(doc, 0, 0, 1, 1, RED);
    // Half see-through: drawn over red it would be pink; the editor replaces the tile, so what is left is the stamp itself.
    doc.paintTile(0, 0, solid([0, 0, 255, 128]));
    expect(tileAt(doc, 0, 0)).toEqual([0, 0, 255, 128]);
  });

  test("a tile outside every picture is refused and marks nothing", () => {
    const doc = newDocument(["0_0"]);
    expect(doc.has(N, 0)).toBe(false);
    expect(doc.paintTile(N, 0, solid(RED))).toBe(false);
    expect(doc.dirty.size).toBe(0);
  });

  test("painting marks the square it is in, and only that one", () => {
    const doc = newDocument();
    doc.paintTile(N, 0, solid(RED));
    expect([...doc.dirty]).toEqual(["1_0.png"]);
  });

  test("a stamp lands with its top left on the tile, across the edge of a square", () => {
    const doc = newDocument();
    doc.paintStamp(N - 1, 0, stampOf([[RED, GREEN], [BLUE, RED]]));
    expect([tileAt(doc, N - 1, 0), tileAt(doc, N, 0), tileAt(doc, N - 1, 1), tileAt(doc, N, 1)]).toEqual([RED, GREEN, BLUE, RED]);
    expect([...doc.dirty].sort()).toEqual(["0_0.png", "1_0.png"]);
  });

  test("a single pixel is painted and read back, and its neighbours are left alone", () => {
    const doc = newDocument();
    doc.paintPixel(3, 1, "#00ff00");
    expect(doc.pixelAt(3, 1)).toEqual(GREEN);
    expect([doc.pixelAt(2, 1), doc.pixelAt(4, 1), doc.pixelAt(3, 0), doc.pixelAt(3, 2)]).toEqual([CLEAR, CLEAR, CLEAR, CLEAR]);
    expect(doc.pixelAt(1000, 1000)).toBeNull();
  });
});

describe("rectangle", () => {
  test("a stamp is repeated across the block, starting from the block's top left", () => {
    const doc = newDocument(["0_0", "1_0", "0_1", "1_1"]);
    const stamp = stampOf([[RED, GREEN], [BLUE, CLEAR]]);
    doc.fillRect(1, 1, 4, 3, stamp);
    for (let y = 1; y <= 3; y++) {
      for (let x = 1; x <= 4; x++) expect(tileAt(doc, x, y)).toEqual(pixelsOf(stamp, (x - 1) % 2, (y - 1) % 2));
    }
    // Nothing outside the block.
    expect([tileAt(doc, 0, 1), tileAt(doc, 5, 2), tileAt(doc, 2, 0), tileAt(doc, 2, 4)]).toEqual([CLEAR, CLEAR, CLEAR, CLEAR]);
  });
});

describe("fill", () => {
  test("it fills the joined-up tiles that look the same, across squares, and stops at a different tile", () => {
    const doc = newDocument();
    lay(doc, 4, 0, 1, 3, RED); // a wall down the second square's middle column
    const filled = doc.floodFill(0, 0, solid(BLUE));
    // Columns 0 to 3 of the first two squares' three rows, and the square below them (columns 0 to 2, rows 3 to 5), joined along its top edge.
    expect(filled).toBe(4 * 3 + 3 * 3);
    expect(tileAt(doc, 3, 1)).toEqual(BLUE);
    expect(tileAt(doc, 2, 5)).toEqual(BLUE);
    // The wall stays, and so does what lies beyond it.
    expect([tileAt(doc, 4, 1), tileAt(doc, 5, 1)]).toEqual([RED, CLEAR]);
  });

  test("a repeating pattern lines up with the tile that was clicked, in both directions", () => {
    const doc = newDocument();
    doc.floodFill(2, 1, stampOf([[RED, BLUE]]));
    expect([tileAt(doc, 2, 1), tileAt(doc, 3, 1), tileAt(doc, 1, 1), tileAt(doc, 0, 1)]).toEqual([RED, BLUE, BLUE, RED]);
  });

  test("clicking where there is no picture fills nothing", () => {
    const doc = newDocument(["0_0"]);
    expect(doc.floodFill(40, 40, solid(RED))).toBe(0);
    expect(doc.dirty.size).toBe(0);
  });

  test("it stops at the limit it is given", () => {
    const doc = newDocument();
    expect(doc.floodFill(0, 0, solid(RED), 5)).toBe(5);
  });

  test("a fill is one step of undo when it is a stroke", () => {
    const doc = newDocument();
    doc.beginStroke();
    doc.floodFill(0, 0, solid(GREEN));
    doc.endStroke();
    expect(tileAt(doc, 2, 2)).toEqual(GREEN);
    doc.undo();
    expect([tileAt(doc, 0, 0), tileAt(doc, 2, 2), tileAt(doc, 1, 4)]).toEqual([CLEAR, CLEAR, CLEAR]);
  });
});

describe("copy and lift", () => {
  test("a block copied from the map is the same tiles, across the edge of a square", () => {
    const doc = newDocument(["0_0", "1_0", "0_1", "1_1"]);
    for (let y = 0; y < 2 * N; y++) for (let x = 0; x < 2 * N; x++) lay(doc, x, y, 1, 1, [x * 40, y * 40, 7, 255]);
    const copy = doc.copyRegion(N - 1, N - 1, 3, 2);
    expect([copy.width, copy.height]).toEqual([3, 2]);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 3; x++) expect(pixelsOf(copy, x, y)).toEqual([(N - 1 + x) * 40, (N - 1 + y) * 40, 7, 255]);
  });

  test("where there is no picture a copy comes out clear", () => {
    const doc = newDocument(["0_0"]);
    lay(doc, 0, 0, N, N, RED);
    const copy = doc.copyRegion(N - 1, 0, 2, 1);
    expect([pixelsOf(copy, 0, 0), pixelsOf(copy, 1, 0)]).toEqual([RED, CLEAR]);
  });

  test("a copy is its own picture: painting the map afterwards does not change it", () => {
    const doc = newDocument();
    lay(doc, 1, 1, 1, 1, RED);
    const copy = doc.copyRegion(1, 1, 1, 1);
    doc.paintTile(1, 1, solid(BLUE));
    expect(pixelsOf(copy, 0, 0)).toEqual(RED);
  });

  test("a single tile is copied as its own picture", () => {
    const doc = newDocument();
    lay(doc, 2, 1, 1, 1, GREEN);
    const tile = doc.copyTile(2, 1)!;
    expect(Array.from(context(tile).getImageData(0, 0, 1, 1).data)).toEqual(GREEN);
    expect(doc.copyTile(100, 100)).toBeNull();
  });

  test("lifting a block returns it and leaves the gap's pattern in its place; one undo puts it back", () => {
    const doc = newDocument();
    lay(doc, 1, 1, 2, 2, RED);
    doc.beginStroke();
    const lifted = doc.lift(1, 1, 2, 2, solid(GREEN));
    doc.endStroke();
    expect([pixelsOf(lifted, 0, 0), pixelsOf(lifted, 1, 1)]).toEqual([RED, RED]);
    expect([tileAt(doc, 1, 1), tileAt(doc, 2, 2)]).toEqual([GREEN, GREEN]);
    doc.undo();
    expect([tileAt(doc, 1, 1), tileAt(doc, 2, 2)]).toEqual([RED, RED]);
  });

  test("lifting with no gap takes a copy and leaves the map as it was", () => {
    const doc = newDocument();
    lay(doc, 0, 0, 1, 1, BLUE);
    const lifted = doc.lift(0, 0, 1, 1, null);
    expect(pixelsOf(lifted, 0, 0)).toEqual(BLUE);
    expect(tileAt(doc, 0, 0)).toEqual(BLUE);
    expect(doc.dirty.size).toBe(0);
  });
});

describe("undo and redo", () => {
  test("everything painted in one stroke is one step", () => {
    const doc = newDocument();
    doc.beginStroke();
    doc.paintTile(0, 0, solid(RED));
    doc.paintTile(N, 0, solid(GREEN));
    doc.paintPixel(1, 1, "#0000ff");
    doc.endStroke();
    doc.undo();
    expect([tileAt(doc, 0, 0), tileAt(doc, N, 0), doc.pixelAt(1, 1)]).toEqual([CLEAR, CLEAR, CLEAR]);
    expect(doc.canUndo).toBe(false);
  });

  test("a tile painted twice in a stroke goes back to what it was before the stroke, not to the first paint", () => {
    const doc = newDocument();
    lay(doc, 0, 0, 1, 1, BLUE);
    doc.beginStroke();
    doc.paintTile(0, 0, solid(RED));
    doc.paintTile(0, 0, solid(GREEN));
    doc.endStroke();
    doc.undo();
    expect(tileAt(doc, 0, 0)).toEqual(BLUE);
  });

  test("redo does it again, and undo again takes it back", () => {
    const doc = newDocument();
    doc.beginStroke();
    doc.paintTile(1, 1, solid(RED));
    doc.endStroke();
    doc.undo();
    expect(doc.canRedo).toBe(true);
    doc.redo();
    expect(tileAt(doc, 1, 1)).toEqual(RED);
    expect(doc.canRedo).toBe(false);
    doc.undo();
    expect(tileAt(doc, 1, 1)).toEqual(CLEAR);
  });

  test("steps come back in the order they were made, newest first", () => {
    const doc = newDocument();
    for (const colour of [RED, GREEN, BLUE]) {
      doc.beginStroke();
      doc.paintTile(0, 0, solid(colour));
      doc.endStroke();
    }
    doc.undo();
    expect(tileAt(doc, 0, 0)).toEqual(GREEN);
    doc.undo();
    expect(tileAt(doc, 0, 0)).toEqual(RED);
    doc.redo();
    doc.redo();
    expect(tileAt(doc, 0, 0)).toEqual(BLUE);
  });

  test("a new stroke after an undo ends the redo", () => {
    const doc = newDocument();
    doc.beginStroke();
    doc.paintTile(0, 0, solid(RED));
    doc.endStroke();
    doc.undo();
    doc.beginStroke();
    doc.paintTile(1, 0, solid(GREEN));
    doc.endStroke();
    expect(doc.canRedo).toBe(false);
  });

  test("a stroke that changed nothing is not a step", () => {
    const doc = newDocument(["0_0"]);
    doc.beginStroke();
    doc.paintTile(50, 50, solid(RED));
    doc.endStroke();
    expect(doc.canUndo).toBe(false);
  });

  test("painting outside a stroke marks the square but cannot be undone", () => {
    const doc = newDocument();
    doc.paintTile(0, 0, solid(RED));
    expect(doc.dirty.has("0_0.png")).toBe(true);
    expect(doc.canUndo).toBe(false);
  });

  test("undoing marks the squares as changed, so saving puts them right on the server too", () => {
    const doc = newDocument();
    doc.beginStroke();
    doc.paintTile(0, 0, solid(RED));
    doc.endStroke();
    doc.dirty.clear();
    doc.undo();
    expect(doc.dirty.has("0_0.png")).toBe(true);
  });

  test("undo and redo with nothing to do change nothing and say nothing", () => {
    const doc = newDocument();
    const changed = vi.fn();
    doc.onChange = changed;
    doc.undo();
    doc.redo();
    expect(changed).not.toHaveBeenCalled();
  });

  test("the page is told after a stroke, an undo and a redo", () => {
    const doc = newDocument();
    const changed = vi.fn();
    doc.onChange = changed;
    doc.beginStroke();
    doc.paintTile(0, 0, solid(RED));
    doc.endStroke();
    doc.undo();
    doc.redo();
    expect(changed).toHaveBeenCalledTimes(3);
  });

  test("the last 300 steps can be undone, and no more", () => {
    const doc = newDocument();
    // 301 strokes, each its own colour on the same tile: the first is the one that is forgotten.
    for (let step = 1; step <= 301; step++) {
      doc.beginStroke();
      doc.paintTile(0, 0, solid([step % 250, 1, 0, 255]));
      doc.endStroke();
    }
    let undone = 0;
    while (doc.canUndo) { doc.undo(); undone++; }
    expect(undone).toBe(300);
    expect(tileAt(doc, 0, 0)).toEqual([1, 1, 0, 255]);
  });
});
