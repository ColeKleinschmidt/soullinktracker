import { useState } from "react";
import type { LinkControls } from "../hooks/useLinks";
import { candidates, optionText, suggestions, unlinked, type Pair } from "../lib/links";
import type { Pokemon } from "../types";
import { MiniMon } from "./LinkParts";
import { Alert, Button, Card, Spinner } from "./ui";

function Heading({ children }: { children: string }) {
  return <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">{children}</h3>;
}

function PairRow({ mine, theirs, partnerName, animate, action }: {
  mine?: Pokemon;
  theirs?: Pokemon;
  partnerName: string;
  animate?: boolean;
  action: React.ReactNode;
}) {
  return (
    <Card className="flex flex-wrap items-center gap-3 p-3">
      <div className="flex min-w-0 flex-1 basis-72 flex-col gap-2 sm:flex-row sm:items-center">
        <MiniMon mon={mine} owner="You" animate={animate} />
        <span aria-hidden className="hidden text-accent sm:block">⇄</span>
        <MiniMon mon={theirs} owner={partnerName} animate={animate} />
      </div>
      {action}
    </Card>
  );
}

function Manual({ mine, theirs, partnerName, controls }: {
  mine: Pokemon[];
  theirs: Pokemon[];
  partnerName: string;
  controls: LinkControls;
}) {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  // A choice that has since been linked (perhaps by the partner) is dropped.
  const own = mine.find((mon) => mon.key === first);
  const other = theirs.find((mon) => mon.key === second);
  const partners = own ? candidates(own, theirs) : theirs;

  return (
    <section className="space-y-2">
      <Heading>Link by hand</Heading>
      <Card className="flex flex-col gap-2 p-3 md:flex-row">
        <select value={own?.key ?? ""} onChange={(event) => setFirst(event.target.value)}
          aria-label="Your Pokémon to link" className="min-w-0 flex-1">
          <option value="">Your Pokémon…</option>
          {mine.map((mon) => <option key={mon.key} value={mon.key}>{optionText(mon)}</option>)}
        </select>
        <select value={other?.key ?? ""} onChange={(event) => setSecond(event.target.value)}
          aria-label={`${partnerName}'s Pokémon to link`} className="min-w-0 flex-1">
          <option value="">{partnerName}'s Pokémon…</option>
          {partners.map((mon) => <option key={mon.key} value={mon.key}>{optionText(mon)}</option>)}
        </select>
        <Button variant="primary" disabled={!own || !other || controls.busy}
          onClick={() => own && other && controls.link(own.key, other.key)}>
          Link
        </Button>
      </Card>
      <p className="text-xs text-muted">
        For eggs, gifts, shinies, or anything the suggestions don't cover.
      </p>
    </section>
  );
}

export function LinksView({ all, mine, theirs, partnerName, controls }: {
  all: Pair[];
  mine: Pokemon[] | null;
  theirs: Pokemon[] | null;
  partnerName: string;
  controls: LinkControls;
}) {
  const { links, busy } = controls;
  if (!links || !mine || !theirs) {
    return (
      <>
        {controls.error && <Alert tone="bad">{controls.error}</Alert>}
        <Spinner label="Loading links…" />
      </>
    );
  }
  const suggested = suggestions(links, mine, theirs);

  return (
    <div className="space-y-6">
      {controls.error && <Alert tone="bad">{controls.error}</Alert>}

      {suggested.length > 0 && (
        <section className="space-y-2" aria-label="Suggested links">
          <Heading>{`Suggested · same met area (${suggested.length})`}</Heading>
          {suggested.map((s) => (
            <PairRow key={s.mine.key} mine={s.mine} theirs={s.theirs} partnerName={partnerName}
              action={
                <Button variant="primary" disabled={busy}
                  onClick={() => controls.link(s.mine.key, s.theirs.key)}>
                  Link
                </Button>
              } />
          ))}
        </section>
      )}

      <section className="space-y-2" aria-label="Linked pairs">
        <Heading>{`Linked (${all.length})`}</Heading>
        {all.map((pair) => (
          <PairRow key={pair.id} mine={pair.mine} theirs={pair.theirs} partnerName={partnerName}
            animate={pair.mine?.location === "party" && pair.theirs?.location === "party"}
            action={
              <Button variant="ghost" disabled={busy} onClick={() => controls.unlink(pair.id)}>
                Unlink
              </Button>
            } />
        ))}
        {!all.length && (
          <p className="rounded-2xl border border-dashed border-line py-8 text-center text-sm text-muted">
            No links yet.
          </p>
        )}
      </section>

      <Manual mine={unlinked(mine, links, "mine")} theirs={unlinked(theirs, links, "theirs")}
        partnerName={partnerName} controls={controls} />
    </div>
  );
}
