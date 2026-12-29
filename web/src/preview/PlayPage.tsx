// The Play page, "stage and rails" (the owner's pick of the four layouts): the game big in the middle, a rail of cards either side that follow the game. The left rail is the Party
// screen's own slots for your party (with the level cap) and the trainer card; the right rail is the Map screen's own panel for the place you are in, or your partner's party (a
// switch at its top), and the next key trainer. The rails are as tall as the game block and end where it ends. The game itself is not drawn here: it is one player that lives in the
// column beside the other tabs and is moved into the middle of this page (PreviewApp), so it never stops when you change tab.
import { Loading } from "./Loading";
import { NextTrainerCard, TrainerCard } from "./Camp";
import { AreaPanel } from "./Encounters";
import { PARTNER } from "./data";
import { Choices, Pokeball, usePreview } from "./parts";
import { useMapPack, whereIs } from "./mapPack";
import { MemorialRail, PartyRail } from "./PartyScreen";
import { isSolo } from "./store";
import { useRemembered } from "./remember";

/** The place the player is in, as their game last said (it follows them): the map's own panel for it. */
function WherePanel() {
  const { state } = usePreview();
  const { map, problem } = useMapPack(state.game);
  const here = map ? whereIs(map.pack, state.players.mine.location) : null;
  if (map && here) return <div className="play-where"><AreaPanel map={map} area={here.area} /></div>;
  return (
    <section aria-label="Where you are now" className="panel flex flex-col overflow-hidden">
      <h3 className="title-bar py-0.5!"><Pokeball className="size-4" />Where you are now</h3>
      <div className="px-3 py-4 text-center text-muted">{!map ? <Loading kind="bare" label="Loading the map" problem={problem} /> : "This follows your game: it shows the place you are in once your game says where that is."}</div>
    </section>
  );
}

const RIGHT = ["where", "theirs"] as const;
/** A Nuzlocke has no partner's party: the other choice is the memorial (it keeps the name "theirs" in what is remembered, so a player's choice survives either way). */

export function PlayPage({ stage, goTo }: {
  /** Called with the element the game is put into, and with null when this page goes. */
  stage: (element: HTMLDivElement | null) => void;
  goTo: (tab: "boxes" | "trainers" | "journal") => void;
}) {
  const [right, setRight] = useRemembered<(typeof RIGHT)[number]>("play-right", "where", RIGHT);
  const { state } = usePreview();
  const solo = isSolo(state);
  return (
    <div className="play-stage">
      <aside className="play-rail" aria-label="Your game">
        <div className="play-rail-in">
          <div className="play-grow"><PartyRail side="mine" /></div>
          <TrainerCard goTo={goTo} />
        </div>
      </aside>
      <div ref={stage} className="play-middle" />
      <aside className="play-rail" aria-label="Around you">
        <div className="play-rail-in">
          <div className="play-grow">
            <Choices full tight label="Beside the game" value={right} onChange={setRight} options={[["where", "Where you are"], ["theirs", solo ? "Memorial" : `${PARTNER}'s party`]]} />
            {right === "where" ? <WherePanel /> : solo ? <MemorialRail onMore={() => goTo("journal")} /> : <PartyRail side="theirs" />}
          </div>
          <NextTrainerCard goTo={goTo} />
        </div>
      </aside>
    </div>
  );
}
