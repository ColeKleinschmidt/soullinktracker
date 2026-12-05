export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function read<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      data?.detail || `The server refused the request (${response.status}).`,
      response.status,
    );
  }
  return data as T;
}

/** Where the run screens remember which of the player's runs they are showing (see PreviewApp). */
export const CHOSEN_RUN_KEY = "soul-link-preview-run:live";

/** Makes this run the one every request is about (a player may be in up to three). */
export function chooseRun(id: string) {
  try { localStorage.setItem(CHOSEN_RUN_KEY, id); } catch { /* private mode: the newest run is used */ }
}

/** The server's own pages take `?run=` to know which of the player's runs a request is about. Asking for the one being shown,
    every time, means a request never goes to a different run than the screen. */
function aboutChosenRun(path: string): string {
  let run = "";
  try { run = localStorage.getItem(CHOSEN_RUN_KEY) ?? ""; } catch { /* nothing remembered */ }
  return run && path.startsWith("/api/") ? `${path}${path.includes("?") ? "&" : "?"}run=${encodeURIComponent(run)}` : path;
}

export async function get<T>(path: string): Promise<T> {
  return read<T>(await fetch(aboutChosenRun(path), { cache: "no-store" }));
}

export async function post<T = void>(path: string, body?: object): Promise<T> {
  return read<T>(await fetch(aboutChosenRun(path), {
    method: "POST",
    // The server requires this header, which other websites cannot add.
    headers: { "X-Soul-Link": "1", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }));
}

export const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : "Cannot reach the server.";
