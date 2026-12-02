// Home: the two parties and three summary cards.
import type { ReactNode } from "react";
import { itemUrl, spriteUrl } from "../lib/sprites";
import { wildPicture } from "./wildMon";
import { threats, type Defence } from "./battle";
import { PARTNER, ownerOf } from "./data";
import { gameProfile } from "./games";
import { Icon, type IconName } from "./icons";
import { NavIcon, type NavArt } from "./NavIcon";
import { useNextTrainer } from "./levelCap";
import { useMapPack } from "./mapPack";
import { Button, Pokeball, usePreview } from "./parts";
import { PartyScreen } from "./PartyScreen";
import { Type } from "./summary";
import { markerFor, showTrainer } from "./trainerLinks";
import { livingBonds } from "./store";

/** The three cards share one shape; the grid keeps them the same size. */
function Card({ title, icon, button, onOpen, children }: {
  title: string;
  /** The same picture the menu uses for where the button goes. */
  icon: ReactNode;
  button: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="panel flex h-full flex-col overflow-hidden">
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

function Line({ icon, children }: { icon: IconName | NavArt; children: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-2 rounded-md bg-raised px-2 py-0.5">
      {icon === "soul" || icon === "info"
        ? <NavIcon name={icon} className="size-5 shrink-0" />
        : <Icon name={icon as IconName} className="size-4 text-accent" />}
      <span className="flex min-w-0 flex-1 items-center justify-between gap-2">{children}</span>
    </li>
  );
}

export function Camp({ goTo }: { goTo: (tab: "boxes" | "team" | "trainers") => void }) {
  const { state, settings, openArea } = usePreview();
  const next = useNextTrainer();
  const { map } = useMapPack(state.game);
  const living = livingBonds(state).length;
  // Each party's biggest weakness.
  const weaknesses = (["mine", "theirs"] as const).map((side): { who: string; row: Defence | undefined } => ({
    who: side === "mine" ? "You" : PARTNER,
    row: threats(Object.values(state.mons)
      .filter((mon) => ownerOf(mon.key) === side && mon.location === "party"), gameProfile(state.game).chart)[0],
  }));

  return (
    <div className="one-screen space-y-3">
      <PartyScreen />

      <div className="summary-cards grid auto-rows-fr gap-3 lg:grid-cols-3">
        <Card title="Trainer card" button="Open the PC" onOpen={() => goTo("boxes")}
          icon={<NavIcon name="pc" className="size-5" />}>
          <Line icon="soul"><span className="text-muted">Living pairs</span>{living}</Line>
          <Line icon="grave"><span className="text-muted">Fallen pairs</span>{state.bonds.length - living}</Line>
        </Card>

        <Card title="Next key trainer" button="Open Trainers" onOpen={() => goTo("trainers")}
          icon={<img src={itemUrl("Vs Recorder")} alt="" className="sprite size-7" />}>
          {next ? (
            <>
              <Line icon="flag">
                <button type="button" title="Show their trainer card" onClick={() => { showTrainer(next.number); goTo("trainers"); }}
                  className="min-w-0 truncate text-left underline decoration-dotted underline-offset-4 hover:text-accent">{next.className} {next.name}</button>
                <span className="whitespace-nowrap text-muted">Lv {next.level}</span>
              </Line>
              <Line icon="info">
                {(() => {
                  const marker = map?.pack ? markerFor(map.pack, next.place) : undefined;
                  return marker
                    ? <button type="button" title="Show on the map" onClick={() => openArea(marker)}
                        className="min-w-0 truncate rounded-md border-2 border-line bg-white px-1.5 text-left hover:border-ink">{next.place} · map</button>
                    : <span className="truncate text-muted" title={next.place}>{next.place}</span>;
                })()}
                <span className="flex">
                  {!settings.showTrainerTeams && <span className="whitespace-nowrap text-muted">{next.mons.length} Pokémon</span>}
                  {settings.showTrainerTeams && next.mons.map((mon, index) => (
                    <img key={index} src={spriteUrl(wildPicture(mon[0]))} alt="" title={`${map?.pack.species[String(mon[0])]?.[0] ?? ""} Lv ${mon[1]}`}
                      className="sprite -my-1 size-7" />
                  ))}
                </span>
              </Line>
            </>
          ) : (
            <Line icon="info"><span className="text-muted">{map?.pack.trainers ? "All big battles beaten" : "Loading trainers…"}</span></Line>
          )}
        </Card>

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
