// Reading a block of a game's table (tools/data/reader_<game>.json) whose numbers are plain JSON numbers (pixels, colours, frame counts), unlike the address blocks, whose numbers are hex
// text. A block with a part missing or of the wrong kind is refused as a whole (`SpecError`): the feature that reads it is then off for that game, which is the table's rule for every block
// ("a piece a game cannot have yet is left out of its table"), instead of drawing or pressing with a number that was never measured.

export type Obj = Record<string, unknown>;

export class SpecError extends Error {}

export function obj(value: unknown, where: string): Obj {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SpecError(`${where} is missing`);
  return value as Obj;
}

export function num(from: Obj, key: string, where: string): number {
  const value = from[key];
  if (typeof value !== "number" || !Number.isFinite(value)) throw new SpecError(`${where}.${key} is not a number`);
  return value;
}

export function text(from: Obj, key: string, where: string): string {
  const value = from[key];
  if (typeof value !== "string" || !value) throw new SpecError(`${where}.${key} is not text`);
  return value;
}

export function nums(from: Obj, key: string, where: string, length?: number): number[] {
  const value = from[key];
  if (!Array.isArray(value) || value.some((one) => typeof one !== "number" || !Number.isFinite(one)) || (length !== undefined && value.length !== length)) {
    throw new SpecError(`${where}.${key} is not a list of ${length ?? ""} numbers`);
  }
  return value as number[];
}

/** A list of lists of numbers, each `length` long (points, or bands). */
export function rows(from: Obj, key: string, where: string, length: number): number[][] {
  const value = from[key];
  if (!Array.isArray(value)) throw new SpecError(`${where}.${key} is not a list`);
  return value.map((row, i) => {
    if (!Array.isArray(row) || row.length !== length || row.some((one) => typeof one !== "number" || !Number.isFinite(one))) throw new SpecError(`${where}.${key}[${i}] is not ${length} numbers`);
    return row as number[];
  });
}

export type Rgb = readonly [number, number, number];

export function rgb(from: Obj, key: string, where: string): Rgb {
  const [r, g, b] = nums(from, key, where, 3);
  return [r, g, b];
}

/** A colour as the web writes it: "#rrggbb". */
export function colour(from: Obj, key: string, where: string): string {
  const value = text(from, key, where);
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new SpecError(`${where}.${key} is not a colour like #a5e7de`);
  return value.toLowerCase();
}

/** Runs a reader of a block and gives null for a block that is missing or incomplete (the feature is off), while any other fault (a bug in the reader) still surfaces. */
export function optional<T>(read: () => T): T | null {
  try {
    return read();
  } catch (problem) {
    if (problem instanceof SpecError) return null;
    throw problem;
  }
}
