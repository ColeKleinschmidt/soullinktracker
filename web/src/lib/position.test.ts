import { describe, expect, test } from "vitest";
import { MOST_AGE_SECONDS, MOST_WAITING, PositionQueue, positionAge } from "./position";

describe("how long ago the game wrote a position", () => {
  test("is the time since the file was written, in seconds to the millisecond", () => {
    expect(positionAge(10_500, 10_000)).toBe("0.500");
    expect(positionAge(10_037, 10_000)).toBe("0.037");
  });

  test("is never less than nothing (a clock a moment behind) and never more than the server keeps", () => {
    expect(positionAge(9_990, 10_000)).toBe("0.000");
    expect(positionAge(10_000 + 60_000, 10_000)).toBe(MOST_AGE_SECONDS.toFixed(3));
  });
});

describe("the line of positions to send", () => {
  test("goes out one at a time, in the order they were written, each with its own age at the moment it goes", async () => {
    const queue = new PositionQueue();
    const sent: [string, string][] = [];
    let now = 1_000;
    queue.add("a", 900);
    queue.add("b", 950);
    queue.add("c", 990);
    await queue.flush(async (text, age) => { sent.push([text, age]); now += 100; }, () => now);
    // Each waits for the one before it: the clock moves on 100 ms for each, so a position written 50 ms later still says how long ago, at the moment it goes.
    expect(sent).toEqual([["a", "0.100"], ["b", "0.150"], ["c", "0.210"]]);
  });

  test("never has two requests out at once", async () => {
    const queue = new PositionQueue();
    let out = 0, most = 0;
    queue.add("a", 0);
    queue.add("b", 0);
    const slow = async () => { out++; most = Math.max(most, out); await new Promise((done) => setTimeout(done, 5)); out--; };
    await Promise.all([queue.flush(slow), queue.flush(slow), queue.flush(slow)]);
    expect(most).toBe(1);
  });

  test("keeps only the newest few when the server is slow", async () => {
    const queue = new PositionQueue();
    for (let number = 0; number < MOST_WAITING + 4; number++) queue.add(String(number), number);
    const sent: string[] = [];
    await queue.flush(async (text) => { sent.push(text); });
    expect(sent).toHaveLength(MOST_WAITING);
    expect(sent[sent.length - 1]).toBe(String(MOST_WAITING + 3));
  });

  test("a position that fails to go is not sent again and does not stop the ones behind it from going next time", async () => {
    const queue = new PositionQueue();
    queue.add("a", 0);
    await expect(queue.flush(async () => { throw new Error("offline"); })).rejects.toThrow("offline");
    queue.add("b", 0);
    const sent: string[] = [];
    await queue.flush(async (text) => { sent.push(text); });
    expect(sent).toEqual(["b"]);
  });
});
