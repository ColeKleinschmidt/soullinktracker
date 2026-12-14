// The window about the partner, opened by pressing A next to them in the game or clicking their figure: who they are, whether they are in the game, and their party as
// their game last reported it, with the soul-link each Pokémon is in. Trading starts here: pick one of yours, see what the partner offers, and both confirm (tradeController.ts).
import { useEffect, useState, useSyncExternalStore } from "react";
import { Dialog } from "../components/ui";
import { Icon } from "../preview/icons";
import { Gender, HpMeter, PetName, usePreview, Button } from "../preview/parts";
import { partyRows } from "../preview/party";
import { PetSprite } from "../preview/pokemon";
import { keyFor } from "../preview/data";
import { bondFor } from "../preview/store";
import type { TradeController, Summary } from "./tradeController";

/** A Pokémon in the trade: the tracker's picture of it when the tracker has it, else what the server said of it. */
function TradeCard({ title, summary, empty, owner }: { title: string; summary: Summary | null; empty: string; owner: "mine" | "theirs" }) {
  const { state } = usePreview();
  const mon = summary?.key ? state.mons[keyFor(owner, String(summary.key))] : undefined;
  return (
    <div className="flex min-h-[4.5rem] flex-1 items-center gap-2 rounded-lg border-2 border-line bg-white p-1.5">
      <span className="w-full min-w-0">
        <span className="block text-muted">{title}</span>
        {summary ? (
          <span className="flex items-center gap-2">
            {mon && <PetSprite mon={mon} className="size-12" itemClass="size-4" />}
            <span className="min-w-0">
              <span className="block truncate font-display">{String(summary.nickname ?? summary.species ?? "")}</span>
              <span className="block text-muted">{String(summary.species ?? "")} · Lv {String(summary.level ?? "?")}</span>
            </span>
          </span>
        ) : <span className="block text-muted">{empty}</span>}
      </span>
    </div>
  );
}

