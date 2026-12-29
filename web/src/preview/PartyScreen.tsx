// Both parties side by side, drawn like an in-game party menu, with a dotted
// line from each Pokémon to its linked partner.
import { useState } from "react";
import type { Pokemon } from "../types";
import { PARTNER, type Bond, type Owner } from "./data";
import { Icon } from "./icons";
import { Jolt } from "./Jolt";
import { Gender, HpMeter, PetName, Pokeball, usePreview, waitingText, waitingWords } from "./parts";
import { PARTY_SIZE, partyRows, type PartyOrder } from "./party";
import { LevelCapBadge, useCap } from "./levelCap";
import { Peek, PetSprite } from "./pokemon";
import { bondFor, isSolo } from "./store";

/** The vertical middle of a row, as a percentage of the party's height. */
const middle = (row: number) => ((row + 0.5) / PARTY_SIZE) * 100;

function Health({ mon }: { mon: Pokemon }) {
  const { settings } = usePreview();
  const ratio = mon.max_hp ? mon.hp! / mon.max_hp : 0;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1">
      <HpMeter ratio={ratio} className="min-w-0 flex-1" />
      {settings.showHpNumbers && <span className="hidden tabular-nums sm:inline">{mon.hp}/{mon.max_hp}</span>}
    </span>
  );
}

function Slot({ mon, side, lit, onPoint, rail = false }: {
  mon: Pokemon;
  side: Owner;
  lit: boolean;
  onPoint: (bondId: string | null) => void;
  /** On Home, where the link is drawn beside the slot: "no link" is said by an empty ring there, not by a tag, and the slot is narrower. */
  rail?: boolean;
}) {
  const { state, motion, openBond, openSpecies } = usePreview();
  const cap = useCap();
  const solo = isSolo(state);
  const found = bondFor(state, mon.key);
  // A Nuzlocke has no pairs: what is found is only a record that this Pokémon fell (store.ts), which colours it but is not a pair to open.
  const bond = solo ? undefined : found;
  const partner = bond && state.mons[side === "mine" ? bond.theirs : bond.mine];
  const lost = !!found?.fallen;
  const split = !lost && !!partner && partner.location !== "party";
  const fainted = mon.hp === 0 || lost;
  return (
    <Peek outside mon={mon} align={side === "mine" || solo ? "start" : "end"} className="h-full">
      <button type="button" onClick={() => bond ? openBond(bond.id) : openSpecies({ species: mon.species_id, mon })}
        onMouseEnter={() => onPoint(bond?.id ?? null)} onMouseLeave={() => onPoint(null)}
        onFocus={() => onPoint(bond?.id ?? null)} onBlur={() => onPoint(null)}
        aria-label={`${mon.nickname}, level ${mon.level}${split ? `, partner ${partner.location === "traded" ? "traded" : `in Box ${partner.box}`}` : ""}`}
        className={`slot flex h-full w-full flex-col items-center justify-center px-1.5 text-center sm:gap-2.5 sm:px-3 sm:text-left ${side === "mine" ? "sm:flex-row-reverse" : "sm:flex-row"} ${fainted ? "slot-fainted" : ""} ${lit ? "slot-lit" : ""}`}>
        <span className="relative shrink-0">
          {/* Yours are mirrored so the two parties face each other. */}
          <span className={`relative block ${fainted ? "opacity-50 grayscale" : ""}`}>
            <span className={`block ${side === "mine" ? "[&_.pet-art]:-scale-x-100" : ""}`}>
              <PetSprite mon={mon} className="size-12 sm:size-[4.5rem]" animate={motion && !fainted} itemClass="size-4 sm:size-7" />
            </span>
          </span>
        </span>
        <span className="slot-text w-full min-w-0 space-y-0.5 sm:w-auto sm:flex-1 sm:space-y-1">
          <span className="slot-name flex items-center justify-center gap-2 leading-none sm:justify-start">
            <PetName mon={mon} /><Gender mon={mon} />
          </span>
          <span className="slot-meta flex items-center justify-between gap-1">
            <span className="text-[#c9d4e6]">Lv{mon.level}</span>
            {cap && mon.level > cap.cap && (
              <span className="whitespace-nowrap rounded bg-bad px-1 text-[10px] leading-[14px] sm:text-[20px] sm:leading-[20px]">OVER CAP</span>
            )}
            {lost && <span className="whitespace-nowrap rounded bg-bad px-1 text-[10px] leading-[14px] sm:text-[20px] sm:leading-[20px]">KO</span>}
            {split && <span className="whitespace-nowrap rounded bg-[#ffd23f] px-1 text-[10px] leading-[14px] text-[#3a2b00] [text-shadow:none] sm:text-[20px] sm:leading-[20px]">SPLIT</span>}
            {!bond && !rail && !solo && <span className="whitespace-nowrap rounded bg-white/90 px-1 text-[10px] leading-[14px] text-ink [text-shadow:none] sm:text-[20px] sm:leading-[20px]">NO LINK</span>}
          </span>
          <span className="slot-hp flex"><Health mon={mon} /></span>
        </span>
      </button>
    </Peek>
  );
}

