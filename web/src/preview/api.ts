// Talks to the server: the website's (/api), the example run's, or the local design
// preview's (/preview-api, see tools/preview_server.py).
import type { RunData } from "./data";

type Kind = "preview" | "example" | "live";

let base = "/preview-api";
let kind: Kind = "preview";
let example = "nuzlocke";

/** Chooses which server and which run the screens talk to. Called once, before drawing. For the example, which of the two examples (a Nuzlocke or a Soul Link) is to be shown. */
export function configureApi(next: { base: string; kind: Kind; example?: string }) {
  base = next.base;
  kind = next.kind;
  example = next.example ?? "nuzlocke";
}

/** Where the server's files are, such as the shared map. */
export const apiBase = () => base;

/** Which server this is: the website's, the example run's, or the design preview's (made-up players, some of them simulated). */
export const apiKind = () => kind;

export const EXAMPLE_MESSAGE = "This is an example run. Sign in with Discord to start your own.";

async function request(path: string, body?: unknown) {
  const response = await fetch(`${base}/${path}`, body === undefined ? { cache: "no-store" } : {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Soul-Link": "1" },
    body: JSON.stringify(body),
  });
  const reply = await response.json().catch(() => null);
  if (!response.ok || !reply) {
    throw new Error(typeof reply?.detail === "string" ? reply.detail
      : kind === "preview" ? "Can't reach the preview server. Start it with: py tools/preview_server.py"
        : "Can't reach the server.");
  }
  return reply;
}

const forRun = (path: string, run: string) => `${path}?run=${encodeURIComponent(run)}`;

export const loadRun = (run: string): Promise<RunData> =>
  request(kind === "example" ? `example?mode=${encodeURIComponent(example)}` : forRun("run", run));

export const send = (path: "link" | "unlink" | "missed" | "fall" | "revive" | "blame" | "rules",
  run: string, body: unknown) => {
  // The example is shared by everyone, so nothing can be changed in it.
  if (kind === "example") return Promise.reject(new Error(EXAMPLE_MESSAGE));
  return request(forRun(`run/${path}`, run), body);
};
