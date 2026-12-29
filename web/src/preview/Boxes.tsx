// Both PCs with a panel between them for the Pokémon being looked at. The screen
// fills the window exactly: nothing scrolls, pops up or moves.
import {
  memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode,
} from "react";
import { ItemIcon } from "../components/PokemonVisuals";
import { STATS } from "../lib/pokemon";
import { TYPE_COLORS } from "./typeColors";
import { animatedUrl, itemUrl, spriteUrl } from "../lib/sprites";
import type { Pokemon } from "../types";
import { PARTNER, ownerOf, type Owner } from "./data";
import { MetPlate } from "./AreaPlate";
import { Confirm } from "./Confirm";
import { appWidth } from "./emu";
import { headerHeight } from "./Fit";
import { gameProfile } from "./games";
import { Icon } from "./icons";
import { NavIcon } from "./NavIcon";
import { Button, Gender, Health, MOODS, PetName, PixelArrow, Pokeball, placeText, usePreview } from "./parts";
import { Peek, PetSprite } from "./pokemon";
import { bondFor, isSolo, moodOf } from "./store";
import { Moves, Type } from "./summary";

// The least room the layout needs, and how much of the window it fills. Windows
// too small for that shrink all of it.
const MIN_WIDTH = 1240;
/** A Nuzlocke has one PC and the panel, so the layout needs less width. */
const MIN_WIDTH_SOLO = 860;
const MIN_HEIGHT = 660;
const SHARE = 0.82;
// The middle panel waits a quarter as long as a pop-up, so crossing Pokémon on the
// way somewhere doesn't change it. With pop-ups off it waits this long instead.
const FALLBACK_REST_MS = 175;
// Below this window width the parts stack and scroll instead.
const SMALLEST = 900;

function measureStage(minWidth: number) {
  const space = {
    width: appWidth() - 24,
    height: window.innerHeight - headerHeight() - 28,
  };
  const scale = Math.min(1, (space.width * SHARE) / minWidth, (space.height * SHARE) / MIN_HEIGHT);
  return {
    wide: appWidth() >= SMALLEST, scale, space,
    width: (space.width * SHARE) / scale, height: (space.height * SHARE) / scale,
  };
}

function useStage(minWidth: number) {
  const [stage, setStage] = useState(() => measureStage(minWidth));
  useLayoutEffect(() => {
    const update = () => setStage(measureStage(minWidth));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [minWidth]);
  return stage;
}

const Cell = memo(function Cell({ mon, lit, locked, onPoint, onPick, onLock }: {
  mon?: Pokemon;
  lit: boolean;
  /** Whether the middle panel is locked on a pair. */
  locked: boolean;
  onPoint: (key: string | null) => void;
  onPick: (key: string) => void;
  onLock: (key: string) => void;
}) {
  const { state, motion, settings } = usePreview();
  // Whatever is under the mouse moves, even while the panel is locked elsewhere.
  const [over, setOver] = useState(false);
  if (!mon) return <span aria-hidden className="min-h-12 rounded-lg bg-white/15" />;
  const bond = bondFor(state, mon.key);
  const down = !!bond?.fallen;
  const solo = isSolo(state);
  return (
    // Only colors and rings change on hover, so a cell never moves under the mouse.
    <Peek small mon={mon} className="flex! min-h-12 *:flex-1"
      off={settings.pcPreviewWhen === "locked" && !locked}>
    <button type="button" aria-label={`${mon.nickname}, ${placeText(mon)}${down ? ", KO" : ""}`}
      onClick={() => onPick(mon.key)}
      onMouseEnter={() => { setOver(true); onPoint(mon.key); }}
      onMouseLeave={() => { setOver(false); onPoint(null); }}
      onFocus={(event) => event.target.matches(":focus-visible") && onPoint(mon.key)}
      onContextMenu={(event) => { event.preventDefault(); onLock(mon.key); }}
      className={`pc-cell relative min-h-12 min-w-0 overflow-hidden rounded-lg ${locked ? "hover:outline-2 hover:outline-white/80" : ""} ${down ? "bg-[#d9b4b4]" : "bg-white/85"} ${lit ? "bg-white! ring-2 ring-[#ff9f1c]/80" : ""}`}>
      <span aria-hidden className="absolute inset-x-0 bottom-0 flex h-1.5">
        {mon.types.map((type) => <span key={type} className="flex-1" style={{ background: TYPE_COLORS[type] }} />)}
      </span>
      <span className="absolute inset-0 grid place-items-center [container-type:size]">
        <PetSprite mon={mon} className={`size-[96cqmin] ${down ? "opacity-70 grayscale" : ""}`} itemClass="size-[30%]"
          animate={motion && (lit || over) && !down} />
      </span>
      {down ? (
        <span aria-hidden className="pc-chip pc-chip-ko left-0.5">KO</span>
      ) : bond && (
        <span aria-hidden className="pc-chip pc-chip-linked left-0.5"><NavIcon name="link" className="w-[14px]" /></span>
      )}
      {down && !solo && <span aria-hidden className="pc-chip pc-chip-broken right-0.5"><NavIcon name="unlink" className="w-[14px]" /></span>}
    </button>
    </Peek>
  );
});

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="flex min-w-0 items-center justify-between gap-1">
      <span className="shrink-0 text-muted">{label}</span>
      <span className="flex min-w-0 items-center gap-1 truncate">{children}</span>
    </p>
  );
}

