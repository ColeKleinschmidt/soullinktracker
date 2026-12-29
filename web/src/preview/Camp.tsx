// Home: the two parties and three summary cards.
import type { ReactNode } from "react";
import { itemUrl } from "../lib/sprites";
import { AreaPlate } from "./AreaPlate";
import pokemonCenter from "./assets/pokemon-center.png";
import { threats, type Defence } from "./battle";
import { PARTNER, ownerOf } from "./data";
import { Icon, type IconName } from "./icons";
import { NavIcon, type NavArt } from "./NavIcon";
import { useNextTrainer } from "./levelCap";
import { pictureUrl, useMapPack, useTypeChart } from "./mapPack";
import { Button, Pokeball, usePreview } from "./parts";
import { PartyScreen, SoloPartyScreen } from "./PartyScreen";
import { Type } from "./summary";
import { KEY_HINT, markerFor, showTrainer } from "./trainerLinks";
import { isSolo, livingBonds } from "./store";

/** The three cards share one shape; the grid keeps them the same size. */
export function Card({ title, icon, button, onOpen, children }: {
  title: string;
  /** The same picture the menu uses for where the button goes. */
  icon: ReactNode;
  button: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="panel flex h-full min-w-0 flex-col overflow-hidden">
      <h3 className="title-bar py-0.5!"><Pokeball className="size-4" />{title}</h3>
      <ul className="grid flex-1 content-center gap-1 px-2 py-1.5">{children}</ul>
      <div className="px-2 pb-2">
        <Button className="w-full py-0!" onClick={onOpen}>
          <span aria-hidden className="grid size-7 place-items-center">{icon}</span>{button}
        </Button>
      </div>
    </section>
  );
}

export function Line({ icon, picture, bare = false, tall = false, children }: {
  icon?: IconName | NavArt; picture?: ReactNode; bare?: boolean;
  /** A row for a 32 px picture: exactly as tall as the picture, so it never sticks out. */
  tall?: boolean; children: ReactNode;
}) {
  return (
    <li className={`flex min-w-0 items-center gap-2 rounded-md bg-raised px-2 ${tall ? "h-8 py-0" : "py-0.5"}`}>
      {bare ? null : picture ?? (icon === "soul" || icon === "info"
        ? <NavIcon name={icon} className="size-5 shrink-0" />
        : <Icon name={icon as IconName} className="size-4 text-accent" />)}
      <span className="flex min-w-0 flex-1 items-center justify-between gap-2">{children}</span>
    </li>
  );
}

/** Living and fallen pairs (in a Nuzlocke, Pokémon), with the way to the PC. Shared by the home screen and the Play page. */
export function TrainerCard({ goTo }: { goTo: (tab: "boxes") => void }) {
  const { state } = usePreview();
  const solo = isSolo(state);
  // A Nuzlocke counts Pokémon you still have (in the party or the PC, not an egg) and the ones that fell; a Soul Link counts pairs.
  const alive = solo
    ? Object.values(state.mons).filter((mon) => ownerOf(mon.key) === "mine" && (mon.location === "party" || mon.location === "box") && !mon.is_egg && !state.bonds.some((bond) => bond.fallen && bond.mine === mon.key)).length
    : livingBonds(state).length;
  const fallen = solo ? state.bonds.filter((bond) => bond.fallen).length : state.bonds.length - alive;
  return (
    <Card title="Trainer card" button="Open the PC" onOpen={() => goTo("boxes")}
      icon={<NavIcon name="pc" className="size-5" />}>
      <Line tall picture={<img src={pokemonCenter} alt="" className="size-8 shrink-0" />}><span className="text-muted">{solo ? "Alive" : "Living pairs"}</span>{alive}</Line>
      <Line tall picture={<Icon name="grave" className="size-8" />}><span className="text-muted">{solo ? "Fallen" : "Fallen pairs"}</span>{fallen}</Line>
    </Card>
  );
}

