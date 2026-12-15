// A headless DeSmuME core for experiments (tools/lab/README.md): set SOULLINK_ROM to your own Platinum ROM and SOULLINK_STATE to a raw state of the game standing in a town.
// Loads the core from web/public/emulator, then: load the real ROM, a raw state, run frames, read and write the game's memory, screenshot, take the game's own save.
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { pathToFileURL } from "node:url";
export const BIT = { right: 0, left: 1, down: 2, up: 3, start: 4, select: 5, b: 6, a: 7, y: 8, x: 9, l: 10, r: 11 };
const REPO = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/\/$/, "");
export const ROM = process.env.SOULLINK_ROM ?? "";
export const STATE = process.env.SOULLINK_STATE ?? "";
export const RAM_START = 0x02000000;
export async function boot({ save = null, state = STATE } = {}) {
  globalThis.wasmReady = () => undefined;
  const { default: create } = await import(pathToFileURL(process.env.SOULLINK_CORE ?? `${REPO}/web/public/emulator/nds.js`).href);
  const core = await create({ print: () => undefined, printErr: () => undefined });
  core._setSampleRate(48000);
  if (!ROM) throw new Error("set SOULLINK_ROM to the game file");
  const rom = readFileSync(ROM);
  const romAt = core._prepareRomBuffer(rom.length);
  core.HEAPU8.set(rom, romAt);
  if (save) core.HEAPU8.set(save, core._savGetPointer(save.length));
  const result = core._loadROM(rom.length);
  if (result !== 0) throw new Error("load failed " + result);
  if (state) {
    if (state === STATE && !STATE) throw new Error("set SOULLINK_STATE to a raw state file");
    const raw = readFileSync(state);
    const at = core._stateGetPointer(raw.length);
    core.HEAPU8.set(raw, at);
    if (core._stateLoad(raw.length) !== 1) throw new Error("state failed");
  }
  let held = 0;
  const api = {
    core,
    ram: () => core.HEAPU8.subarray(core._getSymbol(7), core._getSymbol(7) + 0x400000),
    u32: (a) => { const r = api.ram(), o = a - RAM_START; return (r[o] | (r[o + 1] << 8) | (r[o + 2] << 16) | (r[o + 3] << 24)) >>> 0; },
    peek: (a, n) => api.ram().slice(a - RAM_START, a - RAM_START + n),
    poke: (a, bytes) => api.ram().set(bytes, a - RAM_START),
    frames(n, keys = 0, draw = 0) { for (let i = 0; i < n; i++) core._runFrame(i === n - 1 ? draw : 0, keys, 0, 0, 0); },
    press(button, hold = 4, wait = 24) { api.frames(hold, 1 << BIT[button]); api.frames(wait, 0); },
    save: () => { const size = core._savGetSize(); const at = core._savGetPointer(0); return core.HEAPU8.slice(at, at + size); },
    png(path) {
      api.frames(1, 0, 1);
      const W = 256, H = 384, base = core._getSymbol(4);
      const px = core.HEAPU8.subarray(base, base + W * H * 4);
      const raw = Buffer.alloc((W * 4 + 1) * H);
      for (let y = 0; y < H; y++) { raw[y * (W * 4 + 1)] = 0; Buffer.from(px.buffer, px.byteOffset + y * W * 4, W * 4).copy(raw, y * (W * 4 + 1) + 1); }
      const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
      const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
      const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
      const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
      writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
    },
  };
  return api;
}

/** A strip of the two screens at several moments: `shots` is a list of {keys, frames}, a picture is taken after each (the screens at half size, side by side). */
export function strip(g, path, shots) {
  const W = 256, H = 384, cell = [];
  for (const [keys, n] of shots) {
    g.frames(n, keys, 0); g.frames(1, 0, 1);
    const b = g.core._getSymbol(4);
    cell.push(Buffer.from(g.core.HEAPU8.slice(b, b + W * H * 4)));
  }
  const cols = cell.length, w = W * cols, out = Buffer.alloc(w * H * 4);
  cell.forEach((c, k) => { for (let y = 0; y < H; y++) c.copy(out, (y * w + k * W) * 4, y * W * 4, (y + 1) * W * 4); });
  const raw = Buffer.alloc((w * 4 + 1) * H);
  for (let y = 0; y < H; y++) { raw[y * (w * 4 + 1)] = 0; out.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}
