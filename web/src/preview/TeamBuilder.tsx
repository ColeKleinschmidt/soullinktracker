// Build six linked pairs and see what that does to both teams: pick from a list,
// then read the defense and attack charts, one column for every type. Either team
// may repeat types; the type rule is only about which two Pokémon can be linked.
// In a Nuzlocke there are no pairs: the same page builds a team of six of your own Pokémon (each one a "duo" with itself), and shows one team.
import { useState, type ReactNode } from "react";
import type { Pokemon } from "../types";
import { balance, damageTaken, defence, offence, threats, type Duo } from "./battle";
import { PARTNER, ownerOf, type Owner } from "./data";
import { useTypeChart } from "./mapPack";
import { Icon } from "./icons";
import { NavIcon } from "./NavIcon";
import { Button, Choices, Gender, Heading, PetName, Pokeball, usePreview } from "./parts";
import { PetLink, Peek, PetSprite } from "./pokemon";
import { fuzzyIncludes } from "./fuzzy";
import { bondFor, isSolo, livingBonds, moodOf, partyBonds, type State } from "./store";
import { Type } from "./summary";

const TEAM_SIZE = 6;
const SIDES: Owner[] = ["mine", "theirs"];
const whose = (side: Owner) => (side === "mine" ? "Your" : `${PARTNER}'s`);

const asDuo = (state: State, bond: { id: string; mine: string; theirs: string }): Duo =>
  ({ id: bond.id, mine: state.mons[bond.mine], theirs: state.mons[bond.theirs] });

/** Your Pokémon that are still alive (in the party or the PC, not an egg), as a Nuzlocke's "duos". */
const aliveDuos = (state: State): Duo[] => Object.values(state.mons)
  .filter((mon) => ownerOf(mon.key) === "mine" && (mon.location === "party" || mon.location === "box") && !mon.is_egg && !bondFor(state, mon.key)?.fallen)
  .map((mon) => ({ id: mon.key, mine: mon, theirs: mon }));

/** The pairs already in the parties, whole pairs first (a Nuzlocke: the party, in its order). */
const startingTeam = (state: State) => isSolo(state)
  ? aliveDuos(state).filter((duo) => duo.mine.location === "party").sort((a, b) => (a.mine.slot ?? 9) - (b.mine.slot ?? 9)).slice(0, TEAM_SIZE).map((duo) => duo.id)
  : partyBonds(state)
    .sort((a, b) => Number(moodOf(state, a) !== "together") - Number(moodOf(state, b) !== "together"))
    .slice(0, TEAM_SIZE)
    .map((bond) => bond.id);

function Member({ mon }: { mon: Pokemon }) {
  const { motion } = usePreview();
  return (
    <div className="space-y-1">
      <Peek mon={mon}>
        <PetLink mon={mon} className="slot flex w-full flex-col items-center px-1 pb-1 pt-2">
          <PetSprite mon={mon} className="size-[4.5rem]" animate={motion} />
          <span className="flex w-full items-center justify-center gap-1"><PetName mon={mon} /><Gender mon={mon} /></span>
          <span className="text-[#b4c2dc]">Lv{mon.level}</span>
        </PetLink>
      </Peek>
      <p className="flex justify-center gap-1">{mon.types.map((type) => <Type key={type} type={type} />)}</p>
    </div>
  );
}

