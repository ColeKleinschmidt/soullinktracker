import { describe, expect, it } from "vitest";
import { GRACE_MS, TURN_MS, TurnClock, clockText, turnWhy } from "./battleClock";

const S = 1000;
/** The guest's page: its own side is timed first. The host's page: the partner's (the guest's) side is. */
const guestsPage = () => new TurnClock(TURN_MS, GRACE_MS, ["own", "their"]);
const hostsPage = () => new TurnClock(TURN_MS, GRACE_MS, ["their", "own"]);

describe("the turn clock", () => {
  it("runs for the side that was asked, from its first question", () => {
    const clock = guestsPage();
    clock.asked("own", 10 * S);
    clock.asked("their", 10 * S + 40);
    expect(clock.left("own", 30 * S)).toBe(TURN_MS - 20 * S);
    expect(clock.shown(30 * S)).toEqual({ side: "own", seconds: 40 });
  });

  it("is not reset by going round the menus: FIGHT, B, FIGHT, B is still choosing", () => {
    const clock = guestsPage();
    clock.asked("own", 0);
    clock.asked("their", 0);
    for (let at = 5; at < 58; at += 8) {
      clock.decided("own", false, at * S); // FIGHT
      clock.asked("own", at * S); // the move menu
      clock.decided("own", false, at * S + 400); // B
      clock.asked("own", at * S + 500); // the command menu again
    }
    expect(clock.left("own", 58 * S)).toBe(2 * S);
    expect(clock.expired(59 * S)).toBeNull();
    expect(clock.expired(60 * S)).toBe("own");
  });

  it("times the second side from when the first has chosen, however early it was asked", () => {
    const guest = guestsPage();
    guest.asked("own", 0);
    guest.asked("their", 0);
    // The host's turn has not begun while the guest chooses: nothing of it runs out, nor shows.
    expect(guest.left("their", 50 * S)).toBeNull();
    guest.decided("own", true, 50 * S);
    expect(guest.left("their", 50 * S)).toBe(TURN_MS);
    expect(guest.shown(70 * S)).toEqual({ side: "their", seconds: 40 });
    expect(guest.expired(50 * S + TURN_MS + GRACE_MS - 1)).toBeNull();
    expect(guest.expired(50 * S + TURN_MS + GRACE_MS)).toBe("their");

    // The same turn on the host's page (the guest's side first): the host's own time begins when the guest has chosen too.
    const host = hostsPage();
    host.asked("their", 0);
    host.asked("own", 0);
    expect(host.shown(10 * S)).toEqual({ side: "their", seconds: 50 });
    expect(host.left("own", 10 * S)).toBeNull();
    host.decided("their", true, 50 * S);
    expect(host.shown(60 * S)).toEqual({ side: "own", seconds: 50 });
  });

  it("gives the host a turn of its own when the game asks the host only after the guest has chosen", () => {
    const host = hostsPage();
    host.asked("their", 0);
    host.decided("their", true, 30 * S);
    expect(host.shown(31 * S)).toBeNull();
    host.asked("own", 31 * S);
    expect(host.left("own", 41 * S)).toBe(TURN_MS - 10 * S);
  });

  it("stops a side's clock when its answer is final, and the turn when every side asked is done", () => {
    const clock = guestsPage();
    clock.asked("own", 0);
    clock.asked("their", 0);
    clock.decided("own", true, 20 * S);
    expect(clock.left("own", 21 * S)).toBeNull();
    clock.decided("their", true, 25 * S);
    expect(clock.shown(26 * S)).toBeNull();
    // The game's next question is a new turn with a new clock.
    clock.asked("own", 40 * S);
    clock.asked("their", 40 * S);
    expect(clock.left("own", 41 * S)).toBe(TURN_MS - S);
  });

  it("gives a faint's replacement a clock of its own, for the one side that is asked", () => {
    const clock = hostsPage();
    clock.asked("own", 0);
    clock.asked("their", 0);
    clock.decided("their", true, 1 * S);
    clock.decided("own", true, 2 * S);
    clock.asked("their", 30 * S); // their Pokémon fainted: they choose another
    expect(clock.left("own", 31 * S)).toBeNull();
    expect(clock.left("their", 31 * S)).toBe(TURN_MS - S);
    expect(clock.shown(31 * S)).toEqual({ side: "their", seconds: 59 });
    clock.decided("their", true, 32 * S);
    expect(clock.shown(33 * S)).toBeNull();
  });

  it("runs the player's own side out at 0, and the partner's only after the grace", () => {
    const own = guestsPage();
    own.asked("own", 0);
    expect(own.expired(TURN_MS - 1)).toBeNull();
    expect(own.expired(TURN_MS)).toBe("own");

    const their = hostsPage();
    their.asked("their", 0);
    expect(their.expired(TURN_MS)).toBeNull();
    expect(their.expired(TURN_MS + GRACE_MS - 1)).toBeNull();
    expect(their.expired(TURN_MS + GRACE_MS)).toBe("their");
    // The time shown is never below 0 while it waits out the grace.
    expect(their.shown(TURN_MS + 2 * S)).toEqual({ side: "their", seconds: 0 });
  });

  it("counts nothing once stopped, or before anyone is asked", () => {
    const clock = guestsPage();
    expect(clock.expired(10 * TURN_MS)).toBeNull();
    clock.asked("own", 0);
    clock.stop();
    expect(clock.expired(10 * TURN_MS)).toBeNull();
    expect(clock.shown(S)).toBeNull();
    clock.asked("own", 20 * S);
    expect(clock.left("own", 21 * S)).toBeNull();
  });

  it("does not let a question to a side that is done start its turn over", () => {
    const clock = guestsPage();
    clock.asked("own", 0);
    clock.asked("their", 0);
    clock.decided("own", true, 10 * S);
    clock.asked("own", 30 * S);
    expect(clock.left("own", 31 * S)).toBeNull();
    expect(clock.left("their", 31 * S)).toBe(TURN_MS - 21 * S);
  });
});

describe("the words", () => {
  it("shows seconds as the game would", () => {
    expect(clockText(45)).toBe("0:45");
    expect(clockText(60)).toBe("1:00");
    expect(clockText(5)).toBe("0:05");
    expect(clockText(-3)).toBe("0:00");
  });

  it("words a call-off for each page from the one code", () => {
    expect(turnWhy("turn:0", 0)).toMatch(/^You took too long/);
    expect(turnWhy("turn:0", 1)).toMatch(/^\{partner\} took too long/);
    expect(turnWhy("turn:1", 1)).toMatch(/^You took too long/);
    expect(turnWhy("turn:2", 0)).toBeNull();
    expect(turnWhy("The battle was called off.", 0)).toBeNull();
  });
});
