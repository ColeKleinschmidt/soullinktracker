// Everything that needs both players: the partner's game and the links.
import { useMemo, useState } from "react";
import { useLinks } from "../hooks/useLinks";
import { usePartner } from "../hooks/useTracker";
import { linkLabels, pairs, suggestions, type Side } from "../lib/links";
import type { Pokemon, TrackerState, User } from "../types";
import { Collection } from "./Collection";
import { LinkSection } from "./LinkParts";
import { LinksView } from "./LinksView";
import { PartnerView } from "./PartnerView";
import { Spinner } from "./ui";

type View = "mine" | "partner" | "links";

export function PartnerRun({ partner, state, onChanged }: {
  partner: User;
  /** The player's own game. */
  state: TrackerState | null;
  onChanged: () => Promise<void>;
}) {
  const [view, setView] = useState<View>("mine");
  const other = usePartner(onChanged);
  const controls = useLinks(onChanged);

  const mine = state?.pokemon ?? null;
  const theirs = other.state?.pokemon ?? null;
  const all = useMemo(
    () => pairs(controls.links ?? [], mine ?? [], theirs ?? []),
    [controls.links, mine, theirs]);
  const waiting = useMemo(
    () => controls.links && mine && theirs ? suggestions(controls.links, mine, theirs).length : 0,
    [controls.links, mine, theirs]);
  // Until both games have loaded, a partner can't be told apart from a missing one.
  const ready = mine !== null && theirs !== null;
  const labels = useMemo(
    () => ({
      mine: ready ? linkLabels(all, "mine") : undefined,
      theirs: ready ? linkLabels(all, "theirs") : undefined,
    }),
    [all, ready]);

  const section = (side: Side) => (mon: Pokemon) => (
    <LinkSection key={mon.key} mon={mon} side={side} controls={controls}
      pair={all.find((pair) => pair[side]?.key === mon.key)}
      others={(side === "mine" ? theirs : mine) ?? []} partnerName={partner.name} />
  );

  const views: [View, string][] = [
    ["mine", "My Pokémon"],
    ["partner", `${partner.name}'s Pokémon`],
    ["links", `Links${controls.links ? ` (${controls.links.length})` : ""}`],
  ];

  return (
    <>
      <div role="group" aria-label="Choose a view"
        className="flex w-fit max-w-full flex-wrap gap-1 rounded-xl border border-line bg-surface p-1">
        {views.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setView(id)} aria-pressed={view === id}
            className={`max-w-full truncate rounded-lg px-4 py-1.5 text-sm font-medium ${view === id ? "bg-accent text-white" : "text-muted hover:text-slate-100"}`}>
            {label}
            {id === "links" && waiting > 0 && (
              <span title="Suggested links" className="ml-2 rounded-full bg-warn/25 px-1.5 text-xs text-warn">
                {waiting} suggested
              </span>
            )}
          </button>
        ))}
      </div>

      {view === "partner" ? (
        <PartnerView partner={partner} state={other.state} error={other.error}
          linkLabels={labels.theirs} renderLink={section("theirs")} />
      ) : view === "links" ? (
        <LinksView all={all} mine={mine} theirs={theirs} partnerName={partner.name}
          controls={controls} />
      ) : mine ? (
        <Collection pokemon={mine} linkLabels={labels.mine} renderLink={section("mine")} />
      ) : (
        <Spinner label="Loading your Pokémon…" />
      )}
    </>
  );
}