/** A partner waiting in the PC, on a short line from the Pokémon in `side`'s
    party that it's linked to. */
function Boxed({ mon, side, row }: { mon: Pokemon; side: Owner; row: number }) {
  const { state, openBond } = usePreview();
  const bond = bondFor(state, mon.key)!;
  return (
    <span className={`absolute hidden -translate-y-1/2 md:block ${side === "mine" ? "left-[11%]" : "right-[11%]"}`}
      style={{ top: `${middle(row)}%` }}>
      <Peek mon={mon} align={side === "mine" ? "start" : "end"}>
        <button type="button" onClick={() => openBond(bond.id)}
          aria-label={`${mon.nickname}, ${waitingWords(mon)}`}
          className="relative grid size-16 place-items-center rounded-full border-[3px] border-dashed border-[#e0a800] bg-[#fff6d6]">
          <PetSprite mon={mon} className="size-[3.6rem]" itemClass="size-5" />
          <span className="absolute -bottom-5 whitespace-nowrap rounded border border-ink bg-[#ffd23f] px-1 leading-[20px] text-[#3a2b00]">{waitingText(mon)}</span>
        </button>
      </Peek>
    </span>
  );
}

/** A link drawn as a game link cable, with data passing along it. */
function Cable({ path, lit, faded, boxed = false }: {
  path: string;
  lit: boolean;
  faded: boolean;
  /** Leads to a partner waiting in the PC. */
  boxed?: boolean;
}) {
  return (
    <g className={`cable ${lit ? "cable-lit" : ""} ${boxed ? "cable-boxed" : ""}`} opacity={faded ? 0.4 : 1} fill="none">
      {["cable-edge", "cable-body", "cable-ridge", "cable-core", "cable-pulse"].map((layer) => (
        <path key={layer} d={path} className={layer} vectorEffect="non-scaling-stroke" />
      ))}
    </g>
  );
}

/** How far each half of a snapped cable reaches toward the other, in percent. */
const SNAPPED_AT = 47;

/** A fallen pair's cable: straight, and broken in the middle. */
function SnappedCable({ from, to, faded }: { from: number; to: number; faded: boolean }) {
  const at = (x: number) => `${x} ${from + ((to - from) * x) / 100}`;
  const halves = [`M${at(0)} L${at(SNAPPED_AT)}`, `M${at(100 - SNAPPED_AT)} L${at(100)}`];
  return (
    <g className="cable cable-broken" opacity={faded ? 0.4 : 1} fill="none">
      {halves.map((half) => ["cable-edge", "cable-body", "cable-ridge"].map((layer) => (
        <path key={`${half}-${layer}`} d={half} className={layer} vectorEffect="non-scaling-stroke" />
      )))}
    </g>
  );
}

