// The Play page: the game big in the middle, with cards either side that change as you play (your party's health, the place you are in, the next trainer). The game itself is
// not drawn here: it is one player that lives in the column beside the other tabs and is moved into the middle of this page (PreviewApp), so it never stops when you change tab.
import type { ReactNode } from "react";
import { NextTrainerCard, TrainerCard } from "./Camp";
import { AreaPlate } from "./AreaPlate";
import { Wild } from "./Encounters";
import { Icon } from "./icons";
import { useMapPack, whereIs } from "./mapPack";
import { Gender, HpMeter, PetName, Pokeball, usePreview } from "./parts";
import { partyRows } from "./party";
import { PetSprite } from "./pokemon";
import { bondFor } from "./store";
import type { Owner } from "./data";

function Rail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="panel flex min-w-0 flex-col overflow-hidden">
      <h3 className="title-bar py-0.5!"><Pokeball className="size-4" />{title}</h3>
      <div className="min-w-0 px-2 py-1.5">{children}</div>
    </section>
  );
}

/** One party, a Pokémon to a row: how it is, live from the game. */
function PartyCard({ owner, title }: { owner: Owner; title: string }) {
  const { state, openBond, openSpecies } = usePreview();
  const rows = partyRows(state.mons, state.bonds, "game")[owner === "mine" ? "mine" : "theirs"].filter((mon): mon is NonNullable<typeof mon> => !!mon);
  return (
    <Rail title={title}>
      {rows.length === 0 ? (
        <p className="py-2 text-center text-muted">{owner === "mine" ? "Your party shows here once your game is connected." : "Their party shows here once their game is connected."}</p>
      ) : (
        <ul className="grid gap-1">
          {rows.map((mon) => {
            const bond = bondFor(state, mon.key);
            const other = bond && state.mons[owner === "mine" ? bond.theirs : bond.mine];
            const lost = !!bond?.fallen;
            const fainted = mon.hp === 0 || lost;
            return (
              <li key={mon.key}>
                <button type="button" onClick={() => (bond ? openBond(bond.id) : openSpecies({ species: mon.species_id, mon }))}
                  aria-label={`${mon.nickname}, level ${mon.level}`}
                  className="flex w-full min-w-0 items-center gap-2 rounded-lg border-2 border-line bg-white p-1 text-left hover:border-ink">
                  <span className={`shrink-0 ${fainted ? "opacity-50 grayscale" : ""}`}><PetSprite mon={mon} className="size-12" itemClass="size-4" /></span>
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="flex items-center gap-1 leading-none"><PetName mon={mon} /><Gender mon={mon} /></span>
                    <span className="flex items-center gap-1.5 text-muted">
                      <span className="tabular-nums">Lv {mon.level}</span>
                      <HpMeter ratio={mon.max_hp ? (mon.hp ?? 0) / mon.max_hp : 0} className="min-w-0 flex-1" />
                    </span>
                    {other && <span className="block truncate text-muted">{lost ? "Fell with" : "Linked with"} {other.nickname}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Rail>
  );
}

/** The place the player is in, as their game last said (it follows them), with the wild Pokémon there. */
function WhereCard() {
  const { state } = usePreview();
  const { map, problem } = useMapPack(state.game);
  const here = map ? whereIs(map.pack, state.players.mine.location) : null;
  return (
    <Rail title="Where you are now">
      {!map ? <p className="py-2 text-center text-muted">{problem ?? "Loading the map…"}</p>
        : !here ? <p className="py-2 text-center text-muted">This shows the place you are in once your game says where that is.</p>
          : (
            <div className="space-y-2">
              <AreaPlate name={here.area.name} />
              <Wild key={here.area.id} map={map} area={here.area} />
            </div>
          )}
    </Rail>
  );
}

export function PlayPage({ stage, goTo }: {
  /** Called with the element the game is put into, and with null when this page goes. */
  stage: (element: HTMLDivElement | null) => void;
  goTo: (tab: "boxes" | "trainers") => void;
}) {
  return (
    <div className="play-stage">
      <aside className="play-rail" aria-label="Your game">
        <PartyCard owner="mine" title="Your party, live from the game" />
        <TrainerCard goTo={goTo} />
      </aside>
      <div ref={stage} className="play-middle" />
      <aside className="play-rail" aria-label="Around you">
        <WhereCard />
        <PartyCard owner="theirs" title={`${"Their"} party`} />
        <NextTrainerCard goTo={goTo} />
      </aside>
      <p className="play-note on-color"><Icon name="play" className="mr-1 inline size-4" />The game keeps running beside the other tabs when you leave this page.</p>
    </div>
  );
}
