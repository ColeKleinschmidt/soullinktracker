// The window about the partner, opened by pressing A next to them in the game or clicking their figure: who they are, whether they are in the game, and their party as
// their game last reported it, with the soul-link each Pokémon is in. Trading starts here (it is the next step: the button says so).
import { Dialog } from "../components/ui";
import { Icon } from "../preview/icons";
import { Gender, HpMeter, PetName, usePreview, Button } from "../preview/parts";
import { partyRows } from "../preview/party";
import { PetSprite } from "../preview/pokemon";
import { bondFor } from "../preview/store";

export function MeetDialog({ name, online, onClose }: {
  name: string;
  /** The partner is connected to the live line (playing right now). */
  online: boolean;
  onClose: () => void;
}) {
  const { state } = usePreview();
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
        <div className="flex flex-wrap items-center justify-end gap-2 border-t-2 border-line pt-2">
          <span className="mr-auto text-muted">Trading is the next thing to come.</span>
          <Button disabled title="Trading is the next thing to come"><Icon name="swap" className="size-4" />Trade</Button>
          <Button variant="primary" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  );
}
