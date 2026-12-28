// Puts the menu inside the game (inGameMenu.ts decides what it says, the game's worker draws it) together with what the page knows: the run's Pokémon, the partner, the trade.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { keyFor } from "../preview/data";
import { usePreview } from "../preview/parts";
import { leadMon } from "../preview/lead";
import { talkTo } from "./followerTalk";
import { CLOSED, press, screenFor, type BoxedMon, type Lead, type MenuContext, type MenuState } from "./inGameMenu";
import { BOX_SIZE, readBoxMon } from "./pokemonBytes";
import type { EmulatorSession } from "./session";
import type { TradeController, TradeView } from "./tradeController";
import { NO_BATTLE, type BattleController } from "./battleController";
import { markSeen, noticeFor, unseen } from "./partnerNotice";
import { TitleAlert } from "./titleAlert";
import type { UiButton } from "./ui";
import type { TradeOffer } from "./protocol";

const NO_TRADE: TradeView = { stage: "choosing", mine: null, theirs: null, iConfirmed: false, theyConfirmed: false, note: null, owned: [], idle: false };
const never = () => () => undefined;
const bytesOf = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

export function useInGameMenu({ session, trade, battle, partner, online, playing, hotkey }: {
  session: { current: EmulatorSession | null };
  trade: TradeController | null;
  battle: BattleController | null;
  partner: string;
  online: boolean;
  playing: boolean;
  /** The name of the key that opens the partner menu (the notice says to press it), or null when none is set. */
  hotkey: string | null;
}) {
  const { state } = usePreview();
  const view = useSyncExternalStore(trade?.subscribe ?? never, trade?.snapshot ?? (() => NO_TRADE));
  const battleView = useSyncExternalStore(battle?.subscribe ?? never, battle?.snapshot ?? (() => NO_BATTLE));
  const battleNow = useRef(battleView);
  battleNow.current = battleView;
  const [menu, setMenu] = useState<MenuState>(CLOSED);
  const menuNow = useRef(menu);
  const sent = useRef("null");
  const go = useCallback((next: MenuState) => {
    menuNow.current = next;
    setMenu(next);
  }, []);
  const stateNow = useRef(state);
  stateNow.current = state;

  const context = useMemo<MenuContext>(() => {
    const lead = (owner: "mine" | "theirs"): Lead | null => {
      const mon = leadMon(state, owner);
      return mon
        ? { name: mon.nickname, friendship: mon.friendship ?? null, level: mon.level, hp: mon.hp, maxHp: mon.max_hp, status: mon.status, shiny: mon.is_shiny, item: mon.held_item, types: mon.types }
        : null;
    };
    // The Pokémon in the player's PC boxes, named as the tracker knows them.
    const boxed: BoxedMon[] = [];
    for (const one of view.owned) {
      if (one.spot.kind !== "box") continue;
      const raw = bytesOf(one.hex);
      const read = raw.length === BOX_SIZE ? readBoxMon(raw) : null;
      if (!read || read.kind !== "mon") continue;
      const known = state.mons[keyFor("mine", one.key)];
      boxed.push({ box: one.spot.box, slot: one.spot.slot, species: read.mon.species, name: known?.nickname ?? known?.species ?? `#${read.mon.species}`, level: known?.level ?? null, egg: read.mon.isEgg });
    }
    return {
      partner, online, allowed: state.rules.partnerTrades !== false, canTrade: !!trade, trade: view, leads: { self: lead("mine"), partner: lead("theirs") }, hour: new Date().getHours(), boxed,
      battle: battleView, battlesOn: !!battle && state.rules.partnerBattles !== false,
    };
  }, [state.mons, state.rules.partnerTrades, state.rules.partnerBattles, view, trade, battle, battleView, partner, online]);
  const contextNow = useRef(context);
  contextNow.current = context;

  // What is on the game's screen follows what the menu says (only when it changes).
  useEffect(() => {
    const screen = screenFor(menu, context);
    const key = JSON.stringify(screen);
    if (key === sent.current) return;
    sent.current = key;
    session.current?.setUi(screen);
  }, [menu, context, session]);

  // The partner is waiting on the player (a challenge, an offer): the game draws a tab and rings, and a page in the background says it in its title. Once the player has opened the
  // menu while it waits they have seen it, and it is not drawn again.
  const [seen, setSeen] = useState<readonly string[]>([]);
  const waiting = useMemo(() => noticeFor({
    playing, partner, battle: battleView, battlesOn: !!battle && state.rules.partnerBattles !== false, trade: view, tradesOn: !!trade && state.rules.partnerTrades !== false, hotkey,
  }), [playing, partner, battleView, battle, state.rules.partnerBattles, view, trade, state.rules.partnerTrades, hotkey]);
  useEffect(() => {
    if (menu.stage !== "closed" && waiting) setSeen((was) => markSeen(was, waiting.key));
  }, [menu.stage, waiting]);
  const tab = unseen(waiting, seen);
  const sentNotice = useRef("null");
  useEffect(() => {
    const key = JSON.stringify(tab);
    if (key === sentNotice.current) return;
    sentNotice.current = key;
    session.current?.setNotice(tab);
  }, [tab, session]);
  const title = useRef<TitleAlert | null>(null);
  useEffect(() => {
    const alert = (title.current ??= new TitleAlert(document));
    const visibility = () => alert.seen();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      alert.set(null);
    };
  }, []);
  useEffect(() => title.current?.set(tab ? tab.text : null), [tab]);

  // A challenge that is over (refused and read, taken back) leaves the battle screen with nothing on it: back to the choices. The battle's start takes the menu away (`battleBegan`).
  useEffect(() => {
    if (menu.stage === "battle" && battleView.stage === "idle" && !battleView.busy && !battleView.note) go({ stage: "interact", cursor: 2 });
  }, [menu.stage, battleView, go]);

  // The game going away takes the menu with it.
  useEffect(() => {
    if (!playing && menuNow.current.stage !== "closed") {
      menuNow.current = CLOSED;
      setMenu(CLOSED);
    }
  }, [playing]);

  const open = useCallback(() => {
    if (!playing || !partner || menuNow.current.stage !== "closed") return;
    // A challenge from the partner waiting for an answer is what the menu opens on.
    const next: MenuState = battleNow.current.stage === "asked" ? { stage: "battle", cursor: 0 } : { stage: "interact", cursor: 0 };
    menuNow.current = next;
    setMenu(next);
    void trade?.refresh();
  }, [playing, partner, trade]);

  /** What each Pokémon that follows did last time it was talked to, so that it does something else now. */
  const lastTalk = useRef<{ self?: string; partner?: string }>({});

  /** A was pressed facing a Pokémon that follows: it does one of the things it does (picked at random, never the same twice running). The movement and the bubble are the game
   *  picture's (the worker draws them); when it has words they come up in the game's box, and when it has none it only does it and the player waits for it to be over. */
  const talk = useCallback((who: "self" | "partner") => {
    if (!playing || menuNow.current.stage !== "closed") return;
    const ctx = contextNow.current;
    const lead = ctx.leads[who];
    if (!lead) return;
    const variant = Math.floor(Math.random() * 100000);
    const said = talkTo(lead, who, ctx.partner, variant, ctx.hour, lastTalk.current[who]);
    lastTalk.current[who] = said.id;
    session.current?.followerReact(who, said.emote, said.motion, said.quiet);
    if (said.quiet) return;
    const next: MenuState = { stage: "talk", cursor: variant, who, said };
    menuNow.current = next;
    setMenu(next);
  }, [playing, session]);

  const pressed = useCallback((button: UiButton) => {
    const result = press(menuNow.current, button, contextNow.current);
    menuNow.current = result.state;
    setMenu(result.state);
    for (const action of result.actions) {
      if (action.kind === "refresh") void trade?.refresh();
      else if (action.kind === "choose") {
        // The game's own party screen comes up; if it cannot, say why.
        void session.current?.tradeChoose().then((outcome) => {
          if (!outcome.ok && menuNow.current.stage === "choosing") go({ stage: "look", cursor: 0, note: outcome.why });
        });
      } else if (action.kind === "answer") session.current?.tradeAnswer(action.choice, action.place);
      else if (action.kind === "show") {
        const party = trade?.snapshot().theirs?.party;
        const back = () => { if (menuNow.current.stage === "showing") go({ stage: "trade", cursor: 0 }); };
        if (!party) back();
        else void session.current?.tradeShow(party).then((outcome) => { if (!outcome.ok) back(); });
      }
      else if (action.kind === "boxOffer") {
        // A Pokémon of a PC box is made whole as the game makes it when it is taken out, then shown in the game's summary screen or offered.
        void session.current?.tradeBoxOffer(action.box, action.slot).then(({ offer, why }) => {
          const stage = menuNow.current.stage;
          if (stage !== (action.then === "trade" ? "trade" : "boxlook")) return;
          if (!offer) return go({ stage: "look", cursor: 0, note: why });
          if (action.then === "trade") return trade?.offer(offer);
          const back = () => { if (menuNow.current.stage === "boxlook") go({ stage: "askbox", cursor: 0, box: action.box, slot: action.slot, name: menuNow.current.name }); };
          void session.current?.tradeShow(offer.party).then((outcome) => { if (!outcome.ok) back(); });
        });
      }
      else if (action.kind === "confirm") trade?.confirm();
      else if (action.kind === "withdraw") trade?.withdraw();
      else if (action.kind === "close") trade?.acknowledge();
      else if (action.kind === "look") {
        // The partner's game is asked; when it answers, the game's own screens open and this menu goes away, or it says why not.
        void session.current?.lookAsk().then((outcome) => {
          if (menuNow.current.stage !== "look" || menuNow.current.note) return;
          const next: MenuState = outcome.ok ? CLOSED : { stage: "look", cursor: 0, note: outcome.why };
          menuNow.current = next;
          setMenu(next);
        });
      } else if (action.kind === "lookStop") session.current?.lookStop();
      else if (action.kind === "challenge") void battle?.challenge();
      else if (action.kind === "accept") void battle?.accept();
      else if (action.kind === "decline") battle?.decline();
      else if (action.kind === "cancelBattle") battle?.cancel();
      else if (action.kind === "battleOk") battle?.acknowledge();
    }
  }, [trade, battle, session, go]);

  /** Something to tell the player in the game's message box (a look at the partner's party that went wrong after it had begun). */
  const notice = useCallback((text: string) => {
    if (!playing) return;
    // The other's offer could not be shown: back to the trade. Otherwise only when no menu is up already.
    if (menuNow.current.stage === "showing") return go({ stage: "trade", cursor: 0 });
    if (menuNow.current.stage === "boxlook") return go({ stage: "askbox", cursor: 0, box: menuNow.current.box, slot: menuNow.current.slot, name: menuNow.current.name });
    if (menuNow.current.stage === "closed") go({ stage: "look", cursor: 0, note: text });
  }, [playing, go]);

  /** A look at one of the game's own screens is over. */
  const lookOver = useCallback(() => {
    if (menuNow.current.stage === "showing") go({ stage: "trade", cursor: 0 });
    else if (menuNow.current.stage === "boxlook") go({ stage: "askbox", cursor: 0, box: menuNow.current.box, slot: menuNow.current.slot, name: menuNow.current.name });
  }, [go]);

  /** Choosing what to trade: the player pressed A on a Pokémon of their party. */
  const picked = useCallback((place: number, offer: TradeOffer | null) => {
    if (menuNow.current.stage !== "choosing") return;
    const known = offer ? stateNow.current.mons[keyFor("mine", offer.key)] : undefined;
    go({ stage: "ask", cursor: 0, place, name: known?.nickname });
  }, [go]);

  /** The party screen for choosing is closed: with what to offer, or nothing. */
  const chosen = useCallback((offer: TradeOffer | null, why: string) => {
    if (menuNow.current.stage !== "choosing" && menuNow.current.stage !== "ask") return;
    if (offer) {
      trade?.offer(offer);
      return go({ stage: "trade", cursor: 0 });
    }
    if (why) return go({ stage: "look", cursor: 0, note: why });
    const view = trade?.snapshot();
    go(view?.mine || view?.theirs ? { stage: "trade", cursor: 0 } : { stage: "interact", cursor: 0 });
  }, [go, trade]);

  /** The partner's challenge came: the menu opens on it if the game is free for one (the worker says so by asking to open it); otherwise the entry says it is waiting. */
  const challenged = useCallback(() => {
    if (!playing || menuNow.current.stage !== "closed") return;
    session.current?.meetMenu();
  }, [playing, session]);

  /** A battle was called off before or while it was played (`why`): the battle screen, if it is up, shows the reason from the controller; otherwise the game's message box says it. */
  const battleEnded = useCallback((ok: boolean, why: string) => {
    if (ok || !why || !playing) return;
    if (menuNow.current.stage === "battle") return;
    battle?.acknowledge();
    if (menuNow.current.stage === "closed") go({ stage: "look", cursor: 0, note: why });
  }, [playing, battle, go]);

  /** The game's battle began: our menus go (the game has taken the screen). */
  const battleBegan = useCallback(() => {
    if (menuNow.current.stage === "closed") return;
    menuNow.current = CLOSED;
    setMenu(CLOSED);
  }, []);

  return { open, talk, pressed, notice, lookOver, picked, chosen, challenged, battleBegan, battleEnded, isOpen: menu.stage !== "closed" };
}
