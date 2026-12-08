// A nameplate for the place a Pokémon was caught, with scenery to match the kind
// of place. Selecting it shows that place on the encounter map.
import { spriteUrl } from "../lib/sprites";
import { NavIcon, type NavArt } from "./NavIcon";
import { wildPicture } from "./wildMon";
import { squash } from "./mapItems";
import { usePreview } from "./parts";
import { gameProfile } from "./games";
import { useMapPack } from "./mapPack";

export type AreaKind = "rotom" | "ghost" | "water" | "forest" | "cave" | "gym" | "windmill" | "ruins" | "distortion" | "pillar" | "league" | "factory" | "building" | "route" | "town" | "other";

// Judged by the name, so it works for any game or hack. The first match wins.
const KINDS: [AreaKind, RegExp][] = [
  ["rotom", /\brotom/i],
  ["gym",/\bgym\b/i],
  ["distortion", /distortion/i],
  ["pillar", /spear pillar|\bpillar\b/i],
  ["windmill", /windworks|windmill/i],
  ["ruins", /\bruins?\b/i],
  ["league", /\bleague\b/i],
  ["ghost", /chateau|lavender|pok[eé]mon tower|lost tower|burned tower|graveyard|cemetery|haunt|celestial tower|relic/i],
  ["water", /lake|\bsea\b|\bbay\b|beach|\bshore\b|spring|river|pond|harbor|port\b|island|falls/i],
  ["forest", /forest|woods|garden|meadow|marsh|jungle|grove/i],
  ["cave", /cave|cavern|\bmine\b|\bmt\.?\s|mountain|\bgate\b|tunnel|coronet|depths|chargestone|ravaged|victory road|iron island|snowpoint temple|turnback|grotto|maniac/i],
  ["factory", /works|plant|factory/i],
  ["building", /building|bldg|mansion|\bhq\b|headquarters|\blab|tower|museum|center|mart|store|house/i],
  ["route", /route|\broad\b|\bpath\b|trail/i],
  ["town", /town|city|village|league/i],
];

export const areaKind = (name: string): AreaKind =>
  KINDS.find(([, pattern]) => pattern.test(name))?.[0] ?? "other";

/** Rotom's number: its room's plate shows its own picture, as the Pokémon pages do. */
const ROTOM = 479;
const ICONS: Record<Exclude<AreaKind, "rotom">, NavArt> = {
  ghost: "ghost", water: "water", forest: "tree", cave: "rock",
  gym: "gym", windmill: "windmill", ruins: "ruins", distortion: "distortion", pillar: "pillar", league: "league", factory: "works", building: "building", route: "grass", town: "house", other: "flag",
};

/** The picture for a building, judged by its name: a house for a house, a gym's badge for a gym, rock for a cave's entrance, a plain building for the rest
    (a gate, a shop, a Pokémon Center). Not the kinds of place above: a route's gate is a building, not a cave. */
export function buildingArt(name: string): NavArt {
  if (/\bgym\b/i.test(name)) return "gym";
  if (/entrance|cave|mine|tunnel|ruins/i.test(name)) return "rock";
  if (/tower|chateau|mansion/i.test(name)) return "ghost";
  if (/house|inn|condominium|lodge/i.test(name)) return "house";
  return "building";
}

/** How a Pokémon came to its trainer, when that is more special than finding it in the wild. */
export type Obtained = "gift" | "static" | "starter";

/** Whether a species given or standing at this place is the one a Pokémon was met as. */
export function useObtained(place: string, species: number[]): Obtained | undefined {
  const { state } = usePreview();
  const { map } = useMapPack(state.game);
  const here = map?.pack.areas.find((area) => squash(area.name) === squash(place))?.special?.filter((one) => species.includes(one.species));
  if (!here?.length) return undefined;
  if (here.some((one) => one.kind === "Static")) return "static";
  return here.some((one) => ["Gift", "Egg", "Trade"].includes(one.kind)) ? "gift" : undefined;
}

export function AreaPlate({ name, label, title, onOpen, small = false, slim = false, fill = false, obtained }: {
  name: string;
  /** What to write on the plate when it isn't the place's name. */
  label?: string;
  /** What the pointer resting on it says, when that is not "show on the map". */
  title?: string;
  onOpen?: () => void;
  /** A gift or a standing Pokémon gets its own, fancier scenery. */
  obtained?: Obtained;
  /** For tight spaces, such as two places side by side. */
  small?: boolean;
  /** As tall as a line of text, for a row in a card. */
  slim?: boolean;
  /** Stretch to the width it is given, the name cut short if it needs to be. */
  fill?: boolean;
}) {
  const kind = areaKind(name);
  return (
    <button type="button" onClick={onOpen} title={title ?? `${name}: show on the map`}
      aria-label={title ?? `${name}, show on the map`}
      className={`area-plate area-${obtained ?? kind} ${small ? "area-plate-small" : ""} ${slim ? "area-plate-slim" : ""} ${fill ? "w-full" : ""}`}>
      {kind === "rotom" && !obtained
        ? <img src={spriteUrl(wildPicture(ROTOM))} alt="" className={`sprite ${slim ? "size-9 -my-2" : "size-14 -my-3 -ml-1"} shrink-0`} />
        : <NavIcon name={obtained === "starter" ? "briefcase" : ICONS[kind === "rotom" ? "other" : kind]} className={`${slim ? "size-5" : "size-8"} shrink-0`} />}
      <span className="area-name">{label ?? name}</span>
    </button>
  );
}

/** A plate for where Pokémon were met: gifts and standing Pokémon get their own look. */
/** The first Pokémon of each game, given at the start: it gets a plate of its own beside the place's wild catches. */

export function MetPlate({ name, species, ...rest }: { name: string; species: number[]; onOpen?: () => void; small?: boolean; slim?: boolean; fill?: boolean }) {
  const { state } = usePreview();
  const obtained = useObtained(name, species);
  const starter = obtained === "gift" && species.some((one) => gameProfile(state.game).starters.some((line) => line[0] === one));
  return <AreaPlate name={name} label={starter ? "Starter" : undefined} obtained={starter ? "starter" : obtained} {...rest} />;
}