/** The cable's plug, seated in the side of a party slot. */
function Plug({ end, top, lit, dead = false }: { end: "left" | "right"; top: number; lit: boolean; dead?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 22 20" shapeRendering="crispEdges"
      className={`pointer-events-none absolute h-5 w-[22px] -translate-y-1/2 ${end === "left" ? "-left-1" : "-right-1 -scale-x-100"}`}
      style={{ top: `${top}%` }}>
      <path d="M0 5h6v10H0Z" fill="#10182c" />
      <path d="M1 7h5v2H1Zm0 4h5v2H1Z" fill={dead ? "#9a9484" : "#ffd23f"} />
      <path d="M5 1h13v2h3v14h-3v2H5Z" fill="#10182c" />
      <path d="M7 3h9v2h3v10h-3v2H7Z" fill={dead ? "#6b6f7e" : lit ? "#ff9f1c" : "#7b6fc4"} />
      <path d="M7 3h9v3H7Z" fill="#ffffff55" />
      <path d="M11 7h2v6h-2Zm4 0h2v6h-2Z" fill="#10182c66" />
    </svg>
  );
}

function PlaceTag({ place, top }: { place: string; top: number }) {
  // A pair caught in two areas names one on each line.
  const lines = place.split(" + ");
  const longest = Math.max(...lines.map((line) => line.length));
  const size = longest <= 10 ? 20 : longest <= 14 ? 16 : 13;
  return (
    <span className="plate pointer-events-none absolute left-1/2 z-10 hidden max-w-[92%] -translate-x-1/2 -translate-y-1/2 rounded-xl! md:flex"
      style={{ top: `${top}%`, fontSize: size, lineHeight: 1.15, padding: "0.25rem 0.6rem" }}>
      <Icon name="link" className="size-3.5" />
      <span className="text-center">
        {lines.map((line) => <span key={line} className="block whitespace-nowrap">{line}</span>)}
      </span>
    </span>
  );
}

/** On Home, beside one of your party's slots: its soul-linked partner, as a round picture of their Pokémon on the end of a short link cable (the Party screen draws the same cable
 *  across the two parties). A partner waiting in the PC is a dashed ring with its box; a fallen pair has a broken cable and a grey partner; no link is a faint empty ring. Pressing
 *  it opens the pair. */
function LinkChip({ mon }: { mon: Pokemon }) {
  const { state, openBond } = usePreview();
  const bond = bondFor(state, mon.key);
  // A Nuzlocke has no partner to link to.
  if (isSolo(state)) return null;
  const partner = bond ? state.mons[bond.theirs] : null;
  if (!bond || !partner) {
    return (
      <div aria-hidden className="grid w-[5.5rem] shrink-0 place-items-center">
        <span className="size-14 rounded-full border-[3px] border-dashed border-white/25" />
      </div>
    );
  }
  const fallen = bond.fallen;
  const boxed = !fallen && partner.location !== "party";
  return (
    <div className="flex w-[5.5rem] shrink-0 items-center">
      <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="h-8 w-6 shrink-0 overflow-visible">
        {fallen ? <SnappedCable from={50} to={50} faded={false} /> : <Cable path="M0 50 L100 50" lit={false} faded={false} boxed={boxed} />}
      </svg>
      <Peek mon={partner} align="end" className="min-w-0 flex-1">
        <button type="button" onClick={() => openBond(bond.id)}
          aria-label={`${partner.nickname}, level ${partner.level}, ${fallen ? "fallen" : boxed ? waitingWords(partner) : "in the party"}`}
          className="group grid w-full justify-items-center gap-0.5">
          <span className={`relative grid size-14 place-items-center rounded-full border-[3px] ${boxed ? "border-dashed border-[#e0a800] bg-[#fff6d6]" : "border-[#9fc3ee] bg-white/90"} transition group-hover:scale-105 group-focus-visible:scale-105 ${fallen ? "opacity-60 grayscale" : ""}`}>
            <PetSprite mon={partner} className="size-12" itemClass="size-4" />
            {boxed && <span className="absolute -bottom-1.5 rounded border border-ink bg-[#ffd23f] px-1 text-[11px] leading-[14px] text-[#3a2b00] [text-shadow:none]">{waitingText(partner)}</span>}
          </span>
          <span className="block w-full truncate text-center text-[13px] leading-none text-[#dbe6fb]">{partner.nickname}</span>
        </button>
      </Peek>
    </div>
  );
}

