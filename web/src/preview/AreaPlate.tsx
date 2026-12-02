// A nameplate for the place a Pokémon was caught, with scenery to match the kind
// of place. Selecting it shows that place on the encounter map.
import { NavIcon, type NavArt } from "./NavIcon";

export type AreaKind = "ghost" | "water" | "forest" | "cave" | "gym" | "windmill" | "ruins" | "distortion" | "pillar" | "league" | "factory" | "building" | "route" | "town" | "other";

// Judged by the name, so it works for any game or hack. The first match wins.
const KINDS: [AreaKind, RegExp][] = [
  ["gym", /\bgym\b/i],
  ["distortion", /distortion/i],
  ["pillar", /spear pillar|\bpillar\b/i],
  ["windmill", /windworks|windmill/i],
  ["ruins", /\bruins?\b/i],
  ["league", /\bleague\b/i],
  ["ghost", /chateau|lavender|pok[eé]mon tower|lost tower|burned tower|graveyard|cemetery|haunt|celestial tower|relic/i],
  ["water", /lake|\bsea\b|\bbay\b|beach|\bshore\b|spring|river|pond|harbor|port\b|island|falls/i],
  ["forest", /forest|woods|garden|meadow|marsh|jungle|grove/i],
  ["cave", /cave|cavern|pillar|\bmine\b|\bmt\.?\s|mountain|\bgate\b|tunnel|coronet|ruins|depths|chargestone/i],
  ["factory", /works|plant|factory/i],
  ["building", /building|bldg|mansion|\bhq\b|headquarters|\blab|tower|museum|center|mart|store|house/i],
  ["route", /route|\broad\b|\bpath\b|trail/i],
  ["town", /town|city|village|league/i],
];

export const areaKind = (name: string): AreaKind =>
  KINDS.find(([, pattern]) => pattern.test(name))?.[0] ?? "other";

const ICONS: Record<AreaKind, NavArt> = {
  ghost: "ghost", water: "water", forest: "tree", cave: "rock",
  gym: "gym", windmill: "windmill", ruins: "ruins", distortion: "distortion", pillar: "pillar", league: "league", factory: "works", building: "building", route: "grass", town: "house", other: "flag",
};

export function AreaPlate({ name, onOpen, small = false }: {
  name: string;
  onOpen?: () => void;
  /** For tight spaces, such as two places side by side. */
  small?: boolean;
}) {
  const kind = areaKind(name);
  return (
    <button type="button" onClick={onOpen} title={`${name}: show on the map`}
      aria-label={`${name}, show on the map`}
      className={`area-plate area-${kind} ${small ? "area-plate-small" : ""}`}>
      <NavIcon name={ICONS[kind]} className="size-8 shrink-0" />
      <span className="area-name">{name}</span>
    </button>
  );
}
