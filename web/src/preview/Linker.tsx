// Link any of your unlinked Pokémon with any of your partner's, wherever and
// whenever each was caught.
import { useState } from "react";
import { Dialog } from "../components/ui";
import type { Pokemon } from "../types";
import { linkBlock } from "./battle";
import { PARTNER, ownerOf, type Owner } from "./data";
import { Icon } from "./icons";
import { Button, Gender, PetName, placeText, usePreview } from "./parts";
import { PetSprite } from "./pokemon";
import { unlinkedFor } from "./store";
import { Type } from "./summary";

/** Shinies first, since they're the usual ones waiting for a partner. */
const waitingOrder = (a: Pokemon, b: Pokemon) =>
  Number(b.is_shiny) - Number(a.is_shiny) || (a.met_location_id ?? 0) - (b.met_location_id ?? 0);

export function Linker({ start, onClose }: {
  /** A Pokémon to begin with already chosen. */
  start?: string;
  onClose: () => void;
}) {
  const { state, dispatch } = usePreview();
  const [chosen, setChosen] = useState<Partial<Record<Owner, string>>>(
    () => (start ? { [ownerOf(start)]: start } : {}));
  const free = { mine: unlinkedFor(state, "mine"), theirs: unlinkedFor(state, "theirs") };
  // A choice that has since been linked or removed no longer counts.
  const pick = (side: Owner) => free[side].find((mon) => mon.key === chosen[side]);
  const mine = pick("mine");
  const theirs = pick("theirs");
  const clash = mine && theirs ? linkBlock(state.rules, mine, theirs) : null;
  // Things the rules ask to be told about, which don't stop a link.
  const warnings = [mine, theirs].flatMap((mon) => {
    if (!mon) return [];
    const linkedKin = state.bonds.some((bond) => {
      const other = state.mons[bond[ownerOf(mon.key)]];
      return mon.family !== undefined && other.family === mon.family;
    });
    return [
      ...(state.rules.dupesWarning && linkedKin ? [`${mon.nickname}: that family has been linked before.`] : []),
      ...(state.rules.nicknameWarning && mon.nickname === mon.species ? [`${mon.species} has no nickname.`] : []),
    ];
  });

  const column = (side: Owner) => {
    const other = side === "mine" ? theirs : mine;
    return (
      <section aria-label={side === "mine" ? "Yours" : `${PARTNER}'s`} className="min-w-0 space-y-1">
        <h3>{side === "mine" ? "Yours" : `${PARTNER}'s`} · {free[side].length} unlinked</h3>
        <ul className="max-h-[28dvh] sm:max-h-[42dvh] space-y-1.5 overflow-y-auto p-1">
          {[...free[side]].sort(waitingOrder).map((mon) => {
            const blocked = other ? linkBlock(state.rules, mon, other) : null;
            const on = chosen[side] === mon.key;
            return (
              <li key={mon.key}>
                <button type="button" aria-pressed={on} aria-disabled={!!blocked && !on}
                  onClick={() => (!blocked || on) && setChosen({ ...chosen, [side]: on ? undefined : mon.key })}
                  className={`flex w-full items-center gap-2 rounded-xl border-2 p-1.5 text-left ${on ? "border-ink bg-warn-soft ring-2 ring-[#ff9f1c]/80" : blocked ? "cursor-default! border-line bg-line/60 opacity-60" : "border-line bg-white hover:border-ink"}`}>
                  <PetSprite mon={mon} className="size-14" itemClass="size-5" animate={on} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5"><PetName mon={mon} /><Gender mon={mon} /></span>
                    <span className="block truncate text-muted">{mon.species} · Lv {mon.level}</span>
                    <span className="block truncate text-muted">{mon.met_location}</span>
                    <span className={`flex flex-wrap items-center gap-1 ${blocked ? "text-bad" : ""}`}>
                      {mon.types.map((type) => <Type key={type} type={type} />)}
                      {blocked && !on && `Both ${blocked}`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {!free[side].length && (
            <li className="rounded-xl bg-raised p-3 text-muted">None. Unlink a pair to free one up.</li>
          )}
        </ul>
      </section>
    );
  };

  const link = () => {
    dispatch({ type: "link", mine: mine!.key, theirs: theirs!.key });
    onClose();
  };

  return (
    <Dialog label="Link Pokémon" onClose={onClose}
      className="sheet overflow-y-auto rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="space-y-3 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-3xl">Link Pokémon</h2>
            <p className="text-muted">Any two can link. They don't need to share an area or a time.</p>
          </div>
          <Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">{column("mine")}{column("theirs")}</div>

        {warnings.map((warning) => (
          <p key={warning} className="rounded-lg bg-warn-soft px-3 py-1 text-warn">{warning}</p>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-raised p-2.5">
          <p className={clash ? "text-bad" : ""} aria-live="polite">
            {clash ? `Both are ${clash} types, so they can't link.`
              : mine && theirs ? `${mine.nickname} (${placeText(mine)}) with ${theirs.nickname} (${placeText(theirs)})`
              : "Choose one from each side."}
          </p>
          <Button variant="primary" disabled={!mine || !theirs || !!clash} onClick={link}>
            <Icon name="link" />Link them
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