/** Everything about one Pokémon. Its picture takes whatever height is spare. */
function Profile({ mon, focused, onOpen }: { mon: Pokemon; focused: boolean; onOpen: () => void }) {
  const { motion, settings: { showIvs, showEvs, showFriendship } } = usePreview();
  const tone = (key: string) =>
    key === mon.nature_raises ? "stat-up" : key === mon.nature_lowers ? "stat-down" : "";
  return (
    <div role="button" tabIndex={0} aria-label={`${mon.nickname}, open details`} onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(); }
      }}
      className={`flex min-h-0 min-w-0 cursor-pointer flex-col gap-1 overflow-hidden rounded-xl border-[3px] p-2 [&:hover:not(:has(.move-card:hover))]:border-ink [&:hover:not(:has(.move-card:hover))]:bg-white ${focused ? "border-[#ff9f1c] bg-white" : "border-line bg-white/70"}`}>
      <div className="relative min-h-14 flex-1 [container-type:size]">
        <span className="absolute inset-0 grid place-items-center">
          <PetSprite mon={mon} className="size-[min(100cqmin,12rem)]" itemClass="size-[28%]" animate={motion} />
        </span>
      </div>
      <div className="space-y-0.5 text-center">
        <p className="flex items-center justify-center gap-1.5"><PetName mon={mon} /><Gender mon={mon} /></p>
        <p className="truncate text-muted">{mon.species} Lv{mon.level}</p>
        <p className="flex justify-center gap-1">{mon.types.map((type) => <Type key={type} type={type} />)}</p>
      </div>
      <Health mon={mon} />
      <p className="truncate rounded bg-raised px-1 text-center" title="Ability">{mon.ability}</p>
      <p className="flex items-center justify-center gap-1 rounded bg-raised px-1" title="Held item">
        {mon.held_item ? <><ItemIcon name={mon.held_item} className="size-[22px] shrink-0" held /><span className="min-w-0 text-center leading-tight">{mon.held_item}</span></>
          : <span className="text-muted">No item</span>}
      </p>
      <Line label="Nature">{mon.nature}</Line>
      {mon.friendship != null && showFriendship && <Line label="Friendship">{mon.friendship}</Line>}
      {mon.ivs && mon.evs && (showIvs || showEvs) && (
        <table className="w-full table-fixed border-y-2 border-line">
          <thead>
            <tr className="text-muted">
              <th><span className="sr-only">Stat</span></th>
              {showIvs && <th className="w-10 text-right">IV</th>}
              {showEvs && <th className="w-12 text-right">EV</th>}
            </tr>
          </thead>
          <tbody>
            {STATS.map(([key, label]) => (
              <tr key={key} className="leading-5">
                <th className={`whitespace-nowrap text-left ${tone(key)}`}>{label}</th>
                {showIvs && <td className="text-right tabular-nums">{mon.ivs![key]}</td>}
                {showEvs && <td className="text-right tabular-nums">{mon.evs![key]}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="[&_ul]:grid-cols-1 [&_ul]:gap-0.5 [&_li]:leading-6"><Moves mon={mon} /></div>
      <p className="truncate text-center text-muted">{mon.met_location}, Lv {mon.met_level}</p>
    </div>
  );
}

function LockButton({ locked, onClick, what = "pair" }: { locked: boolean; onClick: () => void; what?: string }) {
  const label = locked ? "Unlock the middle panel" : `Lock this ${what} in the middle panel`;
  return (
    <Button aria-label={label} title={`${label} (or right-click a Pokémon)`} aria-pressed={locked}
      onClick={onClick} className={`px-2! py-1! ${locked ? "bg-[#ffd23f]!" : ""}`}>
      <Icon name={locked ? "lock" : "unlock"} className="size-5" />
    </Button>
  );
}

/** A Nuzlocke's middle panel: the one Pokémon being looked at, with where it was met and whether it is alive. */
function SoloInspector({ active, locked, onLock }: { active: string | null; locked: boolean; onLock: (key: string) => void }) {
  const { state, openArea, openSpecies } = usePreview();
  const mon = active ? state.mons[active] : undefined;
  if (!mon) {
    return <section className="panel grid h-full place-items-center p-4 text-center text-muted">Point at a Pokémon to see it.</section>;
  }
  const fallen = !!bondFor(state, mon.key)?.fallen;
  return (
    <section aria-live="polite" className="panel flex h-full min-h-0 flex-col gap-1.5 p-2">
      <div className="grid h-10 shrink-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2">
        <span title={fallen ? "Fallen" : "Alive"} className={`grid size-9 place-items-center justify-self-start rounded-lg border-2 border-ink ${fallen ? MOODS.fallen.chip : "bg-soul-soft text-soul"}`}>
          <Icon name={fallen ? "grave" : "check"} className="size-5" />
          <span className="sr-only">{fallen ? "Fallen" : "Alive"}</span>
        </span>
        <span className="flex min-w-0 items-center justify-center">
          <MetPlate name={mon.met_location} onOpen={() => openArea(mon.met_location)} species={[mon.species_id]} />
        </span>
        <span className="justify-self-end"><LockButton what="Pokémon" locked={locked} onClick={() => onLock(mon.key)} /></span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1">
        <Profile mon={mon} focused={false} onOpen={() => openSpecies({ species: mon.species_id, mon })} />
      </div>
    </section>
  );
}

/** The middle panel: your half on the left, your partner's on the right. */
function Inspector({ active, locked, onLock }: {
  active: string | null;
  locked: boolean;
  onLock: (key: string) => void;
}) {
  const { state, dispatch, openBond, openLinker, openArea, openSpecies } = usePreview();
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => setAsking(null), [active]);
  const mon = active ? state.mons[active] : undefined;
  if (!mon) {
    return (
      <section className="panel grid h-full place-items-center p-4 text-center text-muted">
        Point at a Pokémon to see it and its partner.
      </section>
    );
  }
  const bond = bondFor(state, mon.key);
  const mood = bond && moodOf(state, bond);
  // Where the pair, or the lone Pokemon, was caught: one place or two.
  const places = [...new Set((bond ? [state.mons[bond.mine], state.mons[bond.theirs]] : [mon]).map((one) => one.met_location))];
  const halves = bond ? [state.mons[bond.mine], state.mons[bond.theirs]]
    : ownerOf(mon.key) === "mine" ? [mon, undefined] : [undefined, mon];
  return (
    <section aria-live="polite" className="panel flex h-full min-h-0 flex-col gap-1.5 p-2">
      {/* The two sides are equally wide, so the places sit centered over the pair. */}
      <div className="grid h-10 shrink-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2">
        <span title={bond ? MOODS[mood!].label : "Not linked"}
          className={`grid size-9 place-items-center justify-self-start rounded-lg border-2 border-ink ${bond ? MOODS[mood!].chip : "bg-warn-soft text-warn"}`}>
          <Icon name={!bond ? "alert" : mood === "fallen" ? "grave" : mood === "apart" ? "alert" : "link"} className="size-5" />
          <span className="sr-only">{bond ? MOODS[mood!].label : "Not linked"}</span>
        </span>
        <span className="flex min-w-0 items-center justify-center gap-1.5">
          {places.map((place) => (
            <MetPlate key={place} name={place} small={places.length > 1} onOpen={() => openArea(place, bond?.id)}
              species={(bond ? [state.mons[bond.mine], state.mons[bond.theirs]] : [mon]).filter((one) => one.met_location === place).map((one) => one.species_id)} />
          ))}
        </span>
        <span className="justify-self-end"><LockButton locked={locked} onClick={() => onLock(mon.key)} /></span>
      </div>
      <div className="relative grid min-h-0 flex-1 grid-cols-2 grid-rows-1 gap-1.5">
        {!bond ? (
          // Not linked yet: the broken badge chooses a partner.
          <button type="button" aria-label="Choose a partner" title="Choose a partner" onClick={() => openLinker(mon.key)}
            className="pair-joint pair-joint-broken pair-joint-mend">
            <NavIcon name="unlink" className="w-5" />
          </button>
        ) : bond.fallen ? (
          <span aria-hidden className="pair-joint pair-joint-broken"><NavIcon name="unlink" className="w-5" /></span>
        ) : (
          <>
            <button type="button" data-confirm-toggle aria-label="Unlink pair" title="Unlink pair"
              aria-expanded={asking === bond.id} onClick={() => setAsking(asking === bond.id ? null : bond.id)}
              className="pair-joint pair-joint-button">
              <NavIcon name="link" className="pair-joint-linked w-5" />
              {/* Pointing at it shows what a click will do. */}
              <NavIcon name="unlink" className="pair-joint-unlink w-5" />
            </button>
            {asking === bond.id && (
              <span className="pair-joint-pop">
                <Confirm side="above" action="Unlink" onCancel={() => setAsking(null)}
                  onConfirm={() => { setAsking(null); dispatch({ type: "unlink", id: bond.id }); }} />
              </span>
            )}
          </>
        )}
        {halves.map((half, i) => half
          ? <Profile key={i} mon={half} focused={half.key === mon.key}
              onOpen={() => bond ? openBond(bond.id) : openSpecies({ species: half.species_id, mon: half })} />
          : (
            <div key={i} className="grid place-content-center justify-items-center gap-3 rounded-xl border-[3px] border-dashed border-line p-3 text-center text-muted">
              No partner yet
              <Button variant="primary" onClick={() => openLinker(mon.key)}><Icon name="link" />Link…</Button>
            </div>
          ))}
      </div>
    </section>
  );
}

export function Boxes() {
  const { state, openBond, openSpecies, settings } = usePreview();
  const { boxes: boxCount, slots } = gameProfile(state.game).pc;
  const [shown, setShown] = useState<string | null>(null);
  const [locked, setLocked] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<Record<Owner, number>>({ mine: 1, theirs: 1 });
  const solo = isSolo(state);
  const stage = useStage(solo ? MIN_WIDTH_SOLO : MIN_WIDTH);

  // Every picture is fetched up front, so pointing never waits on one.
  useEffect(() => {
    for (const mon of Object.values(state.mons)) {
      const urls = [spriteUrl(mon), animatedUrl(mon), mon.held_item && itemUrl(mon.held_item)];
      for (const url of urls) if (url) new Image().src = url;
    }
  }, [state.mons]);

  // With nothing looked at yet, the panel shows your first party Pokémon.
  const first = Object.values(state.mons)
    .find((mon) => ownerOf(mon.key) === "mine" && mon.location === "party" && mon.slot === 1)?.key ?? null;
  const held = locked && state.mons[locked] ? locked : null;
  const active = held ?? [shown, first].find((key) => key && state.mons[key]) ?? null;
  const bond = active ? bondFor(state, active) : undefined;
  const lit = new Set(bond ? [bond.mine, bond.theirs] : active ? [active] : []);

  // What the cells call. They stay the same functions so the cells can skip
  // redrawing, and read the latest state from here.
  const latest = useRef({ state, held, pointed: null as string | null });
  latest.current.state = state;
  latest.current.held = held;

  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settle.current), []);
  const restMs = settings.popupMs ? settings.popupMs / 4 : FALLBACK_REST_MS;
  /** Shows a Pokémon once the mouse has rested on it briefly. */
  const point = useCallback((key: string | null) => {
    latest.current.pointed = key;
    clearTimeout(settle.current);
    if (key) settle.current = setTimeout(() => setShown(key), restMs);
  }, [restMs]);
  /** Locks the panel on a Pokémon's pair, or unlocks it if already on that pair. */
  const lock = useCallback((key: string) => {
    const { state: now, held: current } = latest.current;
    const link = bondFor(now, key);
    const same = current !== null && (current === key || (!!link && bondFor(now, current)?.id === link.id));
    setShown(key);
    setLocked(same ? null : key);
  }, []);
  /** Opens the pair, and turns the other PC to where the partner is. */
  const pick = useCallback((key: string) => {
    setShown(key);
    const now = latest.current.state;
    const link = isSolo(now) ? undefined : bondFor(now, key);
    if (!link) return openSpecies({ species: now.mons[key].species_id, mon: now.mons[key] });
    const other = now.mons[link.mine === key ? link.theirs : link.mine];
    if (other.box !== null) setBoxes((all) => ({ ...all, [ownerOf(other.key)]: other.box! }));
    openBond(link.id);
  }, [openBond, openSpecies]);
  // L locks whatever the mouse is on.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = latest.current.pointed ?? latest.current.held;
      if (event.key.toLowerCase() === "l" && key && !document.querySelector("dialog[open]")) lock(key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lock]);

  const pc = (owner: Owner) => {
    const mons = Object.values(state.mons).filter((mon) => ownerOf(mon.key) === owner);
    const box = boxes[owner];
    const cell = (mon: Pokemon | undefined, index: number) => (
      <Cell key={mon?.key ?? `empty-${index}`} mon={mon} onPoint={point} onPick={pick} onLock={lock}
        lit={!!mon && lit.has(mon.key)} locked={!!held} />
    );
    const show = (step: number) =>
      setBoxes({ ...boxes, [owner]: ((box - 1 + step + boxCount) % boxCount) + 1 });
    const title = owner === "mine" ? "Your PC" : `${PARTNER}'s PC`;
    // Pokémon given to the other player in a trade are in neither the party nor a box: they are shown here, with where they went, until they come back.
    const traded = mons.filter((mon) => mon.location === "traded");
    return (
      <section aria-label={title} className="panel flex min-h-0 min-w-0 flex-col overflow-hidden">
        <h2 className="title-bar"><Pokeball className="size-5" />{title}</h2>
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          <div className="party-screen flex min-h-0 flex-[1.3] flex-col gap-1 p-2">
            <p className="on-color uppercase">Party</p>
            <div className="grid min-h-0 flex-1 grid-cols-6 grid-rows-1 gap-1.5">
              {Array.from({ length: 6 }, (_, i) =>
                cell(mons.find((m) => m.location === "party" && m.slot === i + 1), i))}
            </div>
          </div>
          <div className={`wallpaper-${((box - 1) % 3) + 1} flex min-h-0 flex-[5.5] flex-col gap-2 rounded-xl border-[3px] border-ink p-2`}>
            <div className="flex items-center justify-center gap-2">
              <PixelArrow direction="left" label="Previous box" onClick={() => show(-1)} />
              <p className="box-name">Box {box}</p>
              <PixelArrow direction="right" label="Next box" onClick={() => show(1)} />
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-6 grid-rows-5 gap-1.5">
              {Array.from({ length: slots }, (_, i) =>
                cell(mons.find((m) => m.box === box && m.slot === i + 1), i))}
            </div>
          </div>
          {traded.length > 0 && (
            <div className="party-screen flex shrink-0 items-center gap-2 p-1.5" role="group" aria-label={`Traded away, ${placeText(traded[0]).toLowerCase()}`}>
              <p className="on-color shrink-0 uppercase" title={placeText(traded[0])}>Traded</p>
              <div className="flex min-w-0 flex-wrap gap-1.5">
                {traded.map((mon, index) => <div key={mon.key} className="h-12 w-12">{cell(mon, index)}</div>)}
              </div>
            </div>
          )}
        </div>
      </section>
    );
  };

  if (solo) {
    const panel = <SoloInspector active={active} locked={!!held} onLock={lock} />;
    if (!stage.wide) return <div className="space-y-3">{pc("mine")}{panel}</div>;
    return (
      <div className="flex items-center justify-center" style={{ height: stage.space.height }}>
        <div className="overflow-visible" style={{ width: stage.width * stage.scale, height: stage.height * stage.scale }}>
          <div className="grid origin-top-left grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] grid-rows-1 gap-3"
            style={{ width: stage.width, height: stage.height, transform: `scale(${stage.scale})` }}>
            {pc("mine")}
            {panel}
          </div>
        </div>
      </div>
    );
  }
  if (!stage.wide) {
    return <div className="space-y-3">{pc("mine")}<Inspector active={active} locked={!!held} onLock={lock} />{pc("theirs")}</div>;
  }
  return (
    <div className="flex items-center justify-center" style={{ height: stage.space.height }}>
      <div className="overflow-visible" style={{ width: stage.width * stage.scale, height: stage.height * stage.scale }}>
        <div className="grid origin-top-left grid-cols-[minmax(360px,1fr)_minmax(500px,0.95fr)_minmax(360px,1fr)] grid-rows-1 gap-3"
          style={{ width: stage.width, height: stage.height, transform: `scale(${stage.scale})` }}>
        {pc("mine")}
        <Inspector active={active} locked={!!held} onLock={lock} />
        {pc("theirs")}
        </div>
      </div>
    </div>
  );
}
