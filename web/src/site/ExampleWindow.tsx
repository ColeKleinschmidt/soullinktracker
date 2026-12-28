// The example run on the start page: the app's own screen tabs (Home, Party, PC, Map, Trainers, Journal) in the app's own look, with a made-up Nuzlocke
// in them (exampleRun.ts). Nothing here talks to the server, and nothing in it can be changed: it is a picture of the app that can be clicked through.
import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { itemUrl } from "../lib/sprites";
import menuDs from "../preview/assets/menu-ds.png";
import { NavIcon } from "../preview/NavIcon";
import { Chip, HpMeter } from "../preview/parts";
import { HOME_TILE, TABS } from "../preview/PreviewApp";
import { TYPE_COLORS } from "../preview/typeColors";
import { AREAS, BOX, GAME_NAME, JOURNAL, LEADERS, LEVEL_CAP, type Member, NEXT, PARTY, picture, RULES, RUN_NAME } from "./exampleRun";

const WANTED = ["play", "party", "boxes", "map", "trainers", "journal"] as const;
type Screen = (typeof WANTED)[number];
const SCREENS = [HOME_TILE, ...TABS].filter(([id]) => (WANTED as readonly string[]).includes(id))
  .sort((a, b) => WANTED.indexOf(a[0] as Screen) - WANTED.indexOf(b[0] as Screen));

function TileIcon({ item }: { item: string }) {
  if (item === "pc" || item === "versus") return <NavIcon name={item} className="size-[22px]" />;
  if (item === "ds") return <img src={menuDs} alt="" className="sprite size-6" />;
  return <img src={itemUrl(item)} alt="" className="sprite size-8" />;
}

function Pane({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`panel overflow-hidden ${className}`}>
      <div className="nav-title px-3 py-1.5"><h3 className="text-xl">{title}</h3></div>
      <div className="p-3">{children}</div>
    </section>
  );
}

const Types = ({ types }: { types: string[] }) => (
  <span aria-label={types.join(" and ")} className="flex h-2 w-12 overflow-hidden rounded-sm border border-ink/40">
    {types.map((type) => <span key={type} className="flex-1" style={{ background: TYPE_COLORS[type] }} />)}
  </span>
);

const Face = ({ id, className = "size-14" }: { id: number; className?: string }) => (
  <img src={picture(id)} alt="" loading="lazy" decoding="async" className={`sprite ${className}`} />
);

function Card({ mon }: { mon: Member }) {
  return (
    <article className="panel flex items-center gap-2 p-2">
      <Face id={mon.id} className="size-16 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex items-baseline justify-between gap-2"><b className="truncate font-normal">{mon.nick}</b><span className="text-muted">Lv {mon.level}</span></p>
        <p className="flex items-center gap-2 text-muted"><Types types={mon.types} /><span className="truncate">{mon.species}</span></p>
        <div className="flex items-center gap-2"><HpMeter ratio={mon.hp / mon.max} className="flex-1" /><span className="tabular-nums text-muted">{mon.hp}/{mon.max}</span></div>
      </div>
    </article>
  );
}

function Party() {
  return (
    <div className="party-screen grid gap-3 p-3 sm:grid-cols-2">
      {PARTY.map((mon) => <Card key={mon.nick} mon={mon} />)}
      {[0, 1].map((slot) => <div key={slot} aria-hidden className="grid min-h-20 place-items-center rounded-xl border-2 border-dashed border-white/30 text-white/50">Empty</div>)}
    </div>
  );
}

