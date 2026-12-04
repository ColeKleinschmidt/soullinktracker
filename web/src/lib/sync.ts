// Decides what to send to the server. Reading files and making requests are
// passed in, so this can be tested on its own.

export const TIMING = {
  minUploadGapMs: 1000,
  heartbeatMs: 5000,
  // Older files are left over from an earlier session or a paused game.
  freshSeconds: 15,
};

export interface Report {
  contentId: string;
  age: number;
  body?: string;
}

export interface Reply {
  ok: boolean;
  status: number;
  data: { accepted?: boolean; resend?: boolean; detail?: string } | null;
}

export interface SyncStatus {
  hasFile: boolean;
  fileAgeSeconds: number | null;
  pending: boolean;
  problem: string | null;
}

interface Dependencies {
  send(path: string, report: Report): Promise<Reply>;
  /** A short identifier for the text. */
  hash(text: string): Promise<string>;
}

export function createSync({ send, hash }: Dependencies) {
  let latest: { text: string; modified: number; id: string } | null = null;
  let acknowledged: string | null = null; // id of the data the server has
  let lastUploadAt = -Infinity;
  let lastContactAt = -Infinity;
  let problem: string | null = null;

  /** Takes a read of the file. False if it was only half written, so the caller should look again. */
  async function observe(text: string, modified: number): Promise<boolean> {
    if (latest && latest.modified === modified) return true;
    let snapshot: Record<string, unknown>;
    try {
      snapshot = JSON.parse(text);
    } catch {
      return false; // Half written. The next read will get it.
    }
    // The sequence number always changes, so it is not part of the content.
    const { sequence: _sequence, ...content } = snapshot;
    latest = { text, modified, id: await hash(JSON.stringify(content)) };
    return true;
  }

  async function request(path: string, report: Report, now: number) {
    lastContactAt = now;
    try {
      const reply = await send(path, report);
      if (reply.ok) {
        problem = null;
        return reply.data;
      }
      problem = reply.data?.detail || `The server refused the data (${reply.status}).`;
    } catch {
      problem = "Cannot reach the server. Retrying.";
    }
    return null;
  }

  async function tick(now: number): Promise<void> {
    if (!latest) return;
    const current = latest;
    const age = Math.max(0, (now - current.modified) / 1000);
    const report = { contentId: current.id, age };
    if (age <= TIMING.freshSeconds && current.id !== acknowledged
        && now - lastUploadAt >= TIMING.minUploadGapMs) {
      lastUploadAt = now;
      const reply = await request("/api/snapshot", { ...report, body: current.text }, now);
      if (reply?.accepted) acknowledged = current.id;
    } else if (now - lastContactAt >= TIMING.heartbeatMs) {
      const reply = await request("/api/heartbeat", report, now);
      // For example, the server restarted and no longer has our data.
      if (reply?.resend) acknowledged = null;
    }
  }

  function status(now: number): SyncStatus {
    return {
      hasFile: latest !== null,
      fileAgeSeconds: latest ? Math.max(0, (now - latest.modified) / 1000) : null,
      pending: latest !== null && latest.id !== acknowledged,
      problem,
    };
  }

  return { observe, tick, status };
}
