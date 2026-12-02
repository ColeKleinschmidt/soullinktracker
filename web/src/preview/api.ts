// Talks to tools/preview_server.py, through the dev server's proxy.
import type { RunData } from "./data";

async function request(path: string, body?: unknown) {
  const response = await fetch(`/preview-api/${path}`, body === undefined ? undefined : {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Soul-Link": "1" },
    body: JSON.stringify(body),
  });
  const reply = await response.json().catch(() => null);
  if (!response.ok || !reply) {
    throw new Error(typeof reply?.detail === "string" ? reply.detail
      : "Can't reach the preview server. Start it with: py tools/preview_server.py");
  }
  return reply;
}

const forRun = (path: string, run: string) => `${path}?run=${encodeURIComponent(run)}`;

export const loadRun = (run: string): Promise<RunData> => request(forRun("run", run));
export const send = (path: "link" | "unlink" | "missed" | "fall" | "revive" | "blame" | "rules",
  run: string, body: unknown) => request(forRun(path, run), body);
