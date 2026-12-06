// The map editor's requests. Only an administrator's session is let through by the server.
import { apiBase } from "../preview/api";

export interface PackInfo {
  game: string;
  fingerprint: string;
  published: string;
  /** How many pictures have been edited. */
  edited: number;
}

const HEADERS = { "X-Soul-Link": "1" };

async function ask(path: string, init: RequestInit = {}) {
  const response = await fetch(`${apiBase()}/admin/${path}`, { ...init, headers: { ...HEADERS, ...init.headers }, cache: "no-store" });
  const reply = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof reply?.detail === "string" ? reply.detail : "The server refused that.");
  return reply;
}

const query = (game: string, fingerprint: string, name?: string) =>
  `game=${encodeURIComponent(game)}&fingerprint=${fingerprint}${name ? `&name=${encodeURIComponent(name)}` : ""}`;

export const listPacks = (): Promise<PackInfo[]> => ask("packs");

export const savePicture = (game: string, fingerprint: string, name: string, png: Blob): Promise<{ version: number }> =>
  ask(`map-picture?${query(game, fingerprint, name)}`, { method: "PUT", body: png, headers: { "Content-Type": "image/png" } });

export const revertPicture = (game: string, fingerprint: string, name: string) =>
  ask(`map-picture?${query(game, fingerprint, name)}`, { method: "DELETE" });

export const revertAll = (game: string, fingerprint: string) =>
  ask(`map-edits?${query(game, fingerprint)}`, { method: "DELETE" });

/** Where each area's marker sits, by area number, as [x, y] in tiles. Replaces what was saved. */
/** Where each area's marker goes (by area number) and each shop's ("shop-" and its number in the pack's shops). */
export const saveMarkers = (game: string, fingerprint: string, positions: Record<string, [number, number]>) =>
  ask(`map-markers?${query(game, fingerprint)}`, { method: "PUT", body: JSON.stringify(positions), headers: { "Content-Type": "application/json" } });
