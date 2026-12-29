// The memorial, with the full story of every fallen pair (in a Nuzlocke, every fallen Pokémon), and the run's history.
import { useState } from "react";
import type { Pokemon } from "../types";
import { PARTNER, type Bond, type Owner } from "./data";
import { Icon } from "./icons";
import { Button, Choices, Gender, Heading, PetName, usePreview } from "./parts";
import { PetLink, Peek, PetSprite } from "./pokemon";
import { dateText, daysBetween, isSolo } from "./store";
import { Moves, StatStrip, Type } from "./summary";

const OTHER: Record<Owner, Owner> = { mine: "theirs", theirs: "mine" };
const whose = (owner: Owner) => (owner === "mine" ? "Your" : `${PARTNER}'s`);
const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

/** Who lost how many pairs, by whose Pokémon fainted first. */
function Scoreboard({ fallen }: { fallen: Bond[] }) {
  const lost = (owner: Owner) => fallen.filter((bond) => bond.fallen!.first === owner).length;
  const unknown = fallen.filter((bond) => !bond.fallen!.first).length;
  const side = (owner: Owner) => (
    <div className={`flex items-center gap-2 ${owner === "theirs" ? "flex-row-reverse text-right" : ""}`}>
      <p className="flex-1">
        <span className="block">{owner === "mine" ? "You" : PARTNER}</span>
        <span className="block text-muted">at fault</span>
      </p>
      <p className="rounded-lg bg-bad-soft px-3 py-0.5 text-3xl text-bad">{lost(owner)}</p>
    </div>
  );
  return (
    <section aria-label="Fault scoreboard" className="panel grid items-center gap-3 px-3 py-2 sm:grid-cols-[1fr_auto_1fr]">
      {side("mine")}
      <p className="flex items-center justify-center gap-2 text-muted sm:flex-col sm:gap-0">
        <span className="flex items-center gap-2 text-ink"><Icon name="grave" />{fallen.length} fallen</span>
        {unknown > 0 && <span>{unknown} unassigned</span>}
      </p>
      {side("theirs")}
    </section>
  );
}

/** One half as it was when the pair fell. */
function Fallen({ mon, owner, first }: { mon: Pokemon; owner: Owner; first: Owner | null }) {
  return (
    <div className={`min-w-0 space-y-1.5 rounded-xl border-2 p-2 ${first === owner ? "border-bad bg-bad-soft/60" : "border-line bg-white"}`}>
      <div className="flex items-center gap-2">
        <PetLink mon={mon} className="block grayscale"><PetSprite mon={mon} className="size-14" itemClass="size-5" /></PetLink>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5"><PetName mon={mon} /><Gender mon={mon} /></p>
          <p className="truncate text-muted">{whose(owner)} {mon.species} · Lv {mon.level}</p>
          <p className="flex flex-wrap gap-1">{mon.types.map((type) => <Type key={type} type={type} className="h-4 w-12" />)}</p>
        </div>
      </div>
      {first && (
        <p className={`rounded-md text-center ${first === owner ? "on-color bg-bad" : "bg-raised text-muted"}`}>
          {first === owner ? "Fainted first" : "Followed through the link"}
        </p>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
        {[
          ["Ability", mon.ability],
          ["Nature", mon.nature],
          ["Item", mon.held_item ?? "None"],
          ["Friendship", mon.friendship ?? "—"],
          ["Met", `${mon.met_location}, Lv ${mon.met_level}`],
        ].map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-words text-right leading-tight">{value}</dd>
          </div>
        ))}
      </dl>
      <StatStrip mon={mon} />
      <Moves mon={mon} />
    </div>
  );
}

