// Which of the game's own screens is up, read from its memory (the field system's process manager, and the application inside it), on the real game: the party screen, and the
// summary with which Pokémon it shows and on which page. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { GameReader, type GameScreen } from "./gameReader";
import { READER_GAMES } from "./games";
import { BIT } from "./input";
import { BOX_SIZE, PARTY_SIZE, readBoxMon } from "./pokemonBytes";
import { layoutFor } from "./tradeStorage";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  frames(count: number, keys?: number, draw?: number): void;
  peek(address: number, length: number): Uint8Array;
  poke(address: number, bytes: Uint8Array): void;
  png?(path: string): void;
}

describe.skipIf(!ready)("which game screen is up (the real game)", () => {
  it("tells the party screen from the summary, and says which Pokémon and page the summary shows", { timeout: 400_000 }, async () => {
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab> };
    const g = await lab.boot();
    g.frames(300, 0, 1);
    const reader = new GameReader((address, length) => g.peek(address, length), READER_GAMES);
    const base = reader.saveBase()!;
    const layout = layoutFor(base.game, base.save)!;
    const shot = (name: string) => { g.frames(120, 0, 1); if (env.SOULLINK_OUT && g.png) g.png(`${env.SOULLINK_OUT}/${name}.png`); };
    // The game takes a couple of seconds over each change of screen.
    const tap = (button: keyof typeof BIT, after = 90) => { g.frames(10, 1 << BIT[button], 1); g.frames(after, 0, 1); };
    const summary = () => {
      const now = reader.screen();
      if (now?.kind !== "summary") throw new Error(`not the summary: ${JSON.stringify(now)}`);
      return now as Extract<GameScreen, { kind: "summary" }>;
    };

    // Three Pokémon in the party (the test save has one): copies of it are enough to tell the places apart.
    const first = g.peek(layout.party, PARTY_SIZE);
    g.poke(layout.partyHeader + 4, Uint8Array.from([3, 0, 0, 0]));
    g.poke(layout.party + PARTY_SIZE, first);
    g.poke(layout.party + 2 * PARTY_SIZE, first);
    const pid = (first[0] | (first[1] << 8) | (first[2] << 16) | (first[3] << 24)) >>> 0;
    const read = readBoxMon(first.slice(0, BOX_SIZE));
    const key = read.kind === "mon" ? read.mon.key : null;
    expect(key).not.toBeNull();

    expect(reader.screen()).toBeNull();
    // The field's own menu is not one of the screens listed.
    tap("x", 60);
    expect(reader.screen()).toBeNull();
    tap("down", 30);
    tap("a", 480);
    expect(reader.screen()).toEqual({ kind: "party" });
    shot("party_screen");
    // The Pokémon's own little menu (SUMMARY, SWITCH...) is still the party screen.
    tap("a", 240);
    expect(reader.screen()).toEqual({ kind: "party" });
    tap("a", 500);
    expect(summary()).toMatchObject({ type: 1, count: 3, index: 0, page: 0, pid, key });
    shot("summary_info");
    const pages = [summary().page];
    for (let i = 0; i < 3; i++) {
      tap("right");
      pages.push(summary().page);
    }
    // Each page is a different number, and Left goes back one.
    expect(new Set(pages).size).toBe(pages.length);
    shot("summary_page_3");
    tap("left");
    expect(summary().page).toBe(pages[2]);
    // Down shows the next Pokémon of the party, and Up the one before.
    tap("down", 150);
    expect(summary()).toMatchObject({ index: 1, count: 3, pid });
    tap("down", 150);
    expect(summary().index).toBe(2);
    tap("up", 150);
    expect(summary().index).toBe(1);
    shot("summary_second");
    // Back out: the party screen again, then the field.
    tap("b", 400);
    expect(reader.screen()).toEqual({ kind: "party" });
  });
});
