// Everything about one linked pair, side by side. It always fits the window.
import { useState } from "react";
import { Dialog } from "../components/ui";
import type { Pokemon } from "../types";
import { PARTNER } from "./data";
import { MetPlate } from "./AreaPlate";
import { Confirm } from "./Confirm";
import { appWidth } from "./emu";
import { Fit } from "./Fit";
import { Icon } from "./icons";
import { Button, Chip, Health, MOODS, PetName, placeText, usePreview } from "./parts";
import { PetSprite } from "./pokemon";
import { moodOf } from "./store";
import { MoveTable, StatTable, Traits, Type } from "./summary";

const WIDTH = 860;

function Side({ mon, owner }: { mon: Pokemon; owner: string }) {
  const { motion, openSpecies } = usePreview();
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center gap-3 rounded-xl bg-raised p-2">
        <PetSprite mon={mon} className="size-24" itemClass="size-8" animate={motion} />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-muted">{owner} · {placeText(mon)}</p>
          <PetName mon={mon} className="text-3xl" />
          <p>{mon.species} · Lv {mon.level}</p>
          <p className="flex flex-wrap gap-1">{mon.types.map((type) => <Type key={type} type={type} />)}</p>
        </div>
      </div>
      <Health mon={mon} />
      <Traits mon={mon} />
      <StatTable mon={mon} />
      <MoveTable mon={mon} />
      <p className="text-center text-muted">Met at {mon.met_location}, Lv {mon.met_level}</p>
      <Button className="w-full py-0!" title={`Open ${mon.species}'s page`} onClick={() => openSpecies({ species: mon.species_id, mon })}><PetSprite mon={mon} className="size-7" bare />{mon.species}<Icon name="right" className="size-4" /></Button>
    </div>
  );
}

export function PairSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { state, dispatch, openArea } = usePreview();
  const bond = state.bonds.find((b) => b.id === id);
  const [confirming, setConfirming] = useState(false);
  const [marking, setMarking] = useState(false);
  if (!bond) return null;
  const mine = state.mons[bond.mine];
  const theirs = state.mons[bond.theirs];
  const mood = moodOf(state, bond);
  return (
    <Dialog label={`${mine.nickname} and ${theirs.nickname}`} onClose={onClose}
      className="sheet-fit rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <Fit width={WIDTH} spaceX={() => appWidth() - 24} spaceY={() => window.innerHeight - 24}>
        <div className="space-y-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-3xl">{mine.nickname} <span className="text-soul">·</span> {theirs.nickname}</h2>
              <Chip className={MOODS[mood].chip}>{MOODS[mood].label}</Chip>
              {[...new Set([mine.met_location, theirs.met_location])].map((place) => (
                <MetPlate key={place} name={place} onOpen={() => { onClose(); openArea(place, bond.id); }}
                  species={[mine, theirs].filter((one) => one.met_location === place).map((one) => one.species_id)} />
              ))}
            </div>
            <span className="flex items-center gap-2">
              {!bond.fallen && !state.rules.autoFall && (
                <span className="relative">
                  <Button data-confirm-toggle aria-expanded={marking} className="py-1!"
                    onClick={() => { setMarking(!marking); setConfirming(false); }}>
                    <Icon name="grave" />Mark fallen
                  </Button>
                  {marking && (
                    <Confirm side="below" action="Mark" cancel="Cancel" onCancel={() => setMarking(false)}
                      onConfirm={() => { dispatch({ type: "fall", id }); setMarking(false); }} />
                  )}
                </span>
              )}
              {!bond.fallen && (
                <span className="relative">
                  <Button data-confirm-toggle aria-label="Unlink pair" title="Unlink pair" aria-expanded={confirming}
                    onClick={() => { setConfirming(!confirming); setMarking(false); }}
                    className="border-bad! px-2! py-1! text-bad! shadow-[0_3px_0_#bd2a2a]!">
                    <Icon name="unlink" className="size-5" />
                  </Button>
                  {confirming && (
                    <Confirm side="below" action="Unlink" onCancel={() => setConfirming(false)}
                      onConfirm={() => { dispatch({ type: "unlink", id }); onClose(); }} />
                  )}
                </span>
              )}
              <Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button>
            </span>
          </div>
          <div className="grid gap-5 min-[700px]:grid-cols-2">
            <Side mon={mine} owner="Yours" />
            <Side mon={theirs} owner={`${PARTNER}'s`} />
          </div>
        </div>
      </Fit>
    </Dialog>
  );
}
