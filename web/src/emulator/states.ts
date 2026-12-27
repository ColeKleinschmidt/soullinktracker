// Save states: a snapshot of the whole game at one moment (the core's own, see emulator/stubs.cpp), kept in this browser so the player can go back to it. Pure code (no
// browser storage, no worker) so it is tested on its own; library.ts keeps them and the panel shows them.

/** Slots the player fills by hand, numbered as they see them. */
export const SLOT_COUNT = 8;
/** Automatic states kept, the newest replacing the oldest. */
export const AUTO_COUNT = 5;

/** "s1".."s8" for the player's slots, "a1".."a5" for the automatic ones. */
export type SlotId = string;
export const slotId = (number: number): SlotId => `s${number}`;
export const autoId = (number: number): SlotId => `a${number}`;
export const isAuto = (slot: SlotId) => slot.startsWith("a");
/** The number a slot id carries (1 to 8, or 1 to 3 for an automatic one). */
export const slotNumber = (slot: SlotId) => Number(slot.slice(1));

export interface StateRecord {
  /** `<game>:<slot>`: one record each, so saving over a slot replaces it. */
  key: string;
  /** The game's id (the SHA-1 of its file, see library.ts). */
  game: string;
  slot: SlotId;
  /** When the snapshot was taken (milliseconds since 1970), by the emulator's own worker at the moment it was taken. */
  at: number;
  /** The snapshot, packed (see packState). */
  bytes: Uint8Array;
  /** `hashBytes` of the game's own save as it was in the snapshot (it holds that save too), to tell whether it is the one kept apart. */
  saveHash?: string;
  /** A picture of both screens side by side, a JPEG. */
  thumb: Blob | null;
  /** The game's name, so a state file says what it is for. */
  title: string;
}

export const stateKey = (game: string, slot: SlotId) => `${game}:${slot}`;

// The packed form ---------------------------------------------------------------------------

/** A snapshot is about eleven megabytes as the core makes it and about two squeezed. Squeezing takes a tenth of a second on the thread that does it (Chrome's compressor holds that
 *  thread), so it is not done on the one the game runs on: see squeeze.ts. The mark says which kind of bytes these are. */
const MARK = [0x53, 0x4c, 0x5a, 0x31]; // "SLZ1"

const marked = (bytes: Uint8Array) => bytes.length > MARK.length && MARK.every((byte, index) => bytes[index] === byte);
const canSqueeze = () => typeof CompressionStream === "function" && typeof DecompressionStream === "function";

async function through(bytes: Uint8Array, stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<BufferSource> }): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // A damaged copy fails the other end (the read below says so); the writing side's complaint is the same one, already handled there.
  void writer.write(bytes as BufferSource).then(() => writer.close()).catch(() => undefined);
  void writer.closed.catch(() => undefined);
  const chunks: Uint8Array[] = [];
  const reader = stream.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** The core's snapshot, packed to keep. A browser with no compressor keeps it as it is (it is told apart by the mark). */
export async function packState(raw: Uint8Array): Promise<Uint8Array> {
  if (!canSqueeze()) return raw;
  const squeezed = await through(raw, new CompressionStream("deflate"));
  const out = new Uint8Array(MARK.length + squeezed.length);
  out.set(MARK, 0);
  out.set(squeezed, MARK.length);
  return out;
}

/** What `packState` made, back as the core takes it. Null when it cannot be read (a damaged copy, or squeezed where this browser cannot unsqueeze). */
export async function unpackState(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (!marked(bytes)) return bytes;
  if (!canSqueeze()) return null;
  try {
    return await through(bytes.subarray(MARK.length), new DecompressionStream("deflate"));
  } catch {
    return null;
  }
}

// What to do with them -----------------------------------------------------------------------

/** The first of the player's slots with nothing in it, or null when they are all full. */
export function firstFreeSlot(taken: readonly StateRecord[]): SlotId | null {
  for (let number = 1; number <= SLOT_COUNT; number++) {
    if (!taken.some((one) => one.slot === slotId(number))) return slotId(number);
  }
  return null;
}

/** Where an automatic state taken at `now` goes, and since when that place has been the one being kept up to date. The state is kept often (so that a page that is reloaded or closed
 *  loses little of where the player was), and the older places must not be pushed out by that: `place` (what the last one was) is kept up to date in its own place until it has
 *  been the one for `spacingMs`, and a new place is started only then, so the places stay about a spacing apart (five of them: the last few minutes). `startNew` begins a new
 *  place at once (the game was just moved by a load, so what was there before is kept). */