/** One party on its own, the way the Party screen draws it (the same slots), for the side of Home. Yours also shows each Pokémon's link: its partner beside it, on a cable. */
export function PartyRail({ side }: { side: Owner }) {
  const { state, settings } = usePreview();
  const { mine, theirs } = partyRows(state.mons, state.bonds, settings.partyOrder);
  const rows = side === "mine" ? mine : theirs;
  const nothing = () => undefined;
  return (
    <section aria-label={side === "mine" ? "Your party" : `${PARTNER}'s party`} className="party-screen parties space-y-2 p-2 sm:p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="plate w-fit whitespace-nowrap"><Pokeball className="size-4" />{side === "mine" ? "Your party" : `${PARTNER}'s party`}</h2>
        {/* The level cap, which the Party screen shows in the middle of its top row: it is the cap for both players. */}
        {side === "mine" && <LevelCapBadge />}
      </div>
      <ol className="party-column min-w-0">
        {rows.map((mon, row) => {
          const slot = mon ? <Slot mon={mon} side={side} onPoint={nothing} lit={false} rail={side === "mine"} /> : <div className="slot-empty grid h-full place-items-center">Empty</div>;
          return (
            <li key={mon?.key ?? `empty-${row}`} className="h-24 py-1">
              {side === "mine"
                ? <div className="flex h-full min-w-0 items-stretch gap-1"><div className="min-w-0 flex-1">{slot}</div>{isSolo(state) ? null : mon ? <LinkChip mon={mon} /> : <div className="w-[5.5rem] shrink-0" />}</div>
                : slot}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** One Pokémon that fell, in a slot of the memorial: greyed, with the day it fell where its health would be. */
function GraveSlot({ bond }: { bond: Bond }) {
  const { openSpecies } = usePreview();
  const fall = bond.fallen!;
  const mon = fall.mons.mine;
  return (
    <Peek outside mon={mon} align="end" className="h-full">
      <button type="button" onClick={() => openSpecies({ species: mon.species_id, mon })}
        aria-label={`${mon.nickname}, level ${mon.level}, fell ${fall.date}`}
        className="slot slot-fainted flex h-full w-full flex-col items-center justify-center px-1.5 text-center sm:flex-row sm:gap-2.5 sm:px-3 sm:text-left">
        <span className="relative shrink-0 opacity-50 grayscale">
          <PetSprite mon={mon} className="size-12 sm:size-[4.5rem]" animate={false} itemClass="size-4 sm:size-7" />
        </span>
        <span className="slot-text w-full min-w-0 space-y-0.5 sm:w-auto sm:flex-1 sm:space-y-1">
          <span className="slot-name flex items-center justify-center gap-2 leading-none sm:justify-start"><PetName mon={mon} /><Gender mon={mon} /></span>
          <span className="slot-meta flex items-center justify-between gap-1">
            <span className="text-[#f6dcd8]">Lv{mon.level}</span>
            <span className="whitespace-nowrap rounded bg-bad px-1 text-[10px] leading-[14px] sm:text-[20px] sm:leading-[20px]">KO</span>
          </span>
          <span className="slot-hp block truncate text-[#f6dcd8]">Fell {fall.date}</span>
        </span>
      </button>
    </Peek>
  );
}

/** A Nuzlocke's fallen Pokémon, the newest first, in the rows of a party. Six rows hold five and a way to the rest, if there are more than six; none is a quiet card that says what will go here. */
function MemorialRows({ onMore }: { onMore?: () => void }) {
  const { state } = usePreview();
  const graves = state.bonds.filter((bond) => bond.fallen).sort((a, b) => Date.parse(b.fallen!.at) - Date.parse(a.fallen!.at));
  if (!graves.length) {
    return (
      <div className="party-column memorial-column min-w-0">
        <div className="memorial-empty slot-empty grid place-content-center justify-items-center gap-2 px-4 text-center">
          <Icon name="grave" className="size-14 opacity-70" />
          <p className="text-[1.15rem] leading-tight text-white">Nobody has fallen yet.</p>
          <p className="max-w-[16rem] leading-snug">A Pokémon that faints is recorded here, with the day it fell.</p>
        </div>
      </div>
    );
  }
  const more = graves.length > PARTY_SIZE;
  const shown = more ? graves.slice(0, PARTY_SIZE - 1) : graves;
  return (
    <ol aria-label="Fallen Pokémon" className="party-column memorial-column min-w-0">
      {shown.map((bond) => <li key={bond.id} className="h-32 py-1 sm:h-24"><GraveSlot bond={bond} /></li>)}
      {more && (
        <li className="h-32 py-1 sm:h-24">
          <button type="button" onClick={onMore} disabled={!onMore} className="slot-empty grid h-full w-full place-items-center px-3 text-center text-white hover:border-white/60">
            and {graves.length - shown.length} more · open the Log
          </button>
        </li>
      )}
    </ol>
  );
}

/** A Nuzlocke's Home: your party, and beside it the memorial of every Pokémon that has fallen. The level cap, which both screens share, is between the titles. */
export function SoloPartyScreen({ onMore }: { onMore?: () => void }) {
  const { state, settings } = usePreview();
  const { mine } = partyRows(state.mons, state.bonds, settings.partyOrder);
  const fallen = state.bonds.filter((bond) => bond.fallen).length;
  return (
    <section data-popup-bounds aria-label="Your party and the memorial" className="party-screen parties space-y-2 p-2 sm:p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <h2 className="plate justify-self-start whitespace-nowrap"><Pokeball className="size-4" />Your party</h2>
        <div className="hidden justify-self-center sm:block"><LevelCapBadge /></div>
        <span className="sm:hidden" />
        <h2 className="plate justify-self-end whitespace-nowrap"><Icon name="grave" className="size-4" />Memorial{fallen ? <span className="ml-1 opacity-80">{fallen}</span> : null}</h2>
      </div>
      <div className="flex justify-center sm:hidden"><LevelCapBadge /></div>
      <div className="party-grid grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-8">
        <ol aria-label="Your party" className="party-column min-w-0">
          {mine.map((mon, row) => (
            <li key={mon?.key ?? `empty-${row}`} className="h-32 py-1 sm:h-24">
              {mon ? <Slot mon={mon} side="theirs" onPoint={() => undefined} lit={false} /> : <div className="slot-empty grid h-full place-items-center">Empty</div>}
            </li>
          ))}
        </ol>
        <MemorialRows onMore={onMore} />
      </div>
      <p className="party-hint on-color text-center">Point at a Pokémon for its summary.</p>
    </section>
  );
}

/** The memorial on its own, for the side of the Play page. */
export function MemorialRail({ onMore }: { onMore?: () => void }) {
  const { state } = usePreview();
  const fallen = state.bonds.filter((bond) => bond.fallen).length;
  return (
    <section aria-label="Memorial" className="party-screen parties space-y-2 p-2 sm:p-3">
      <h2 className="plate w-fit whitespace-nowrap"><Icon name="grave" className="size-4" />Memorial{fallen ? <span className="ml-1 opacity-80">{fallen}</span> : null}</h2>
      <MemorialRows onMore={onMore} />
    </section>
  );
}

export function PartyScreen() {
  const { state, settings, motion } = usePreview();
  // Links stay lined up unless the player chose the game's own order in Settings.
  const order: PartyOrder = settings.partyOrder;
  const [pointed, setPointed] = useState<string | null>(null);
  const { mine, theirs, lines } = partyRows(state.mons, state.bonds, order);
  const active = lines.find((line) => line.bondId === pointed);
  const activeBond = state.bonds.find((bond) => bond.id === pointed);

  const column = (side: Owner, rows: (Pokemon | null)[]) => (
    <ol aria-label={side === "mine" ? "Your party" : `${PARTNER}'s party`} className="party-column min-w-0">
      {rows.map((mon, row) => (
        <li key={mon?.key ?? `empty-${row}`} className="h-32 py-1 sm:h-24">
          {mon ? (
            <Slot mon={mon} side={side} onPoint={setPointed}
              lit={!!pointed && bondFor(state, mon.key)?.id === pointed} />
          ) : <div className="slot-empty grid h-full place-items-center ">Empty</div>}
        </li>
      ))}
    </ol>
  );

  /** Party members whose partner is waiting in the PC. */
  const waiting = (side: Owner, rows: (Pokemon | null)[]) => rows.flatMap((mon, row) => {
    const bond = mon && bondFor(state, mon.key);
    if (!bond || bond.fallen) return [];
    const partner = state.mons[side === "mine" ? bond.theirs : bond.mine];
    return partner.location === "party" ? [] : [{ row, partner, bondId: bond.id }];
  });
  const stubs = [
    ...waiting("mine", mine).map((w) => ({ ...w, side: "mine" as const })),
    ...waiting("theirs", theirs).map((w) => ({ ...w, side: "theirs" as const })),
  ];

  return (
    <section data-popup-bounds aria-label="Linked parties" className="party-screen parties space-y-2 p-2 sm:p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <h2 className="plate justify-self-start whitespace-nowrap"><Pokeball className="size-4" /><span className="sm:hidden">Yours</span><span className="hidden sm:inline">Your party</span></h2>
        <div className="hidden justify-self-center sm:block"><LevelCapBadge /></div>
        <span className="sm:hidden" />
        <h2 className="plate justify-self-end whitespace-nowrap">{PARTNER}<span className="-ml-1.5 hidden sm:inline">'s party</span><Pokeball className="size-4" /></h2>
      </div>
      <div className="flex justify-center sm:hidden"><LevelCapBadge /></div>

      <div className="party-grid grid grid-cols-[minmax(0,1fr)_1.75rem_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_13rem_minmax(0,1fr)]">
        {column("mine", mine)}
        <div className="relative">
          <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            {lines.map((line) => line.broken ? (
              <SnappedCable key={line.bondId} from={middle(line.mine)} to={middle(line.theirs)}
                faded={!!pointed && line.bondId !== pointed} />
            ) : (
              <Cable key={line.bondId} lit={line.bondId === pointed} faded={!!pointed && line.bondId !== pointed}
                path={`M0 ${middle(line.mine)} C50 ${middle(line.mine)} 50 ${middle(line.theirs)} 100 ${middle(line.theirs)}`} />
            ))}
            {stubs.map((stub) => (
              <g key={`${stub.side}-${stub.bondId}`} className="max-md:hidden">
                <Cable boxed lit={false} faded={!!pointed && pointed !== stub.bondId}
                  path={`M${stub.side === "mine" ? 0 : 100} ${middle(stub.row)} H${stub.side === "mine" ? 14 : 86}`} />
              </g>
            ))}
          </svg>
          {lines.flatMap((line) => ([["left", line.mine], ["right", line.theirs]] as const).map(([end, row]) => (
            <Plug key={`${line.bondId}-${end}`} end={end} top={middle(row)} lit={line.bondId === pointed} dead={line.broken} />
          )))}
          {stubs.map((stub) => (
            <Plug key={`plug-${stub.side}-${stub.bondId}`} end={stub.side === "mine" ? "left" : "right"}
              top={middle(stub.row)} lit={false} />
          ))}
          <Jolt on={motion && settings.rotomVisits} cables={lines.filter((line) => !line.broken).map((line) => ({ from: middle(line.mine), to: middle(line.theirs) }))} />
          {stubs.map((stub) => (
            <Boxed key={`${stub.side}-${stub.bondId}`} mon={stub.partner} row={stub.row}
              side={stub.side} />
          ))}
          {active && activeBond && (
            <PlaceTag place={activeBond.place} top={(middle(active.mine) + middle(active.theirs)) / 2} />
          )}
        </div>
        {column("theirs", theirs)}
      </div>
      <p className="party-hint on-color text-center">
        Point at a Pokémon for its summary. Select it to compare the linked pair.
      </p>
    </section>
  );
}