function Pc() {
  const slots = Array.from({ length: 30 }, (_, index) => BOX[index] ?? null);
  return (
    <Pane title="PC · Box 1">
      <ul aria-label="Box 1" className="mx-auto grid max-w-[34rem] grid-cols-6 gap-1.5">
        {slots.map((mon, index) => (
          <li key={index} className="grid aspect-square place-items-center rounded-md border-2 border-line bg-raised">
            {mon && <span title={`${mon.nick}, ${mon.species} Lv ${mon.level}`}><Face id={mon.id} className="size-14" /><span className="sr-only">{mon.nick}, {mon.species}, level {mon.level}</span></span>}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-muted">{BOX.length} Pokémon in the PC, {PARTY.length} in the party.</p>
    </Pane>
  );
}

const STATUS = {
  caught: { label: "Caught here", chip: "bg-soul-soft text-soul" },
  missed: { label: "Missed", chip: "bg-bad-soft text-bad" },
} as const;

function MapScreen() {
  const [picked, setPicked] = useState(3);
  const area = AREAS[picked];
  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Pane title="Areas">
        <ul className="space-y-1.5">
          {AREAS.map((one, index) => (
            <li key={one.name}>
              <button type="button" aria-pressed={index === picked} onClick={() => setPicked(index)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg border-2 px-2 py-1 text-left ${index === picked ? "border-ink bg-warn-soft" : "border-line bg-white hover:border-ink"}`}>
                <span>{one.name}</span>
                <Chip className={STATUS[one.status].chip}>{STATUS[one.status].label}</Chip>
              </button>
            </li>
          ))}
        </ul>
      </Pane>
      <Pane title={area.name}>
        <p className="flex flex-wrap items-center gap-2">
          <Chip className={STATUS[area.status].chip}>{STATUS[area.status].label}</Chip>
          {area.caught ? <span className="flex items-center gap-1"><Face id={area.caught.id} className="size-10" />{area.caught.nick}, Lv {area.caught.level}</span>
            : <span className="text-muted">The wild Pokémon here got away.</span>}
        </p>
        <h4 className="mt-3 text-muted">Wild Pokémon in the grass</h4>
        <ul className="mt-1 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {area.wild.map((wild) => (
            <li key={wild.species} className="flex items-center gap-1 rounded-lg bg-raised px-1">
              <Face id={wild.id} className="size-10 shrink-0" />
              <span className="min-w-0"><span className="block truncate">{wild.species}</span><span className="block text-muted">Lv {wild.levels}</span></span>
            </li>
          ))}
        </ul>
      </Pane>
    </div>
  );
}

function Trainers() {
  return (
    <Pane title="Key trainers">
      <ul className="space-y-2">
        {LEADERS.map((leader) => {
          const next = leader === NEXT;
          return (
            <li key={leader.name} className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border-2 p-2 ${next ? "border-ink bg-warn-soft" : "border-line bg-white"}`}>
              <span className="flex min-w-40 items-center gap-2">
                <img src={itemUrl("Vs Recorder")} alt="" className="sprite size-9" />
                <span><b className="block font-normal">{leader.name}</b><span className="block text-muted">{leader.place}</span></span>
              </span>
              <span className="flex flex-1 flex-wrap items-center gap-x-3 max-sm:basis-full">
                {leader.team.map((mon) => (
                  <span key={mon.species} className="flex shrink-0 items-center whitespace-nowrap"><Face id={mon.id} className="size-10" /><span className="text-muted">Lv {mon.level}</span></span>
                ))}
              </span>
              {leader.beaten ? <Chip className="bg-soul-soft text-soul">Beaten</Chip>
                : next ? <Chip className="bg-ink text-white">Level cap {LEVEL_CAP}</Chip>
                : <Chip className="bg-raised text-muted">Not yet</Chip>}
            </li>
          );
        })}
      </ul>
    </Pane>
  );
}

function Journal() {
  return (
    <Pane title="Journal">
      <ol className="divide-y-2 divide-line">
        {JOURNAL.map((entry) => (
          <li key={entry.text} className="flex items-center gap-3 py-1.5">
            <img src={itemUrl(entry.icon)} alt="" className="sprite size-8 shrink-0" />
            <span className="flex-1">{entry.text}</span>
            <span className="shrink-0 text-muted max-sm:hidden">{entry.when}</span>
          </li>
        ))}
      </ol>
    </Pane>
  );
}

function Home() {
  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,2fr)]">
      <Pane title="Party">
        <ul className="space-y-1">
          {PARTY.map((mon) => (
            <li key={mon.nick} className="flex items-center gap-2"><Face id={mon.id} className="size-10 shrink-0" /><span className="flex-1 truncate">{mon.nick}</span><span className="text-muted">Lv {mon.level}</span></li>
          ))}
        </ul>
      </Pane>
      <Pane title={`${RUN_NAME} · ${GAME_NAME}`}>
        <div className="space-y-2" role="img" aria-label="The two screens of the game, drawn blank: the game plays here once you load your own copy.">
          {["Top screen", "Bottom screen"].map((name) => (
            <div key={name} className="grid aspect-[4/3] max-h-36 w-full max-sm:max-h-20 place-items-center rounded-md border-[3px] border-ink bg-[#10182c] text-white/50">{name}</div>
          ))}
        </div>
        <p className="mt-2 text-muted">Your game plays here, in the page.</p>
      </Pane>
      <div className="space-y-3">
        <Pane title="Level cap">
          <p className="text-3xl">{LEVEL_CAP}</p>
          <p className="text-muted">Next key trainer: {NEXT.name}</p>
          <p className="mt-1 flex">{NEXT.team.map((mon) => <Face key={mon.species} id={mon.id} className="size-10" />)}</p>
        </Pane>
        <Pane title="Rules">
          <ul>{RULES.map(([name, on]) => <li key={name} className="flex justify-between gap-2"><span>{name}</span><b className={`font-normal ${on ? "text-soul" : "text-muted"}`}>{on ? "On" : "Off"}</b></li>)}</ul>
        </Pane>
      </div>
    </div>
  );
}

