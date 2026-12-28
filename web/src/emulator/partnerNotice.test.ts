import { describe, expect, it } from "vitest";
import { NoticeTab, RING_GAP_MS, SEEN_KEPT, SLIDE_MS, markSeen, noticeFor, unseen, type Notice, type NoticeInput } from "./partnerNotice";
import { TitleAlert } from "./titleAlert";

const base: NoticeInput = {
  playing: true,
  partner: "Jeff",
  battle: { stage: "idle", battle: 0 },
  battlesOn: true,
  trade: { stage: "choosing", mine: null, theirs: null },
  tradesOn: true,
  hotkey: "L",
};
const offered = { id: 7, summary: {} } as NonNullable<NoticeInput["trade"]["theirs"]>;

describe("noticeFor", () => {
  it("is nothing while the partner is not waiting on the player", () => {
    expect(noticeFor(base)).toBeNull();
    expect(noticeFor({ ...base, battle: { stage: "asking", battle: 3 } })).toBeNull();
  });

  it("is a challenge that has come, in the partner's name, with the key to answer it", () => {
    const notice = noticeFor({ ...base, battle: { stage: "asked", battle: 3 } });
    expect(notice).toMatchObject({ key: "battle:3", icon: "BATTLE", text: "Jeff wants to battle!", hint: "Press L to answer" });
  });

  it("is an offer of theirs that ours does not meet", () => {
    expect(noticeFor({ ...base, trade: { stage: "choosing", mine: null, theirs: offered } })).toMatchObject({ key: "trade:7", icon: "TRADE", hint: "Press L to look" });
    expect(noticeFor({ ...base, trade: { stage: "choosing", mine: { id: 1 } as never, theirs: offered } })).toBeNull();
    expect(noticeFor({ ...base, trade: { stage: "scene", mine: null, theirs: offered } })).toBeNull();
  });

  it("puts the challenge first when both wait", () => {
    expect(noticeFor({ ...base, battle: { stage: "asked", battle: 3 }, trade: { stage: "choosing", mine: null, theirs: offered } })?.icon).toBe("BATTLE");
  });

  it("follows the run's rules and the game being played", () => {
    expect(noticeFor({ ...base, battlesOn: false, battle: { stage: "asked", battle: 3 } })).toBeNull();
    expect(noticeFor({ ...base, tradesOn: false, trade: { stage: "choosing", mine: null, theirs: offered } })).toBeNull();
    expect(noticeFor({ ...base, playing: false, battle: { stage: "asked", battle: 3 } })).toBeNull();
    expect(noticeFor({ ...base, partner: "", battle: { stage: "asked", battle: 3 } })).toBeNull();
  });

  it("names the menu when no key opens it", () => {
    expect(noticeFor({ ...base, hotkey: null, battle: { stage: "asked", battle: 3 } })?.hint).toBe("Open the partner menu to answer");
  });
});

const notice = (key: string): Notice => ({ key, icon: "BATTLE", text: "Jeff wants to battle!", hint: "Press L to answer" });
/** A tab whose game is free. */
const freeTab = () => {
  const tab = new NoticeTab();
  tab.allow(true, 0);
  return tab;
};

describe("seen notices", () => {
  it("are remembered all, so that one the player saw does not come back after another has come and gone", () => {
    let seen: readonly string[] = [];
    seen = markSeen(seen, "trade:7");
    seen = markSeen(seen, "battle:3");
    expect(unseen(notice("trade:7"), seen)).toBeNull();
    expect(unseen(notice("battle:3"), seen)).toBeNull();
    expect(unseen(notice("battle:4"), seen)?.key).toBe("battle:4");
    expect(unseen(null, seen)).toBeNull();
    expect(markSeen(seen, "trade:7")).toBe(seen);
  });

  it("keeps the most recent few", () => {
    let seen: readonly string[] = [];
    for (let i = 0; i < SEEN_KEPT + 5; i++) seen = markSeen(seen, `k${i}`);
    expect(seen).toHaveLength(SEEN_KEPT);
    expect(seen.at(-1)).toBe(`k${SEEN_KEPT + 4}`);
    expect(seen).not.toContain("k0");
  });
});