/** The next trainer the level cap is waiting on. Shared by the home screen and the Play page. */
export function NextTrainerCard({ goTo }: { goTo: (tab: "trainers") => void }) {
  const { state, openArea } = usePreview();
  const next = useNextTrainer();
  const reveal = state.rules.showKeyTrainers;
  const { map } = useMapPack(state.game);
  return (
    <Card title="Next key trainer" button="Open Trainers" onOpen={() => goTo("trainers")}
      icon={<img src={itemUrl("Vs Recorder")} alt="" className="sprite size-7" />}>
      {next ? (
        <>
          {/* The name (with the level cap) and the place are the same width. The team isn't shown here: the Trainers tab has it. */}
          <Line picture={!reveal ? <span aria-hidden className="grid size-6 shrink-0 place-items-center text-xl leading-none">?</span>
            : next.classId !== undefined && map?.pack
            ? <img src={pictureUrl(map.pack, `trainers/${next.classId}-icon.png`)} alt="" className="sprite size-6 shrink-0" />
            : <NavIcon name="info" className="size-5 shrink-0" />}>
            <button type="button" title={reveal ? `Show ${next.className} ${next.name}'s card` : KEY_HINT} onClick={() => { showTrainer(next.number); goTo("trainers"); }}
              className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md border-2 border-line bg-white px-1.5 text-left leading-6 hover:border-ink">
              <span className="min-w-0 flex-1 truncate">{reveal ? `${next.className} ${next.name}` : "?"}</span>
              <span className="shrink-0 text-muted">Lv {reveal ? next.level : "?"}</span>
            </button>
          </Line>
          <Line picture={<img src={itemUrl("Town Map")} alt="" className="sprite size-6 shrink-0" />}>
            {(() => {
              const marker = map?.pack ? markerFor(map.pack, next.place) : undefined;
              return <span className="flex min-w-0 flex-1">{reveal
                ? <AreaPlate name={next.place} small slim fill onOpen={marker ? () => openArea(marker) : undefined} />
                : <AreaPlate name="?" label="? ? ?" small slim fill />}</span>;
            })()}
          </Line>
        </>
      ) : (
        <Line icon="info"><span className="text-muted">{map?.pack.trainers ? "All big battles beaten" : "Loading trainers…"}</span></Line>
      )}
    </Card>
  );
}

export function Camp({ goTo }: { goTo: (tab: "boxes" | "team" | "trainers" | "journal") => void }) {
  const { state } = usePreview();
  const chart = useTypeChart(state.game);
  // Each party's biggest weakness.
  const sides = isSolo(state) ? (["mine"] as const) : (["mine", "theirs"] as const);
  const weaknesses = sides.map((side): { who: string; row: Defence | undefined } => ({
    who: side === "mine" ? "You" : PARTNER,
    row: threats(Object.values(state.mons)
      .filter((mon) => ownerOf(mon.key) === side && mon.location === "party"), chart)[0],
  }));

  return (
    <div className="one-screen space-y-3">
      {isSolo(state) ? <SoloPartyScreen onMore={() => goTo("journal")} /> : <PartyScreen />}

      <div className="summary-cards grid auto-rows-fr gap-3 lg:grid-cols-3">
        <TrainerCard goTo={goTo} />

        <NextTrainerCard goTo={goTo} />

        <Card title="Team check" button="Open Team Builder" onOpen={() => goTo("team")}
          icon={<NavIcon name="versus" className="size-6" />}>
          {weaknesses.map(({ who, row }) => (
            <Line key={who} icon="info">
              <span className="truncate">{who}</span>
              {row ? (
                <span className="flex items-center gap-2"><span className="text-muted">{row.weak.length} weak</span><Type type={row.type} className="h-5 w-[60px]" /></span>
              ) : <span className="text-soul">Solid</span>}
            </Line>
          ))}
        </Card>

      </div>
    </div>
  );
}