/** Six columns, one linked pair in each: yours above, your partner's below. */
function Lineup({ team, replacing, onSlot, onEmpty, solo }: {
  team: Duo[];
  /** A Nuzlocke: one Pokémon in each column. */
  solo: boolean;
  replacing: Duo | null;
  onSlot: (duo: Duo) => void;
  onEmpty: () => void;
}) {
  return (
    <ol aria-label="Chosen team" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      {Array.from({ length: TEAM_SIZE }, (_, i) => {
        const duo = team[i];
        if (!duo) {
          return (
            <li key={`empty-${i}`}>
              <button type="button" onClick={onEmpty}
                className="grid h-full min-h-60 w-full place-content-center justify-items-center gap-2 rounded-xl border-[3px] border-dashed border-white/70 bg-[#10203a33] text-white">
                <Icon name="plus" className="size-8" />{solo ? "Add a Pokémon" : "Add a pair"}
              </button>
            </li>
          );
        }
        return (
          <li key={duo.id} className="panel flex flex-col gap-1.5 p-2">
            <p className="flex items-center justify-between text-muted">
              <span>{solo ? `Pokémon ${i + 1}` : `Pair ${i + 1}`}</span>
              {!replacing && (
                <button type="button" aria-label={solo ? `Remove ${duo.mine.nickname}` : `Remove ${duo.mine.nickname} and ${duo.theirs.nickname}`}
                  onClick={() => onSlot(duo)}
                  className="grid size-6 place-items-center rounded-md border-2 border-ink bg-white text-ink hover:bg-bad-soft">
                  <Icon name="close" className="size-3.5" />
                </button>
              )}
            </p>
            <Member mon={duo.mine} />
            {!solo && (
              <>
                <span className="flex items-center gap-1 text-soul">
                  <span aria-hidden className="thread-flat flex-1" /><Icon name="link" /><span aria-hidden className="thread-flat flex-1" />
                </span>
                <Member mon={duo.theirs} />
              </>
            )}
            {replacing && (
              <Button variant="primary" onClick={() => onSlot(duo)}><Icon name="swap" />Replace</Button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Every pair not on the team, with a search and a type filter. */
function Picker({ bench, incoming, onPick, solo }: {
  bench: Duo[];
  solo: boolean;
  incoming: string | null;
  onPick: (duo: Duo) => void;
}) {
  const chart = useTypeChart(usePreview().state.game);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const query = search.trim().toLowerCase();
  // What was typed, exactly; if nothing has it, allowing for a typing slip.
  const pick = (loose: boolean) => bench.filter((duo) => {
    const both = solo ? [duo.mine] : [duo.mine, duo.theirs];
    return (!type || both.some((mon) => mon.types.includes(type)))
      && (!query || both.some((mon) => loose ? fuzzyIncludes(`${mon.nickname} ${mon.species}`.toLowerCase(), query)
        : `${mon.nickname} ${mon.species}`.toLowerCase().includes(query)));
  });
  const exact = pick(false);
  const shown = query && !exact.length ? pick(true) : exact;
  return (
    <section aria-label={solo ? "Available Pokémon" : "Available pairs"} className="panel overflow-hidden">
      <div className="title-bar flex-wrap justify-between">
        <h3>{solo ? "Available Pokémon" : "Available pairs"} · {bench.length}</h3>
        <span className="flex flex-wrap gap-2 text-ink [text-shadow:none]">
          <input id="pair-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or species" aria-label={solo ? "Search Pokémon" : "Search pairs"}
            className="w-full sm:w-64 rounded-md border-2 border-ink bg-white px-2 py-0.5" />
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Filter by type"
            className="border-ink! py-0.5! text-base!">
            <option value="">All types</option>
            {chart.types.map((one) => <option key={one}>{one}</option>)}
          </select>
        </span>
      </div>
      <ul className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((duo) => (
          <li key={duo.id}>
            {/* The whole card adds the pair; each picture opens that Pokémon's page. */}
            <div role="button" tabIndex={0} onClick={() => onPick(duo)} aria-pressed={incoming === duo.id}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onPick(duo); } }}
              className={`w-full cursor-pointer space-y-1 rounded-xl border-2 p-2 text-left ${incoming === duo.id ? "border-ink bg-warn-soft ring-2 ring-[#ff9f1c]/80" : "border-line bg-white hover:border-ink"}`}>
              {(solo ? [duo.mine] : [duo.mine, duo.theirs]).map((mon) => (
                <span key={mon.key} className="flex items-center gap-2">
                  <Peek mon={mon} className="shrink-0"><PetLink mon={mon} className="block"><PetSprite mon={mon} className="size-12" itemClass="size-5" /></PetLink></Peek>
                  <span className="min-w-0 flex-1 truncate">{mon.nickname} <span className="text-muted">Lv{mon.level}</span></span>
                  <span className="flex gap-1">{mon.types.map((t) => <Type key={t} type={t} />)}</span>
                </span>
              ))}
              <span className="block text-center text-soul">+ Add to team</span>
            </div>
          </li>
        ))}
        {!shown.length && <li className="text-muted">{bench.length ? (solo ? "No Pokémon matches." : "No pair matches.") : solo ? "Every Pokémon you have is on the team." : "Every living pair is on the team."}</li>}
      </ul>
    </section>
  );
}

/** One column per type, one row per team member. */
function Matrix({ title, hint, types, team, cell, totals }: {
  title: string;
  hint: string;
  types: string[];
  team: Pokemon[];
  cell: (mon: Pokemon, type: string) => ReactNode;
  totals: [label: string, value: (type: string) => number, tone: (type: string, value: number) => string][];
}) {
  return (
    <section aria-label={title} className="panel overflow-hidden">
      <div className="title-bar flex-wrap justify-between"><h3>{title}</h3><span>{hint}</span></div>
      <div className="overflow-x-auto p-2">
        <table className="w-full min-w-[56rem] table-fixed border-separate border-spacing-0.5 text-center">
          <thead>
            <tr>
              <th className="w-40"><span className="sr-only">Pokémon</span></th>
              {types.map((type) => (
                <th key={type} className="py-0.5"><Type type={type} className="h-auto w-full max-w-12" /></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {team.map((mon) => (
              <tr key={mon.key}>
                <th className="rounded bg-raised text-left">
                  <Peek mon={mon}>
                    <PetLink mon={mon} className="flex w-full items-center gap-1 text-left">
                      <PetSprite mon={mon} className="size-9" itemClass="size-4" />
                      <span className="truncate">{mon.nickname}</span>
                    </PetLink>
                  </Peek>
                </th>
                {types.map((type) => <td key={type} className="h-9 rounded bg-white">{cell(mon, type)}</td>)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            {totals.map(([label, value, tone]) => (
              <tr key={label}>
                <th className="rounded bg-ink px-2 py-1 text-left text-white">{label}</th>
                {types.map((type) => {
                  const count = value(type);
                  return <td key={type} className={`rounded py-1 tabular-nums ${tone(type, count)}`}>{count}</td>;
                })}
              </tr>
            ))}
          </tfoot>
        </table>
      </div>
    </section>
  );
}

const CELLS: Record<string, [label: string, style: string]> = {
  "4": ["4×", "bg-bad text-white"],
  "2": ["2×", "bg-[#f4a29b] text-[#4d0b0b]"],
  "0.5": ["½", "bg-[#b5e9df] text-[#064a42]"],
  "0.25": ["¼", "bg-[#66cdbd] text-[#04302a]"],
  "0": ["0", "bg-soul text-white"],
};

function Charts({ team, side }: { team: Pokemon[]; side: Owner }) {
  const chart = useTypeChart(usePreview().state.game);
  const defending = new Map(defence(team, chart).map((row) => [row.type, row]));
  const attacking = new Map(offence(team, chart).map((row) => [row.type, row]));
  const { physical, special } = balance(team);
  return (
    <div className="space-y-4">
      <Matrix title={`${whose(side)} defense`} hint="Damage taken from each attacking type" team={team} types={chart.types}
        cell={(mon, type) => {
          const damage = damageTaken(type, mon, chart);
          if (damage === 1) return null;
          const [label, style] = CELLS[String(damage)] ?? [`${damage}×`, ""];
          return <span title={`${mon.nickname} takes ${damage}× from ${type}`} className={`grid h-full place-items-center rounded ${style}`}>{label}</span>;
        }}
        totals={[
          ["Weak", (type) => defending.get(type)!.weak.length,
            (type, n) => defending.get(type)!.level === "danger" ? "bg-bad text-white" : n ? "bg-bad-soft" : "bg-raised text-muted"],
          ["Resist", (type) => defending.get(type)!.covered.length,
            (_, n) => n ? "bg-soul-soft text-soul" : "bg-raised text-muted"],
        ]} />
      <Matrix title={`${whose(side)} attack coverage`}
        hint={`${physical} physical and ${special} special attacks`} team={team} types={chart.types}
        cell={(mon, type) => {
          const hit = attacking.get(type)!.hitters.find((h) => h.mon.key === mon.key);
          return hit ? (
            <span title={`${mon.nickname}: ${hit.move} is super effective on ${type}`}
              className="grid h-full place-items-center rounded bg-soul text-white"><NavIcon name="tick" className="size-4" /></span>
          ) : null;
        }}
        totals={[["Can hit", (type) => attacking.get(type)!.hitters.length,
          (_, n) => n ? "bg-soul-soft text-soul" : "bg-bad text-white"]]} />
    </div>
  );
}

/** A heading inside a team's window. */
function Section({ icon, title, count, children }: {
  icon: "alert" | "team";
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <div>
      <h4 className="on-color flex items-center gap-2 bg-[#5b6f93] px-3 py-1">
        <Icon name={icon} />{title}<span className="ml-auto">{count}</span>
      </h4>
      <div className="p-2">{children}</div>
    </div>
  );
}

/** One player's team at a glance: who is on it and what to worry about. */
function TeamWindow({ team, side }: { team: Pokemon[]; side: Owner }) {
  const { motion } = usePreview();
  const chart = useTypeChart(usePreview().state.game);
  const dangers = threats(team, chart);
  const gaps = offence(team, chart).filter((row) => !row.hitters.length);
  return (
    <section aria-label={`${whose(side)} team`} className="panel flex flex-col overflow-hidden">
      <h3 className="title-bar text-3xl!"><Pokeball className="size-6" />{whose(side)} team</h3>
      <ul className="party-screen m-2 grid grid-cols-6 gap-1 p-2">
        {Array.from({ length: TEAM_SIZE }, (_, i) => (
          <li key={team[i]?.key ?? i} className="grid aspect-square place-items-center rounded-lg bg-white/15">
            {team[i] && <Peek mon={team[i]} className="w-full"><PetLink mon={team[i]} className="block w-full"><PetSprite mon={team[i]} className="aspect-square w-full" itemClass="size-[35%]" animate={motion} /></PetLink></Peek>}
          </li>
        ))}
      </ul>
      <Section icon="alert" title="Biggest threats" count={dangers.length}>
        {dangers.length ? (
          <table className="w-full">
            <thead>
              <tr className="text-left text-muted">
                <th>Type</th><th>Weak to it</th><th className="text-right">Resist</th>
              </tr>
            </thead>
            <tbody>
              {dangers.map((row) => (
                <tr key={row.type} className="border-t border-line">
                  <td className="w-24 py-1"><Type type={row.type} /></td>
                  <td>
                    <span className="flex flex-wrap items-center">
                      {row.weak.map((mon) => (
                        <Peek key={mon.key} mon={mon}><PetLink mon={mon} className="block"><PetSprite mon={mon} className="size-10" itemClass="size-4" /></PetLink></Peek>
                      ))}
                      {row.weak.some((mon) => damageTaken(row.type, mon, chart) >= 4) && <span className="ml-1 text-bad">4×</span>}
                    </span>
                  </td>
                  <td className={`text-right ${row.covered.length ? "text-soul" : "text-bad"}`}>{row.covered.length || "None"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="flex items-center gap-2 text-soul"><Icon name="check" className="size-4 text-good" />No serious shared weakness</p>}
      </Section>
      <Section icon="team" title="No super-effective move against" count={gaps.length}>
        {gaps.length ? (
          <ul className="flex flex-wrap gap-1.5">{gaps.map((row) => <li key={row.type}><Type type={row.type} /></li>)}</ul>
        ) : <p className="flex items-center gap-2 text-soul"><Icon name="check" className="size-4 text-good" />Every type is covered</p>}
      </Section>
    </section>
  );
}

export function TeamBuilder() {
  const { state } = usePreview();
  const [picked, setPicked] = useState<string[]>(() => startingTeam(state));
  const [side, setSide] = useState<Owner>("mine");
  const [incoming, setIncoming] = useState<string | null>(null);

  const solo = isSolo(state);
  const duos = solo ? aliveDuos(state) : livingBonds(state).map((bond) => asDuo(state, bond));
  // A pair that has since fallen or been unlinked drops out.
  const team = picked.flatMap((id) => duos.filter((duo) => duo.id === id));
  const bench = duos.filter((duo) => !team.some((t) => t.id === duo.id));
  const full = team.length >= TEAM_SIZE;
  const replacing = full ? bench.find((duo) => duo.id === incoming) ?? null : null;
  const set = (next: Duo[]) => { setPicked(next.map((duo) => duo.id)); setIncoming(null); };
  const onSlot = (duo: Duo) => set(replacing
    ? team.map((t) => t === duo ? replacing : t)
    : team.filter((t) => t !== duo));
  const onBench = (duo: Duo) => full
    ? setIncoming(incoming === duo.id ? null : duo.id) : set([...team, duo]);
  const members = (owner: Owner) => team.map((duo) => duo[owner]);

  return (
    <div className="space-y-4">
      <Heading title="Team Builder" />

      {replacing && (
        <p role="status" className="panel bg-warn-soft! p-2 text-center">
          {solo ? `Choose the Pokémon that ${replacing.mine.nickname} should replace.` : `Choose the pair that ${replacing.mine.nickname} and ${replacing.theirs.nickname} should replace.`}
        </p>
      )}
      <Lineup team={team} replacing={replacing} onSlot={onSlot} solo={solo}
        onEmpty={() => document.getElementById("pair-search")?.focus()} />

      <Picker bench={bench} incoming={incoming} onPick={onBench} solo={solo} />

      <div className={`grid gap-4 ${solo ? "" : "lg:grid-cols-2"}`}>
        {(solo ? SIDES.slice(0, 1) : SIDES).map((owner) => <TeamWindow key={owner} side={owner} team={members(owner)} />)}
      </div>

      {!solo && (
        <div className="flex justify-center">
          <Choices label="Whose charts" value={side} onChange={setSide}
            options={[["mine", "Your charts"], ["theirs", `${PARTNER}'s charts`]]} />
        </div>
      )}
      <Charts team={members(solo ? "mine" : side)} side={solo ? "mine" : side} />
    </div>
  );
}