function Memorial({ bond }: { bond: Bond }) {
  const { dispatch, openBond } = usePreview();
  const [expanded, setExpanded] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const fall = bond.fallen!;
  const { mine, theirs } = fall.mons;
  const first = fall.first;
  const lived = daysBetween(bond.linkedAt, fall.at);
  return (
    <article aria-label={`${mine.nickname} and ${theirs.nickname}`} className="panel overflow-hidden">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className="flex w-full flex-wrap items-center gap-3 bg-[linear-gradient(#3b4158,#232839)] px-3 py-1.5 text-left text-white">
        <Icon name="grave" className="size-6" />
        <span className="flex grayscale">
          <PetSprite mon={mine} className="size-11" itemClass="size-4" />
          <PetSprite mon={theirs} className="size-11" itemClass="size-4" />
        </span>
        <span className="on-color min-w-48 flex-1">
          <span className="block">{mine.nickname} & {theirs.nickname}</span>
          <span className="block text-[#c9d2e8]">{fall.date} · lived {days(lived)}</span>
        </span>
        <span className={`rounded-md border-2 border-[#10182c] px-2 [text-shadow:none] ${first ? "bg-bad text-white" : "bg-[#ffeeb3] text-ink"}`}>
          {first ? `${whose(first)} fault` : "Fault unknown"}
        </span>
        <Icon name="right" className={`size-5 ${expanded ? "rotate-90" : ""}`} />
      </button>
      {expanded && (
        <div className="space-y-2 p-3">
          <p className="message-box px-3 py-2">
            {first
              ? `${fall.mons[first].nickname} fainted first. ${fall.mons[OTHER[first]].nickname} was lost through the soul link.`
              : "Both were down when the tracker saw it. Choose who fainted first."}
          </p>
          <p className="text-muted">Linked {dateText(new Date(bond.linkedAt))} · {bond.place}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Fallen mon={mine} owner="mine" first={first} />
            <Fallen mon={theirs} owner="theirs" first={first} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-muted">Fainted first:</span>
              {(["mine", "theirs"] as const).map((owner) => (
                <Button key={owner} aria-pressed={first === owner} className={`py-0! ${first === owner ? "bg-bad-soft!" : ""}`}
                  onClick={() => dispatch({ type: "blame", id: bond.id, first: owner })}>
                  {fall.mons[owner].nickname}
                </Button>
              ))}
            </span>
            <span className="flex flex-wrap items-center gap-2">
              {undoing ? (
                <>
                  <span className="text-bad">Bring this pair back?</span>
                  <Button variant="primary" className="py-0!" onClick={() => dispatch({ type: "revive", id: bond.id })}>Yes, restore</Button>
                  <Button className="py-0!" onClick={() => setUndoing(false)}>Keep</Button>
                </>
              ) : <Button className="py-0!" onClick={() => setUndoing(true)}>Didn't count…</Button>}
              <Button className="py-0!" onClick={() => openBond(bond.id)}>Open pair</Button>
            </span>
          </div>
        </div>
      )}
    </article>
  );
}

function History() {
  const { state } = usePreview();
  const dates = [...new Set(state.moments.map((moment) => moment.day))];
  return (
    <div className="space-y-3">
      {dates.map((day) => (
        <section key={day} className="space-y-1.5">
          <h3 className="plate">{day}</h3>
          <ol className="panel divide-y divide-line">
            {state.moments.filter((moment) => moment.day === day).map((moment) => (
              <li key={moment.id} className="flex items-center gap-3 px-3 py-1.5">
                <Icon name={moment.icon} className="size-4 text-accent" />
                <p className="min-w-0 flex-1">{moment.text}</p>
                <p className="whitespace-nowrap text-muted">{moment.when.split(", ").pop()}</p>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {!dates.length && <p className="panel p-4 text-center text-muted">Nothing has happened yet.</p>}
    </div>
  );
}

/** One Pokémon of a Nuzlocke that fell: the day, where it was met, and what it was when it fell. */
function SoloMemorial({ bond }: { bond: Bond }) {
  const { dispatch, openSpecies } = usePreview();
  const [expanded, setExpanded] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const fall = bond.fallen!;
  const mon = fall.mons.mine;
  return (
    <article aria-label={mon.nickname} className="panel overflow-hidden">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className="flex w-full flex-wrap items-center gap-3 bg-[linear-gradient(#3b4158,#232839)] px-3 py-1.5 text-left text-white">
        <Icon name="grave" className="size-6" />
        <span className="flex grayscale"><PetSprite mon={mon} className="size-11" itemClass="size-4" /></span>
        <span className="on-color min-w-48 flex-1">
          <span className="block">{mon.nickname}</span>
          <span className="block text-[#c9d2e8]">{fall.date} · {mon.species} Lv {mon.level} · met at {mon.met_location}</span>
        </span>
        <Icon name="right" className={`size-5 ${expanded ? "rotate-90" : ""}`} />
      </button>
      {expanded && (
        <div className="space-y-2 p-3">
          <div className="max-w-md"><Fallen mon={mon} owner="mine" first={null} /></div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {undoing ? (
              <>
                <span className="text-bad">Bring {mon.nickname} back?</span>
                <Button variant="primary" className="py-0!" onClick={() => dispatch({ type: "revive", id: bond.id })}>Yes, restore</Button>
                <Button className="py-0!" onClick={() => setUndoing(false)}>Keep</Button>
              </>
            ) : <Button className="py-0!" onClick={() => setUndoing(true)}>Didn't count…</Button>}
            <Button className="py-0!" onClick={() => openSpecies({ species: mon.species_id, mon })}>Open</Button>
          </div>
        </div>
      )}
    </article>
  );
}

/** A Nuzlocke's Log: how many are alive and how many have fallen, every Pokémon that fell, the roll of the fallen, and the history. */
function SoloJournal() {
  const { state } = usePreview();
  const [view, setView] = useState<"memorial" | "history">("memorial");
  const fallen = state.bonds.filter((bond) => bond.fallen).sort((a, b) => Date.parse(b.fallen!.at) - Date.parse(a.fallen!.at));
  const lost = new Set(fallen.map((bond) => bond.mine));
  const alive = Object.values(state.mons).filter((mon) => mon.key.startsWith("mine:") && (mon.location === "party" || mon.location === "box") && !mon.is_egg && !lost.has(mon.key)).length;
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <Heading title="Journal">
        <Choices label="Journal pages" value={view} onChange={setView}
          options={[["memorial", `Memorial (${fallen.length})`], ["history", "History"]]} />
      </Heading>
      {view === "history" ? <History /> : (
        <>
          <section aria-label="Alive and fallen" className="panel grid grid-cols-2 items-center gap-3 px-3 py-2">
            <p className="flex items-center gap-2"><span className="rounded-lg bg-soul-soft px-3 py-0.5 text-3xl text-soul">{alive}</span><span className="text-muted">alive</span></p>
            <p className="flex items-center justify-end gap-2"><span className="text-muted">fallen</span><span className="rounded-lg bg-bad-soft px-3 py-0.5 text-3xl text-bad">{fallen.length}</span></p>
          </section>
          {fallen.map((bond) => <SoloMemorial key={bond.id} bond={bond} />)}
          {!fallen.length && <p className="panel p-4 text-center text-muted">No one has fallen.</p>}
          {fallen.length > 0 && (
            <section aria-label="Roll of the fallen" className="panel overflow-hidden">
              <h3 className="title-bar"><Icon name="grave" />Roll of the fallen</h3>
              <ul className="flex flex-wrap justify-center gap-2 p-3">
                {fallen.map((bond) => bond.fallen!.mons.mine).map((mon) => (
                  <li key={mon.key} className="grid w-24 justify-items-center rounded-t-[2rem] border-2 border-[#5d6580] bg-[linear-gradient(#e3e7f1,#b7bfd4)] px-1 pb-1 pt-2">
                    <Peek mon={mon}><PetLink mon={mon} className="block grayscale"><PetSprite mon={mon} className="size-11" itemClass="size-4" /></PetLink></Peek>
                    <span className="max-w-full truncate">{mon.nickname}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

export function Journal() {
  const { state } = usePreview();
  return isSolo(state) ? <SoloJournal /> : <PairJournal />;
}

function PairJournal() {
  const { state } = usePreview();
  const [view, setView] = useState<"memorial" | "history">("memorial");
  const [blame, setBlame] = useState<"all" | Owner>("all");
  const fallen = state.bonds.filter((bond) => bond.fallen)
    .sort((a, b) => Date.parse(b.fallen!.at) - Date.parse(a.fallen!.at));
  const shown = fallen.filter((bond) => blame === "all" || bond.fallen!.first === blame);
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <Heading title="Journal">
        <Choices label="Journal pages" value={view} onChange={setView}
          options={[["memorial", `Memorial (${fallen.length})`], ["history", "History"]]} />
      </Heading>
      {view === "history" ? <History /> : (
        <>
          <Scoreboard fallen={fallen} />
          <Choices label="Whose fault" value={blame} onChange={setBlame}
            options={[["all", "All"], ["mine", "Your fault"], ["theirs", `${PARTNER}'s fault`]]} />
          {shown.map((bond) => <Memorial key={bond.id} bond={bond} />)}
          {!shown.length && (
            <p className="panel p-4 text-center text-muted">{fallen.length ? "None here." : "No one has fallen."}</p>
          )}
          {shown.length > 0 && (
            <section aria-label="Roll of the fallen" className="panel overflow-hidden">
              <h3 className="title-bar"><Icon name="grave" />Roll of the fallen</h3>
              <ul className="flex flex-wrap justify-center gap-2 p-3">
                {shown.flatMap((bond) => [bond.fallen!.mons.mine, bond.fallen!.mons.theirs]).map((mon) => (
                  <li key={mon.key} className="grid w-24 justify-items-center rounded-t-[2rem] border-2 border-[#5d6580] bg-[linear-gradient(#e3e7f1,#b7bfd4)] px-1 pb-1 pt-2">
                    <Peek mon={mon}><PetLink mon={mon} className="block grayscale"><PetSprite mon={mon} className="size-11" itemClass="size-4" /></PetLink></Peek>
                    <span className="max-w-full truncate">{mon.nickname}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