describe("NoticeTab", () => {
  it("rings once for a new notice and slides in", () => {
    const tab = freeTab();
    expect(tab.view(0)).toBeNull();
    expect(tab.set(notice("a"), 1000)).toBe(true);
    expect(tab.view(1000)?.shown).toBe(0);
    expect(tab.view(1000 + SLIDE_MS / 2)?.shown).toBeGreaterThan(0.5);
    expect(tab.view(1000 + SLIDE_MS)?.shown).toBe(1);
    expect(tab.view(1000 + SLIDE_MS * 4)?.shown).toBe(1);
    // The same notice with other words does not ring or start again.
    expect(tab.set({ ...notice("a"), text: "Jeff wants to battle! (again)" }, 5000)).toBe(false);
    expect(tab.view(5000)?.shown).toBe(1);
  });

  it("is not on show while the game is busy, rings at once, and slides in when the game is free", () => {
    const tab = new NoticeTab();
    expect(tab.set(notice("a"), 1000)).toBe(true);
    expect(tab.waiting()).toBe(true);
    expect(tab.view(1000)).toBeNull();
    expect(tab.view(5000)).toBeNull();
    expect(tab.settling(5000)).toBe(false);
    // The game becomes free: it comes in from the edge then, and does not ring again.
    expect(tab.allow(true, 9000)).toBe(true);
    expect(tab.view(9000)?.shown).toBe(0);
    expect(tab.view(9000 + SLIDE_MS)?.shown).toBe(1);
    expect(tab.view(9000 + SLIDE_MS * 3)?.age).toBe(SLIDE_MS * 3);
    // It is busy again (a menu is opened): the tab is gone at once, and comes in again when it is free.
    expect(tab.allow(false, 12000)).toBe(true);
    expect(tab.view(12000)).toBeNull();
    expect(tab.allow(false, 12100)).toBe(false);
    expect(tab.allow(true, 13000)).toBe(true);
    expect(tab.view(13000)?.shown).toBe(0);
  });

  it("goes without a word when it is taken away while the game is busy", () => {
    const tab = new NoticeTab();
    tab.set(notice("a"), 0);
    tab.set(null, 100);
    expect(tab.waiting()).toBe(false);
    expect(tab.allow(true, 200)).toBe(false);
    expect(tab.view(200)).toBeNull();
  });

  it("slides out from where it was and is then gone", () => {
    const tab = freeTab();
    tab.set(notice("a"), 0);
    tab.set(null, 1000);
    expect(tab.view(1000)?.shown).toBe(1);
    expect(tab.view(1000 + SLIDE_MS / 2)?.shown).toBeCloseTo(0.5);
    expect(tab.view(1000 + SLIDE_MS)).toBeNull();
    expect(tab.settling(1000 + SLIDE_MS)).toBe(false);
  });

  it("goes out from half way in when it is taken away at once", () => {
    const tab = freeTab();
    tab.set(notice("a"), 0);
    const half = tab.view(SLIDE_MS / 2)!.shown;
    tab.set(null, SLIDE_MS / 2);
    expect(tab.view(SLIDE_MS / 2)?.shown).toBeCloseTo(half);
  });

  it("does not ring again for a second notice that follows too soon", () => {
    const tab = freeTab();
    expect(tab.set(notice("a"), 0)).toBe(true);
    expect(tab.set(notice("b"), RING_GAP_MS - 1)).toBe(false);
    expect(tab.view(RING_GAP_MS - 1)?.notice.key).toBe("b");
    expect(tab.set(notice("c"), RING_GAP_MS * 3)).toBe(true);
  });

  it("says when it is still moving", () => {
    const tab = freeTab();
    tab.set(notice("a"), 0);
    expect(tab.settling(10)).toBe(true);
    expect(tab.settling(SLIDE_MS)).toBe(false);
  });
});

describe("TitleAlert", () => {
  const page = (hidden: boolean) => ({ title: "The Soul Link Tracker", hidden });

  it("puts the notice in the title only while the page is in the background, and puts it back", () => {
    const doc = page(true);
    const alert = new TitleAlert(doc);
    alert.set("Jeff wants to battle!");
    expect(doc.title).toBe("Jeff wants to battle! · The Soul Link Tracker");
    alert.set("Jeff offers a trade!");
    expect(doc.title).toBe("Jeff offers a trade! · The Soul Link Tracker");
    doc.hidden = false;
    alert.seen();
    expect(doc.title).toBe("The Soul Link Tracker");
    doc.hidden = true;
    alert.seen();
    expect(doc.title).toBe("Jeff offers a trade! · The Soul Link Tracker");
    alert.set(null);
    expect(doc.title).toBe("The Soul Link Tracker");
  });

  it("leaves the title alone on a page that is in front", () => {
    const doc = page(false);
    new TitleAlert(doc).set("Jeff wants to battle!");
    expect(doc.title).toBe("The Soul Link Tracker");
  });

  it("does not overwrite a title that something else set meanwhile", () => {
    const doc = page(true);
    const alert = new TitleAlert(doc);
    alert.set("Jeff wants to battle!");
    doc.title = "Saves";
    alert.set(null);
    expect(doc.title).toBe("Saves");
  });
});