function TradePanel({ name, trade }: { name: string; trade: TradeController }) {
  const { state } = usePreview();
  const view = useSyncExternalStore(trade.subscribe, trade.snapshot);
  // What the game has, and whether this is a moment to trade, looked at while the panel is open.
  useEffect(() => {
    void trade.refresh();
    const timer = setInterval(() => void trade.refresh(), 2000);
    return () => clearInterval(timer);
  }, [trade]);
  const choices = view.owned.filter((one) => state.mons[keyFor("mine", one.key)]);
  const working = view.stage === "working";
  return (
    <section aria-label="Trade" className="space-y-2 rounded-lg border-2 border-ink bg-warn-soft p-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <TradeCard owner="mine" title="You give" summary={view.mine?.summary ?? null} empty="Choose one of yours below." />
        <TradeCard owner="theirs" title={`${name} gives`} summary={view.theirs?.summary ?? null} empty={`Waiting for ${name} to choose.`} />
      </div>
      {view.note && <p role="status">{view.note}</p>}
      {!view.idle && <p className="text-muted">Close any menu in the game and stand still in it to trade.</p>}
      <p className="text-muted">A traded Pokémon goes into a PC box. It does not evolve by trade yet and the Pokédex is not filled in. Save in the game afterwards.</p>
      {working && <p role="status">Trading…</p>}
      {view.mine && view.theirs && !working && (
        <p className="text-muted">{view.iConfirmed ? (view.theyConfirmed ? "Both of you agreed." : `You agreed. Waiting for ${name}.`) : view.theyConfirmed ? `${name} agreed. Do you?` : "Both of you must agree to trade."}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!view.mine || !view.theirs || view.iConfirmed || working || !view.idle} onClick={() => trade.confirm()}>Agree to trade</Button>
        <Button disabled={(!view.mine && !view.theirs) || working} onClick={() => trade.withdraw()}>Take back</Button>
      </div>
      {!working && (
        <>
          <p className="text-muted">Your Pokémon (party, then boxes):</p>
          {choices.length === 0 ? <p className="text-muted">Your game has not reported any Pokémon yet.</p> : (
            <ul className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto sm:grid-cols-4" aria-label="Your Pokémon">
              {choices.map((one) => {
                const mon = state.mons[keyFor("mine", one.key)];
                const picked = view.mine?.summary.key === one.key;
                return (
                  <li key={one.key}>
                    <button type="button" aria-pressed={picked} onClick={() => trade.offer(one)}
                      className={`grid w-full justify-items-center rounded-lg border-2 p-1 ${picked ? "border-ink bg-white" : "border-line bg-white hover:border-ink"}`}>
                      <PetSprite mon={mon} className="size-12" itemClass="size-4" />
                      <span className="w-full truncate text-center">{mon.nickname}</span>
                      <span className="text-muted">{one.spot.kind === "party" ? "Party" : `Box ${one.spot.box + 1}`}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

export function MeetDialog({ name, online, trade, onClose }: {
  name: string;
  /** The partner is connected to the live line (playing right now). */
  online: boolean;
  /** The page's half of a trade, null while there is no game to trade from. */
  trade: TradeController | null;
  onClose: () => void;
}) {
  const { state } = usePreview();
  const [trading, setTrading] = useState(false);
  const allowed = state.rules.partnerTrades !== false;
  const { theirs } = partyRows(state.mons, state.bonds, "game");
  const party = theirs.filter((mon): mon is NonNullable<typeof mon> => !!mon);
  const heard = state.players.theirs.status === "ok";

  return (
    <Dialog onClose={onClose} label={`${name}`} className="m-auto w-[min(34rem,calc(100vw-1rem))] rounded-xl border-2! border-ink! shadow-[0_5px_0_#1c294766]">
      <div className="nav-title flex items-center justify-between gap-2 px-3 py-1.5">
        <span className="flex min-w-0 items-center gap-2"><Icon name="swap" className="size-5 shrink-0" /><span className="truncate">{name}</span></span>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-7 shrink-0 place-items-center rounded-md border-2 border-ink bg-white text-ink"><Icon name="close" /></button>
      </div>
      <div className="max-h-[calc(100vh-6rem)] space-y-3 overflow-y-auto p-3">
        <p className={online ? "text-good" : "text-muted"}>{online ? `${name} is in the game now.` : `${name} is not in the game right now.`}</p>
        {party.length === 0 ? (
          <p className="text-muted">{heard ? `${name} has no Pokémon in their party.` : `${name}'s game isn't connected yet, so their party isn't known.`}</p>
        ) : (
          <ul className="grid gap-1.5 sm:grid-cols-2" aria-label={`${name}'s party`}>
            {party.map((mon) => {
              const bond = bondFor(state, mon.key);
              const mine = bond && state.mons[bond.mine];
              const lost = !!bond?.fallen;
              const fainted = mon.hp === 0 || lost;
              return (
                <li key={mon.key} className="flex items-center gap-2 rounded-lg border-2 border-line bg-white p-1.5">
                  <span className={`shrink-0 ${fainted ? "opacity-50 grayscale" : ""}`}><PetSprite mon={mon} className="size-14" itemClass="size-4" /></span>
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="flex items-center gap-1 leading-none"><PetName mon={mon} /><Gender mon={mon} /></span>
                    <span className="flex items-center gap-1.5 text-muted">
                      <span className="tabular-nums">Lv {mon.level}</span>
                      <HpMeter ratio={mon.max_hp ? (mon.hp ?? 0) / mon.max_hp : 0} className="min-w-0 flex-1" />
                    </span>
                    {mine && <span className="block truncate text-muted">{lost ? "Fell with" : "Linked with"} {mine.nickname}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {trading && trade && allowed && <TradePanel name={name} trade={trade} />}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t-2 border-line pt-2">
          {!allowed && <span className="mr-auto text-muted">Trading between players is turned off in this run's rules.</span>}
          {allowed && !online && <span className="mr-auto text-muted">{name} has to be in the game to trade.</span>}
          <Button disabled={!trade || !allowed || !online} aria-pressed={trading} onClick={() => setTrading((on) => !on)}><Icon name="swap" className="size-4" />{trading ? "Hide trade" : "Trade"}</Button>
          <Button variant="primary" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  );
}
