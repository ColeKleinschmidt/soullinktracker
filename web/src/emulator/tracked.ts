// Which games the tracker can follow, known from the game file's header before it is started: the games that have a reader table in tools/data (reader_<game>.json), the same
// tables the game's worker reads. Only the header's four-letter code is looked at, so a hack of a game that keeps its code counts too (and one that changes the code does not).
const tables = import.meta.glob<Record<string, unknown>>("../../../tools/data/reader_*.json", { eager: true, import: "default" });
const CODES = new Set(Object.values(tables).flatMap((table) => [String(table.game_code), ...(Array.isArray(table.regions) ? (table.regions as unknown[]).map(String) : [])]));

/** Whether the tracker can read a game with this header code. */
export const canFollow = (code: string) => CODES.has(code);
