// How steadily does a following Pokémon keep its place beside its owner on the screen? Walks the real game in a headless core and, a frame at a time, works out where the follower is
// (with the same Trail the page uses) and how far that is from the owner on the screen. Skipped unless SOULLINK_ROM and SOULLINK_STATE are set (tools/lab/README.md).
import { describe, expect, it } from "vitest";
import { READER_GAMES } from "./games";
import { FOLLOW_DISTANCE, FOLLOW_SIDE, Trail, followPlace, partnerOnScreen, readView } from "./partner";

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ready = !!env.SOULLINK_ROM && !!env.SOULLINK_STATE;

interface Lab {
  frames(count: number, keys?: number, draw?: number): void;
  peek(address: number, length: number): Uint8Array;
}

describe.skipIf(!ready)("a following Pokémon's place on the screen", () => {
  it("stays the same distance from its owner while they walk", { timeout: 120_000 }, async () => {
    const game = READER_GAMES.find((one) => one.code === "CPUE")!;
    const lab = (await import(/* @vite-ignore */ new URL("../../../tools/lab/nds.mjs", import.meta.url).href)) as { boot(): Promise<Lab>; BIT: Record<string, number> };
    const g = await lab.boot();
    g.frames(90);
    const peek = (address: number, length: number) => g.peek(address, length);
    const trail = new Trail();
    const rows: string[] = [];
    let last: { dx: number; dy: number } | null = null;
    let worst = 0;
    let frame = 0;
    const walk = (keys: number, count: number, label: string) => {
      for (let i = 0; i < count; i++, frame++) {
        // The view as the page reads it: before the frame is run.
        const view = readView(peek, game);
        g.frames(1, keys, 1);
        if (!view) continue;
        const now = frame * (1000 / 60);
        trail.push(view.map, view.at.x, view.at.z, view.facing, now);
        const spot = followPlace(trail, now);
        if (!spot) continue;
        const owner = partnerOnScreen(view, { map: view.map }, view.at);
        const mine = partnerOnScreen(view, { map: view.map }, spot.place);
        if (!owner || !mine) continue;
        const dx = mine.x - owner.x;
        const dy = mine.y - owner.y;
        const jump = last ? Math.hypot(dx - last.dx, dy - last.dy) : 0;
        worst = Math.max(worst, jump);
        last = { dx, dy };
        rows.push(`${String(frame).padStart(3)} ${label.padEnd(6)} owner(${view.at.x.toFixed(2)},${view.at.z.toFixed(2)}) back(${(spot.place.x - view.at.x).toFixed(2)},${(spot.place.z - view.at.z).toFixed(2)}) screen(${dx.toFixed(1)},${dy.toFixed(1)}) jump ${jump.toFixed(2)} head ${spot.heading} ${spot.moving ? "moving" : "still"} face ${spot.facing}`);
      }
    };
    const bit = (name: string) => 1 << lab.BIT[name];
    walk(0, 10, "wait");
    walk(bit("right"), 40, "right");
    walk(0, 20, "stop");
    walk(bit("up"), 48, "up");
    walk(0, 20, "stop");
    walk(bit("left"), 32, "left");
    walk(bit("down"), 32, "down");
    walk(0, 20, "stop");
    console.log(`FOLLOW_DISTANCE ${FOLLOW_DISTANCE} FOLLOW_SIDE ${FOLLOW_SIDE}\n${rows.join("\n")}\nworst jump between two frames: ${worst.toFixed(2)} px`);
    expect(rows.length).toBeGreaterThan(100);
    // Never more than the game's own step of the ground (two pixels, a little more with the slope of the screen) from one frame to the next: no jump at a turn, a stop or a start.
    expect(worst).toBeLessThan(3.5);
  });
});