export function autoSlotFor(autos: readonly StateRecord[], now: number, spacingMs: number, place: { slot: SlotId; since: number } | null, startNew = false): { slot: SlotId; since: number } {
  if (!startNew && place && now >= place.since && now - place.since < spacingMs && autos.some((one) => one.slot === place.slot)) return place;
  return { slot: nextAutoSlot(autos), since: now };
}

/** Where the next automatic state goes: an empty place, else the oldest one's. */
export function nextAutoSlot(autos: readonly StateRecord[]): SlotId {
  let oldest: SlotId = autoId(1);
  let oldestAt = Infinity;
  for (let number = 1; number <= AUTO_COUNT; number++) {
    const found = autos.find((one) => one.slot === autoId(number));
    if (!found) return autoId(number);
    if (found.at < oldestAt) {
      oldest = found.slot;
      oldestAt = found.at;
    }
  }
  return oldest;
}

/** A short fingerprint of some bytes (FNV-1a), as hex: enough to tell two copies of the game's save apart. */
export function hashBytes(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** The game's own save as kept apart from the states: when it was read, and its fingerprint. */
export interface KeptSave {
  modified: number;
  hash?: string;
}

/** The automatic state to start a game from: the newest that holds the game's own save as kept, or one taken after that save was read (so holding it or a newer one). A state
 *  also holds the game's save, so one that holds an older save would put it over a newer one. (Nothing is lost by saying no: the game then starts from its own save.) */
export function resumableState(autos: readonly StateRecord[], save: KeptSave | null): StateRecord | null {
  let best: StateRecord | null = null;
  for (const one of autos) {
    if (!isAuto(one.slot)) continue;
    if (!fitsSave(one.at, one.saveHash, save)) continue;
    if (!best || one.at > best.at) best = one;
  }
  return best;
}

/** Whether a state taken at `at`, holding a save with this fingerprint, may be started from given the game's own save as kept: it holds that save or a newer one (it was taken after the
 *  save was read, or holds the very same bytes). With no save kept, any state may. */
export function fitsSave(at: number, saveHash: string | undefined, save: KeptSave | null): boolean {
  return !save || at >= save.modified || !!(save.hash && saveHash === save.hash);
}

/** The quick slot after this one (the keys step through them, 8 back to 1). */
export const nextQuickSlot = (number: number) => (number % SLOT_COUNT) + 1;

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", or the date. */
export function ago(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "a minute ago" : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" });
}

// A state as a file ----------------------------------------------------------------------------

const FILE_MARK = "SLSTATE1";

export interface StateFileInfo {
  game: string;
  code: string;
  title: string;
  at: number;
}

const toBase64 = (bytes: Uint8Array) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

/** A state as a file the player can keep or move to another browser: a label saying which game it is for (so one for another game is refused), then the packed bytes. */
export async function stateFile(record: StateRecord, code: string): Promise<Uint8Array> {
  const thumb = record.thumb ? toBase64(new Uint8Array(await record.thumb.arrayBuffer())) : null;
  const label = new TextEncoder().encode(JSON.stringify({ game: record.game, code, title: record.title, at: record.at, thumb }));
  const out = new Uint8Array(FILE_MARK.length + 4 + label.length + record.bytes.length);
  out.set(new TextEncoder().encode(FILE_MARK), 0);
  new DataView(out.buffer).setUint32(FILE_MARK.length, label.length, true);
  out.set(label, FILE_MARK.length + 4);
  out.set(record.bytes, FILE_MARK.length + 4 + label.length);
  return out;
}

/** What a state file says it is, and its snapshot; null when it is not one of ours. */
export function readStateFile(file: Uint8Array): { info: StateFileInfo; bytes: Uint8Array; thumb: Blob | null } | null {
  if (file.length < FILE_MARK.length + 4 || new TextDecoder().decode(file.subarray(0, FILE_MARK.length)) !== FILE_MARK) return null;
  const length = new DataView(file.buffer, file.byteOffset).getUint32(FILE_MARK.length, true);
  const start = FILE_MARK.length + 4;
  if (length > 200_000 || start + length >= file.length) return null;
  try {
    const label = JSON.parse(new TextDecoder().decode(file.subarray(start, start + length))) as StateFileInfo & { thumb?: string | null };
    if (typeof label.game !== "string" || !label.game || typeof label.at !== "number") return null;
    const thumb = typeof label.thumb === "string" ? new Blob([fromBase64(label.thumb) as BlobPart], { type: "image/jpeg" }) : null;
    return { info: { game: label.game, code: String(label.code ?? ""), title: String(label.title ?? ""), at: label.at }, bytes: file.subarray(start + length), thumb };
  } catch {
    return null;
  }
}