const VIEWS: Record<Screen, () => ReactNode> = { play: Home, party: Party, boxes: Pc, map: MapScreen, trainers: Trainers, journal: Journal };

export function ExampleWindow({ onOpen }: { onOpen: () => void }) {
  const [screen, setScreen] = useState<Screen>("party");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const View = VIEWS[screen];
  const move = (event: KeyboardEvent, index: number) => {
    const to = event.key === "ArrowRight" ? (index + 1) % SCREENS.length : event.key === "ArrowLeft" ? (index + SCREENS.length - 1) % SCREENS.length
      : event.key === "Home" ? 0 : event.key === "End" ? SCREENS.length - 1 : -1;
    if (to < 0) return;
    event.preventDefault();
    setScreen(SCREENS[to][0] as Screen);
    tabs.current[to]?.focus();
  };
  return (
    <figure className="lp-window">
      <div className="lp-frame font-sans">
      <div role="tablist" aria-label="Screens of an example run" className="menu-bar lp-tabs">
        {SCREENS.map(([id, item, color, label], index) => (
          <button key={id} ref={(node) => { tabs.current[index] = node; }} type="button" role="tab" id={`lp-tab-${id}`} aria-controls="lp-screen"
            aria-selected={screen === id} aria-current={screen === id ? "page" : undefined} tabIndex={screen === id ? 0 : -1}
            onClick={() => setScreen(id as Screen)} onKeyDown={(event) => move(event, index)} style={{ "--tile": color } as CSSProperties}
            className="menu-tile flex min-w-0 flex-col items-center gap-0.5 px-1 pb-1.5 pt-0.5">
            <span className="grid size-8 place-items-center"><TileIcon item={item} /></span>
            <span className="whitespace-nowrap text-sm">{label}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" id="lp-screen" aria-labelledby={`lp-tab-${screen}`} tabIndex={0} className="lp-screen text-ink"><View /></div>
      </div>
      <figcaption className="lp-caption">
        <span>An example run: made up, and early in Pokémon Platinum.</span>
        <button type="button" onClick={onOpen}>Open the full example run</button>
      </figcaption>
    </figure>
  );
}
