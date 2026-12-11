// The games the tracker can read, from the tables in tools/data (reader_<game>.json). Adding a game means adding its table there, nothing here.
import { parseGame, type ReaderGame } from "./gameReader";

const tables = import.meta.glob<Record<string, unknown>>("../../../tools/data/reader_*.json", { eager: true, import: "default" });

export const READER_GAMES: readonly ReaderGame[] = Object.values(tables).map(parseGame);
