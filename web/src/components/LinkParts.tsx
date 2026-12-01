// A linked or linkable Pokémon, shown small.
import { useState } from "react";
import type { LinkControls } from "../hooks/useLinks";
import { candidates, optionText, unlinked, whereText, type Pair, type Side } from "../lib/links";
import type { Pokemon } from "../types";
import { Name, Sprite } from "./PokemonVisuals";
import { Alert, Button } from "./ui";

export function MiniMon({ mon, owner, animate }: {
  mon?: Pokemon;
  owner: string;
  animate?: boolean;
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5">
      {mon ? <Sprite mon={mon} className="size-14" animate={animate} />
        : <span className="grid size-14 shrink-0 place-items-center text-muted">?</span>}
      <span className="min-w-0">
        <span className="block truncate text-xs text-muted">{owner}</span>
        {mon ? (
          <>
            <span className="flex items-center gap-1.5 text-sm font-semibold"><Name mon={mon} /></span>
            <span className={`block truncate text-xs ${mon.location === "party" ? "text-good" : mon.location === "missing" ? "text-warn" : "text-muted"}`}>
              {whereText(mon)} · {mon.met_location}
            </span>
          </>
        ) : <span className="block text-sm text-muted">Not in the current save</span>}
      </span>
    </span>
  );
}

/** The part of a Pokémon's details that shows or sets its link. */
export function LinkSection({ mon, side, pair, others, partnerName, controls }: {
  mon: Pokemon;
  side: Side;
  pair?: Pair;
  /** The other player's Pokémon. */
  others: Pokemon[];
  partnerName: string;
  controls: LinkControls;
}) {
  const [choice, setChoice] = useState("");
  const otherSide: Side = side === "mine" ? "theirs" : "mine";
  const free = controls.links ? candidates(mon, unlinked(others, controls.links, otherSide)) : [];
  const otherOwner = otherSide === "mine" ? "You" : partnerName;
  const chosen = free.some((other) => other.key === choice) ? choice : "";
  const linked = controls.links?.find((link) => link[side] === mon.key);

  return (
    <section className="space-y-2 rounded-xl border border-accent/40 bg-accent/10 p-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">Soul link</h4>
      {controls.error && <Alert tone="bad">{controls.error}</Alert>}
      {linked ? (
        <div className="flex items-center gap-2">
          <MiniMon mon={pair?.[otherSide]} owner={otherOwner} />
          <Button variant="ghost" disabled={controls.busy} onClick={() => controls.unlink(linked.id)}>
            Unlink
          </Button>
        </div>
      ) : free.length ? (
        <div className="flex gap-2">
          <select value={chosen} onChange={(event) => setChoice(event.target.value)}
            aria-label={`Link ${mon.nickname} with`} className="min-w-0 flex-1">
            <option value="">Choose {side === "mine" ? `${partnerName}'s` : "your"} Pokémon…</option>
            {free.map((other) => <option key={other.key} value={other.key}>{optionText(other)}</option>)}
          </select>
          <Button variant="primary" disabled={!chosen || controls.busy}
            onClick={() => side === "mine"
              ? controls.link(mon.key, chosen) : controls.link(chosen, mon.key)}>
            Link
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted">
          {controls.links ? "Nothing is free to link with yet." : "Loading links…"}
        </p>
      )}
    </section>
  );
}
