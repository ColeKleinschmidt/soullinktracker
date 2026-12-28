import { describe, expect, it } from "vitest";
import { NoticeTab, RING_GAP_MS, SLIDE_MS, noticeFor, type Notice, type NoticeInput } from "./partnerNotice";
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
    expect(notice).toMatchObject({ key: "battle:3", icon: "BATTLE", text: "Jeff wants to battle!", ready: "Press L to answer" });
  });

  it("is an offer of theirs that ours does not meet", () => {
    expect(noticeFor({ ...base, trade: { stage: "choosing", mine: null, theirs: offered } })).toMatchObject({ key: "trade:7", icon: "TRADE", ready: "Press L to look" });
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
    expect(noticeFor({ ...base, hotkey: null, battle: { stage: "asked", battle: 3 } })?.ready).toBe("Open the partner menu to answer");
  });
});

const notice = (key: string): Notice => ({ key, icon: "BATTLE", text: "Jeff wants to battle!", ready: "Press L to answer", busy: "Answer when you are free" });

describe("NoticeTab", () => {
  it("rings once for a new notice and slides in", () => {
    const tab = new NoticeTab();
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

  it("slides out from where it was and is then gone", () => {
    const tab = new NoticeTab();
    tab.set(notice("a"), 0);
    tab.set(null, 1000);
    expect(tab.view(1000)?.shown).toBe(1);
    expect(tab.view(1000 + SLIDE_MS / 2)?.shown).toBeCloseTo(0.5);
    expect(tab.view(1000 + SLIDE_MS)).toBeNull();
    expect(tab.settling(1000 + SLIDE_MS)).toBe(false);
  });

  it("goes out from half way in when it is taken away at once", () => {
    const tab = new NoticeTab();
    tab.set(notice("a"), 0);
    const half = tab.view(SLIDE_MS / 2)!.shown;
    tab.set(null, SLIDE_MS / 2);
    expect(tab.view(SLIDE_MS / 2)?.shown).toBeCloseTo(half);
  });

  it("does not ring again for a second notice that follows too soon", () => {
    const tab = new NoticeTab();
    expect(tab.set(notice("a"), 0)).toBe(true);
    expect(tab.set(notice("b"), RING_GAP_MS - 1)).toBe(false);
    expect(tab.view(RING_GAP_MS - 1)?.notice.key).toBe("b");
    expect(tab.set(notice("c"), RING_GAP_MS * 3)).toBe(true);
  });

  it("says when it is still moving", () => {
    const tab = new NoticeTab();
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
