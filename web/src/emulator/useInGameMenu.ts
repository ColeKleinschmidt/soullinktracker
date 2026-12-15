// Puts the menu inside the game (inGameMenu.ts decides what it says, the game's worker draws it) together with what the page knows: the run's Pokémon, the partner, the trade.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { keyFor } from "../preview/data";
import { usePreview } from "../preview/parts";
import { leadMon } from "../preview/lead";
import { CLOSED, press, screenFor, type Lead, type MenuContext, type MenuState, type ShownMon } from "./inGameMenu";
import type { EmulatorSession } from "./session";
import type { TradeController, TradeView } from "./tradeController";
import type { UiButton } from "./ui";

const NO_TRADE: TradeView = { stage: "choosing", mine: null, theirs: null, iConfirmed: false, theyConfirmed: false, note: null, owned: [], idle: false };
const never = () => () => undefined;

export function useInGameMenu({ session, trade, partner, online, playing }: {
  session: { current: EmulatorSession | null };
  trade: TradeController | null;
  partner: string;
  online: boolean;
  playing: boolean;
}) {
  const { state } = usePreview();
  const view = useSyncExternalStore(trade?.subscribe ?? never, trade?.snapshot ?? (() => NO_TRADE));
  const [menu, setMenu] = useState<MenuState>(CLOSED);
  const menuNow = useRef(menu);
  const sent = useRef("null");

  const context = useMemo<MenuContext>(() => {
    const shown = (key: string, owner: "mine" | "theirs", place: string): ShownMon | null => {
      const mon = state.mons[keyFor(owner, key)];
      return mon ? { name: mon.nickname, level: mon.level, species: mon.species_id, place, hp: mon.hp, maxHp: mon.max_hp } : null;
    };
    const theirParty = Object.values(state.mons)
      .filter((mon) => mon.key.startsWith("theirs:") && mon.location === "party")
      .sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99))
      .map((mon) => ({ name: mon.nickname, level: mon.level, species: mon.species_id, place: "Party", hp: mon.hp, maxHp: mon.max_hp }));
    const owned = view.owned.flatMap((one) => {
      const mon = shown(one.key, "mine", one.spot.kind === "party" ? "Party" : `Box ${one.spot.box + 1}`);
      return mon ? [{ ...mon, key: one.key }] : [];
    });
    const lead = (owner: "mine" | "theirs"): Lead | null => {
      const mon = leadMon(state, owner);
      return mon
        ? { name: mon.nickname, friendship: mon.friendship ?? null, level: mon.level, hp: mon.hp, maxHp: mon.max_hp, status: mon.status, shiny: mon.is_shiny, item: mon.held_item, types: mon.types }
        : null;
    };
    return { partner, online, allowed: state.rules.partnerTrades !== false, canTrade: !!trade, theirParty, owned, trade: view, leads: { self: lead("mine"), partner: lead("theirs") }, hour: new Date().getHours() };
  }, [state.mons, state.rules.partnerTrades, view, trade, partner, online]);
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

  // The game going away takes the menu with it.
  useEffect(() => {
    if (!playing && menuNow.current.stage !== "closed") {
      menuNow.current = CLOSED;
      setMenu(CLOSED);
    }
  }, [playing]);

  const open = useCallback(() => {
    if (!playing || !partner || menuNow.current.stage !== "closed") return;
    const next: MenuState = { stage: "interact", cursor: 0 };
    menuNow.current = next;
    setMenu(next);
    void trade?.refresh();
  }, [playing, partner, trade]);

  /** A was pressed facing a Pokémon that follows: it does one of the things it does (picked at random, so it is not the same every time). */
  const talk = useCallback((who: "self" | "partner") => {
    if (!playing || menuNow.current.stage !== "closed") return;
    const next: MenuState = { stage: "talk", cursor: Math.floor(Math.random() * 100000), who };
    menuNow.current = next;
    setMenu(next);
  }, [playing]);

  const pressed = useCallback((button: UiButton) => {
    const result = press(menuNow.current, button, contextNow.current);
    menuNow.current = result.state;
    setMenu(result.state);
    for (const action of result.actions) {
      if (action.kind === "refresh") void trade?.refresh();
      else if (action.kind === "offer") { const mon = trade?.snapshot().owned.find((one) => one.key === action.key); if (mon) trade?.offer(mon); }
      else if (action.kind === "confirm") trade?.confirm();
      else if (action.kind === "withdraw") trade?.withdraw();
      else if (action.kind === "close") trade?.acknowledge();
    }
  }, [trade]);

  return { open, talk, pressed, isOpen: menu.stage !== "closed" };
}
