// A Pokémon's page, from the game's own data: stats, types, abilities, moves, TMs, evolutions and where it is found.
// It replaces looking a Pokémon up in a wiki, and it is right for ROM hacks, because it reads the game, not vanilla.
import { Loading } from "./Loading";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Dialog } from "../components/ui";
import { ItemIcon } from "../components/PokemonVisuals";
import { animatedUrl, spriteUrl } from "../lib/sprites";
import { FittedArt } from "./art";
import { LazyItem } from "./lazy";
import { ItemNote } from "./ItemNote";
import { AreaPlate } from "./AreaPlate";
import { fuzzyIncludes } from "./fuzzy";
import { PARTNER, gameKey, ownerOf } from "./data";
import { Icon } from "./icons";
import { natureInfo } from "./natures";
import { NavIcon } from "./NavIcon";
import { groundItems, itemLook, squash } from "./mapItems";
import { type AreaTable, type Dex, type DexSpecies, type LoadedMap, type MapPack, useMapPack } from "./mapPack";
import { Odds } from "./Odds";
import { useRemembered } from "./remember";
import { Button, Chip, Choices, Gender, Health, PetName, Pokeball, type SpeciesFocus, placeText, usePreview } from "./parts";
import { PetSprite } from "./pokemon";
import { CategoryIcon, Type } from "./summary";
import { TYPE_COLORS, moveWash } from "./typeColors";
import { Condition, describe as describeConditions } from "./Encounters";
import { wildPicture } from "./wildMon";
import { bondFor, isSolo } from "./store";
import { Confirm } from "./Confirm";
import type { Pokemon } from "../types";

const STAT_NAMES = ["HP", "Attack", "Defense", "Speed", "Sp. Atk", "Sp. Def"];
/** The order wikis and the games' summary screens list them in. */
const STAT_ORDER = [0, 1, 2, 4, 5, 3];

/** How good a base stat is, for colouring it: a fill for the bar and a darker shade for the number. */
const TIERS = [
  { from: 130, name: "Excellent", fill: "#22b8a0", text: "#0d7a68" },
  { from: 100, name: "Great", fill: "#5fc04a", text: "#2f7d20" },
  { from: 80, name: "Good", fill: "#d8c21c", text: "#7d6c00" },
  { from: 50, name: "Fair", fill: "#f09a30", text: "#a35a00" },
  { from: 0, name: "Low", fill: "#e2584f", text: "#b0302a" },
];
const tierOf = (value: number) => TIERS.find((tier) => value >= tier.from)!;
/** The same for a total of six stats. */
const TOTAL_TIERS = [{ from: 540, i: 0 }, { from: 480, i: 1 }, { from: 400, i: 2 }, { from: 300, i: 3 }, { from: 0, i: 4 }];
const totalTier = (total: number) => TIERS[TOTAL_TIERS.find((tier) => total >= tier.from)!.i];

function genderText(gender: number) {
  if (gender === 255) return "No gender";
  if (gender === 0) return "Always male";
  if (gender === 254) return "Always female";
  const female = ((gender + 1) / 256) * 100;
  return `${(100 - female).toFixed(1)}% male, ${female.toFixed(1)}% female`;
}

/** What an evolution takes: a few words for the pill on its arrow, the item to show a picture of if it needs one, and the
    place on the map if it needs one (the magnetic field of Mt. Coronet, the mossy and icy rocks). */
export function evolutionPill(dex: Dex, method: number, param: number): { text: string; item?: string; place?: string; heart?: boolean } {
  const item = dex.items[String(param)];
  const level = `Lv ${param}`;
  const sir = (text: string) => ({ text, item });
  // Friendship evolutions say which friendship they need, with a heart.
  const friends = `Level up, friendship ${dex.evolveFriendship ?? 220}+`;
  const words: Record<number, { text: string; item?: string; place?: string; heart?: boolean }> = {
    1: { text: friends, heart: true }, 2: { text: `${friends}, day`, heart: true }, 3: { text: `${friends}, night`, heart: true }, 4: { text: level },
    5: { text: "Trade" }, 6: sir("Trade"), 7: sir(item ?? "Item"), 8: { text: `${level}, Atk > Def` },
    9: { text: `${level}, Atk = Def` }, 10: { text: `${level}, Atk < Def` }, 11: { text: level },
    12: { text: level }, 13: { text: level }, 14: { text: `${level}, spare Poké Ball` },
    15: { text: "Level up, high Beauty" }, 16: sir(`${item ?? "Item"} ♂`), 17: sir(`${item ?? "Item"} ♀`), 18: sir("Day"),
    19: sir("Night"), 20: { text: `Level up knowing ${dex.moves[String(param)]?.[0] ?? `move ${param}`}` },
    21: { text: `Level up with ${dex.species[String(param)]?.name ?? `#${param}`} in party` }, 22: { text: `${level} ♂` }, 23: { text: `${level} ♀` },
    24: { text: "Level up in Mt. Coronet", place: "Mt. Coronet" }, 25: { text: "Level up by Moss Rock", place: "Eterna Forest" },
    26: { text: "Level up by Ice Rock", place: "Route 217" },
  };
  return words[method] ?? { text: `Method ${method}` };
}

interface Place { area: number; name: string; method: string; low: number; high: number; chance: number; /** How to get it (a gift or an egg). */ note?: string }

/** Every place a species can be met in the wild, by area and way, from the map pack. */
export function wherePokemon(pack: MapPack, species: number): Place[] {
  const found: Place[] = [];
  const add = (area: { id: number; name: string }, method: string, rows: [number, number, number, number][]) => {
    const mine = rows.filter((row) => row[0] === species);
    if (!mine.length) return;
    const low = Math.min(...mine.map((row) => row[1]));
    const high = Math.max(...mine.map((row) => row[2]));
    const chance = Math.max(...mine.map((row) => row[3]));
    const same = found.find((one) => one.area === area.id && one.method === method);
    if (same) {
      same.low = Math.min(same.low, low); same.high = Math.max(same.high, high); same.chance = Math.max(same.chance, chance);
    } else found.push({ area: area.id, name: area.name, method, low, high, chance });
  };
  for (const area of pack.areas) {
    for (const table of area.tables as AreaTable[]) {
      if (table.grass) {
        const times = (["morning", "day", "night"] as const).filter((time) => table.grass![time].some((row) => row[0] === species));
        const rows = times.flatMap((time) => table.grass![time]);
        add(area, times.length === 3 || times.length === 0 ? "Grass" : `Grass (${times.join(", ")})`, rows);
        add(area, "Swarm", table.grass.swarm);
        add(area, "Poké Radar", table.grass.radar);
      }
      add(area, "Surfing", table.surf?.rows ?? []);
      add(area, "Old Rod", table.oldRod?.rows ?? []);
      add(area, "Good Rod", table.goodRod?.rows ?? []);
      add(area, "Super Rod", table.superRod?.rows ?? []);
    }
    for (const one of area.special ?? []) {
      if (one.species === species) {
        found.push({ area: area.id, name: area.name, method: one.kind, low: one.low, high: one.high, chance: 0, note: one.note });
      }
    }
  }
  return found;
}

/** A Pokémon that roams the region has no place of its own: its levels, and what makes it start roaming (the data's condition names). */
export function roamingOf(pack: MapPack, species: number): { low: number; high: number; conditions: string[] } | undefined {
  const rows = pack.roaming?.filter((row) => row[0] === species);
  if (!rows?.length) return undefined;
  return { low: Math.min(...rows.map((row) => row[1])), high: Math.max(...rows.map((row) => row[2])), conditions: [...new Set(rows.flatMap((row) => row[3] ?? []))] };
}

const colorOf = (type: string | undefined) => TYPE_COLORS[type ?? ""] ?? "#8da2c8";

/** The colour of the gradient across the top of a Pokémon's page. Normal and Steel are pale greys in the game's type labels, which
    would hardly show on a white page, so their gradient is a darker grey. */
const LINE_COLORS: Record<string, string> = { Normal: "#8b8b72", Steel: "#7d8399" };
const lineColor = (type: string | undefined) => LINE_COLORS[type ?? ""] ?? colorOf(type);

const RARITY = {
  legendary: {
    text: "Legendary", hint: "A Legendary Pokémon", bg: "linear-gradient(135deg, #ffe27a, #f2a81d)",
    star: "M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z",
    ink: "#ffcc33", edge: "#e0a800", glow: "#ffd23f", cardEdge: "border-[#e0a800]! [--panel-edge:#ffe27a] [--panel-drop:#e0a80066]",
    head: "border-[#f0c850] bg-[linear-gradient(135deg,#fff8dc,#fff1b8_45%,#ffffff)]",
    name: "from-[#a97300] via-[#f2a81d] to-[#a97300]", dialog: "border-[#e0a800]! shadow-[0_0_0_3px_#ffe27a77,0_0_30px_#ffd23f66]",
  },
  mythical: {
    text: "Mythical", hint: "A Mythical Pokémon: it only comes from special events", bg: "linear-gradient(135deg, #f9b7ec, #a98bff)",
    star: "M12 1l2.2 8.8L23 12l-8.8 2.2L12 23l-2.2-8.8L1 12l8.8-2.2z",
    ink: "#d9a8ff", edge: "#8b5cf6", glow: "#b794ff", cardEdge: "border-[#8b5cf6]! [--panel-edge:#d9c4ff] [--panel-drop:#8b5cf666]",
    head: "border-[#b79bff] bg-[linear-gradient(135deg,#f6efff,#e6d8ff_45%,#ffffff)]",
    name: "from-[#5b32c9] via-[#d65fc4] to-[#5b32c9]", dialog: "border-[#8b5cf6]! shadow-[0_0_0_3px_#d9c4ff88,0_0_30px_#b794ff66]",
  },
  pseudo: {
    text: "Pseudo-legendary", hint: "A pseudo-legendary Pokémon: a three-stage line of 600 base stats in all", bg: "linear-gradient(135deg, #9fe8ff, #4a8bd8)",
    star: "",
    ink: "#6fe0ff", edge: "#2f8fd8", glow: "#5ccfff", cardEdge: "border-[#2f8fd8]! [--panel-edge:#bfeaff] [--panel-drop:#2f8fd866]",
    head: "", name: "", dialog: "border-[#2f8fd8]!",
  },
} as const;

type RarityKind = keyof typeof RARITY;

/** The same lettering as the ACE label on a trainer's Pokémon: capitals with a dark outline, in gold for a Legendary and
    in violet for a Mythical. */
function Rarity({ kind }: { kind: RarityKind }) {
  const one = RARITY[kind];
  return (
    <span title={one.hint} className="text-lg leading-5 tracking-wider"
      style={{ color: one.ink, textShadow: "2px 0 #1c2947, -2px 0 #1c2947, 0 2px #1c2947, 0 -2px #1c2947, 2px 2px #1c2947, -2px -2px #1c2947, 2px -2px #1c2947, -2px 2px #1c2947" }}>
      {one.text.toUpperCase()}
    </span>
  );
}

/** Little stars that twinkle round a Legendary or Mythical Pokémon's picture. */
function Sparkles({ kind }: { kind: RarityKind }) {
  const one = RARITY[kind];
  const spots = [["8%", "12%", 14, 0], ["88%", "18%", 10, 0.6], ["4%", "62%", 9, 1.2], ["92%", "70%", 13, 1.8], ["50%", "0%", 8, 0.9]] as const;
  return (
    <>
      {spots.map(([left, top, size, delay], index) => (
        <svg key={index} aria-hidden viewBox="0 0 24 24" className="twinkle pointer-events-none absolute" style={{ left, top, width: size, height: size, animationDelay: `${delay}s` }}>
          <path d={one.star} fill={one.glow} stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      ))}
    </>
  );
}

/** A Pokémon in a circle of its types' colours, glowing behind it: fitted and centered, so none is too big or off to one side.
    With `animate` it moves (where the game's art has a moving version). */
function SpeciesArt({ id, form, types, className, animate = false, rarity, plain = false, lazy = false }: { id: number; /** Nothing is loaded until it is near the window (the long list on the Pokémon page). */ lazy?: boolean; /** Which form of the species, when it only changes how it looks (an Unown's letter). */ form?: number; types: string[]; className: string; animate?: boolean; rarity?: RarityKind; /** No soft glow behind it, for a card that is one solid colour. */ plain?: boolean }) {
  // Its first type only, so a whole evolution line glows the same colour.
  const first = colorOf(types[0]);
  const mon = wildPicture(id, form);
  const still = spriteUrl(mon);
  const moving = animate ? animatedUrl(mon) : null;
  const glow: CSSProperties = {
    background: `radial-gradient(circle at 50% 58%, color-mix(in srgb, ${first} 42%, transparent) 0%, color-mix(in srgb, ${first} 16%, transparent) 46%, transparent 66%)`,
  };
  return (
    <span className={`relative grid shrink-0 place-items-center ${className}`}>
      {rarity && <span aria-hidden className="absolute -inset-[8%] rounded-full" style={{ background: `radial-gradient(circle, transparent 52%, color-mix(in srgb, ${RARITY[rarity].glow} 55%, transparent) 62%, transparent 74%)` }} />}
      {!plain && <span aria-hidden className="absolute inset-[4%] rounded-full blur-[3px]" style={glow} />}
      {rarity && <Sparkles kind={rarity} />}
      <span className="relative block size-full">
        <FittedArt urls={moving ? [moving, still] : [still]} reach={0.44} identity={`${id}:${form ?? 0}`} lazy={lazy} />
      </span>
    </span>
  );
}

function Section({ title, aside, children }: { title: string; /** Something at the right end of the heading bar. */ aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="section-bar flex items-center justify-between gap-2">{title}{aside}</h3>
      {children}
    </section>
  );
}

function MoveRow({ dex, move, lead, onOpen }: { dex: Dex; move: number; lead?: ReactNode; /** Clicking the row shows this move on the Moves tab. */ onOpen?: (move: number) => void }) {
  const one = dex.moves[String(move)];
  if (!one) return null;
  const [name, type, category, power, accuracy, pp] = one;
  return (
    <li role={onOpen ? "button" : undefined} tabIndex={onOpen ? 0 : undefined} title={onOpen ? `${name}: show it on the Moves tab` : undefined}
      onClick={onOpen && (() => onOpen(move))}
      onKeyDown={onOpen && ((event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(move); } })}
      {...moveWash(type)}
      className={`move-wash flex items-center gap-2 rounded-lg border-2 border-line px-1.5 py-0.5 ${onOpen ? "cursor-pointer hover:border-[#9db1d6]" : ""}`}>
      {lead !== undefined && <span className="w-12 shrink-0 text-center text-muted">{lead}</span>}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <Type type={type} className="h-4 w-12 shrink-0" />
      <CategoryIcon category={category} className="h-4 w-6 shrink-0" />
      <span className="w-10 shrink-0 text-right tabular-nums" title="Power">{power ?? "—"}</span>
      <span className="w-10 shrink-0 text-right tabular-nums text-muted" title="Accuracy">{accuracy ?? "—"}</span>
      <span className="w-8 shrink-0 text-right tabular-nums text-muted" title="PP">{pp}</span>
    </li>
  );
}

/** The headings over a list of MoveRows; `lead` is false when the rows have no first column (the level a move is learned at). */
function MoveHead({ lead = true }: { lead?: boolean }) {
  return (
    <p className="flex items-center gap-2 px-1.5 text-muted">
      {lead && <span className="w-12 shrink-0 text-center">Lv</span>}<span className="flex-1">Move</span>
      <span className="w-12 text-center">Type</span><span className="w-6" />
      <span className="w-10 text-right">Pow</span><span className="w-10 text-right">Acc</span><span className="w-8 text-right">PP</span>
    </p>
  );
}

/** What opens the map on an item or a place, if the map has it. */
interface EvolutionLinks {
  item: (name: string) => (() => void) | undefined;
  place: (name: string) => (() => void) | undefined;
}

/** An arrow for an evolution, with what it takes written inside it on one line (a heart for friendship, the item's picture
    when it needs one). The body is a rounded bar with a border; the head is a drawn triangle with round corners, so its
    tip is never cut off. An arrow with an item or a place opens the map on it, when the map has it. */
function EvolutionArrow({ dex, method, param, links }: { dex: Dex; method: number; param: number; links?: EvolutionLinks }) {
  const { text, item, place, heart } = evolutionPill(dex, method, param);
  const open = item ? links?.item(item) : place ? links?.place(place) : undefined;
  const label = <>{heart && <NavIcon name="heart" className="size-5 shrink-0" />}{text}{item && <ItemIcon name={item} className="-my-1 size-6" />}</>;
  const shape = (
    <>
      <span className="flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-l-full border-y-2 border-l-2 border-[#9aa8c4] bg-white pl-4 pr-0.5 text-sm leading-tight group-hover:bg-[#fff3c4]">{label}</span>
      <svg aria-hidden viewBox="0 0 20 36" className="-ml-px h-9 w-5 shrink-0 overflow-visible">
        <path d="M0 1 L16.5 18 L0 35 Z" className="fill-white group-hover:fill-[#fff3c4]" />
        <path d="M0 1 L16.5 18 L0 35" fill="none" stroke="#9aa8c4" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
    </>
  );
  const shell = "group flex w-full min-w-24 items-center self-center px-2";
  return open
    ? <button type="button" onClick={open} title={item ? `Find ${item} on the map` : `Show ${place} on the map`} className={shell}>{shape}</button>
    : <span className={shell}>{shape}</span>;
}

/** One Pokémon in an evolution line, on one solid colour (its first type's, lightened; never a fade or see-through). Its whole name always
    shows; every card of a line is at least as wide as the longest name in it, so the cards line up. */
function EvolutionCard({ dex, id, current, chars, onPick }: { dex: Dex; id: number; current: boolean; chars: number; onPick: (id: number) => void }) {
  const { motion } = usePreview();
  // It moves while the pointer (or the keyboard) is on its card, like the Pokémon of the tab.
  const [near, setNear] = useState(false);
  const one = dex.species[String(id)];
  if (!one) return null;
  const first = colorOf(one.types[0]);
  return (
    <button type="button" onClick={() => !current && onPick(id)} aria-current={current} title={`${one.name}${current ? " (this one)" : ""}`}
      onPointerEnter={() => setNear(true)} onPointerLeave={() => setNear(false)} onFocus={() => setNear(true)} onBlur={() => setNear(false)}
      className={`flex shrink-0 items-center gap-2 overflow-hidden rounded-2xl border-2 py-1.5 pl-1.5 pr-4 text-left shadow-[0_2px_0_#10182c1f] ${current ? "border-[#ff9f1c] ring-2 ring-[#ffd6a0]" : "border-line hover:border-ink"}`}
      style={{ minWidth: `calc(${chars}ch + 5.75rem)`, background: `color-mix(in srgb, ${first} 42%, white)` }}>
      <SpeciesArt id={id} types={one.types} className="size-14" plain animate={motion && near} />
      <span className="min-w-0">
        <span className="block whitespace-nowrap leading-tight">{one.name}</span>
        <span className="block text-sm text-muted">#{String(id).padStart(3, "0")}</span>
      </span>
    </button>
  );
}

/** The longest name among a Pokémon and everything it becomes. */
function longestName(dex: Dex, id: number, depth = 0): number {
  const one = dex.species[String(id)];
  if (!one) return 0;
  return Math.max(one.name.length, ...(depth < 4 ? one.evolves : []).map(([, , target]) => longestName(dex, target, depth + 1)));
}

/** A Pokémon and everything it becomes, left to right, branching where it can become several. The branches are rows of
    one grid, so every arrow is as wide as the widest and every card of a stage lines up, and the Pokémon they come
    from sits in the middle of them. */
function EvolutionTree({ dex, id, current, chars, onPick, links, depth = 0 }: {
  dex: Dex; id: number; current: number; chars: number; onPick: (id: number) => void; links?: EvolutionLinks; depth?: number;
}) {
  const steps = depth < 4 ? dex.species[String(id)]?.evolves ?? [] : [];
  return (
    <div className="flex items-center">
      <EvolutionCard dex={dex} id={id} current={id === current} chars={chars} onPick={onPick} />
      {steps.length > 0 && (
        <div className="grid grid-cols-[auto_auto] items-center gap-y-2">
          {steps.map(([method, param, target]) => (
            <Fragment key={`${method}-${target}`}>
              <EvolutionArrow dex={dex} method={method} param={param} links={links} />
              <div className="justify-self-start"><EvolutionTree dex={dex} id={target} current={current} chars={chars} onPick={onPick} links={links} depth={depth + 1} /></div>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

/** Shrinks what is inside to fit the width it has, if it would not, so no card is ever cut off at the edge. */
function FitWidth({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, height: 0 });
  useLayoutEffect(() => {
    const measure = () => {
      const room = box.current!.clientWidth;
      const [need, tall] = [content.current!.offsetWidth, content.current!.offsetHeight];
      const scale = need > room && room > 0 ? room / need : 1;
      setFit((before) => before.scale === scale && before.height === tall * scale ? before : { scale, height: tall * scale });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box.current!);
    watch.observe(content.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={box} className="overflow-hidden" style={fit.scale < 1 ? { height: fit.height } : undefined}>
      <div ref={content} className="mx-auto w-max origin-top-left" style={fit.scale < 1 ? { transform: `scale(${fit.scale})` } : undefined}>{children}</div>
    </div>
  );
}

/** The first Pokémon of the line this one is in. */
export function rootOf(dex: Dex, id: number): number {
  const parents = new Map<number, number>();
  for (const [number, one] of Object.entries(dex.species)) for (const [, , target] of one.evolves) if (!parents.has(target)) parents.set(target, Number(number));
  let at = id;
  for (let guard = 0; guard < 6 && parents.has(at); guard++) at = parents.get(at)!;
  return at;
}

const escapeWord = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** An ability's effect, with the numbers that help the Pokémon green and the ones that hurt it light red (the data marks them {+..} and {-..}).
    `links` maps a phrase of the text to what clicking it does: it is drawn as a link. */
function Effect({ text, links = {} }: { text: string; links?: Record<string, () => void> }) {
  const pattern = new RegExp(`(\\{[+-][^}]*\\}${Object.keys(links).map((word) => `|${escapeWord(word)}`).join("")})`);
  return (
    <>
      {text.split(pattern).map((part, index) => {
        const marked = /^\{([+-])([^}]*)\}$/.exec(part);
        if (marked) return <b key={index} className={marked[1] === "+" ? "text-[#238a4b]" : "text-[#e4766e]"}>{marked[2]}</b>;
        return links[part]
          ? <button key={index} type="button" onClick={links[part]} title="Click to see more"
              className="rounded-sm font-bold text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-2 hover:bg-[#2a4fa3]/10">{part}</button>
          : <span key={index}>{part}</span>;
      })}
    </>
  );
}

const LEVELS = Array.from({ length: 10 }, (_, index) => [String(index), `${index * 10 + 1}–${index * 10 + 10}`] as const);

/** What Pickup finds, from the game: choose the level of the Pokémon that has it, and see which items it can find and how likely each is.
    A level picks which nine of the eighteen common items are open to it (the first likeliest) and which two of the eleven rare ones. */
function PickupDialog({ dex, level, look, onOpenItem, onClose }: {
  dex: Dex; level?: number;
  /** An item's name (a TM with its move) and picture. */
  look: (item: number) => { name: string; picture: string };
  /** Shows an item on the Items tab. */
  onOpenItem: (item: number) => void; onClose: () => void;
}) {
  const pickup = dex.pickup!;
  const [bracket, setBracket] = useState(String(Math.min(9, Math.max(0, Math.floor(((level ?? 1) - 1) / 10)))));
  const at = Number(bracket);
  // The left and right arrow keys step through the levels (and keep the Pokémon's page behind from turning to the next Pokémon).
  useEffect(() => {
    const step = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      event.stopPropagation();
      setBracket((now) => String(Math.max(0, Math.min(9, Number(now) + (event.key === "ArrowRight" ? 1 : -1)))));
    };
    window.addEventListener("keydown", step, true);
    return () => window.removeEventListener("keydown", step, true);
  }, []);
  const common = pickup.common.slice(at, at + 9).map((item, index) => [item, pickup.chances[index]] as const);
  const rare = pickup.rare.slice(at, at + 2).map((item, index) => [item, pickup.chances[9 + index]] as const);
  // Each item with the same odds bar as the map's encounter lists. A row opens the item on the Items tab.
  const row = ([item, chance]: readonly [number, number]) => {
    const { name, picture } = look(item);
    return (
      <li key={`${item}-${chance}`}>
        <button type="button" onClick={() => onOpenItem(item)} title={`Find ${name} on the Items tab`}
          className="flex w-full items-center gap-2 rounded-lg border-2 border-line bg-white px-2 py-px text-left hover:border-ink">
          <ItemIcon name={picture} className="size-6 shrink-0" />
          <span className="min-w-0 flex-1"><span className="inline-block max-w-full truncate align-bottom text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4">{name}</span></span>
          <Odds inline chance={chance} what="of the time it finds something" />
        </button>
      </li>
    );
  };
  return (
    <Dialog label="Pickup" onClose={onClose}
      className="m-auto max-h-none w-[min(40rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="no-scrollbar max-h-[calc(100dvh-2rem)] space-y-2 overflow-y-auto px-4 py-3">
        <div className="flex items-start gap-2 pr-1">
          <div className="min-w-0 flex-1">
            <h2 className="text-3xl">Pickup</h2>
            <p className="leading-snug text-muted">After a battle, a Pokémon with Pickup that holds nothing has a <b className="text-[#238a4b]">10%</b> chance to find one item. The items depend on its level.</p>
          </div>
          <Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button>
        </div>
        <div className="text-[0.8rem]">
          <p className="mb-1 text-base text-muted">The Pokémon's level (left and right arrow keys step through them)</p>
          <Choices label="Level of the Pokémon" value={bracket} onChange={setBracket} options={LEVELS} full tight compact />
        </div>
        <section className="space-y-1">
          <h3 className="section-bar">Common</h3>
          <ul className="space-y-0.5">{common.map(row)}</ul>
        </section>
        <section className="space-y-1">
          <h3 className="section-bar">Rare</h3>
          <ul className="space-y-0.5">{rare.map(row)}</ul>
        </section>
      </div>
    </Dialog>
  );
}

function AbilityCard({ dex, ability, label, level, field, onOpenMoves, look, onOpenItem }: {
  dex: Dex; ability: number; label: string; level?: number; /** Show what it does outside battle too. */ field: boolean; onOpenMoves: (title: string, moves: number[]) => void;
  look: (item: number) => { name: string; picture: string }; onOpenItem: (item: number) => void;
}) {
  const effect = dex.abilityEffect?.[String(ability)];
  // The game's words come only with an ability a hack reworded (or one with no numbers); the pack leaves out the vanilla ones.
  const text = dex.abilityText?.[String(ability)] ?? "";
  const repeated = !!effect && !!text && squash(effect).includes(squash(text));
  const [pickup, setPickup] = useState(false);
  // Phrases that open something when clicked: the moves an ability names (on the Moves tab, alone) and what Pickup finds.
  const links: Record<string, () => void> = {};
  const ohko = dex.groups?.ohko ?? [];
  const drain = dex.groups?.drain ?? [];
  if (ohko.length) links["one-hit KO"] = () => onOpenMoves("one-hit KO moves", ohko);
  if (ability === 64 && drain.length) links["drain"] = () => onOpenMoves("draining moves", drain);
  if (dex.pickup && ability === 53) links["pick up an item"] = () => setPickup(true);
  return (
    <li className="rounded-xl border-2 border-line bg-white p-2">
      <p className="flex items-center justify-between gap-2"><b className="text-[#2a4fa3]">{dex.abilities[String(ability)] ?? `Ability ${ability}`}</b><span className="shrink-0 rounded-md bg-raised px-1.5 text-sm leading-5 text-muted">{label}</span></p>
      {effect && <p className="leading-snug"><Effect text={effect} links={links} /></p>}
      {field && dex.abilityField?.[String(ability)] && (
        <p className="mt-1 rounded-lg bg-[#e9f6ee] px-2 py-0.5 text-sm leading-snug"><b className="text-[#17603a]">Outside battle: </b><Effect text={dex.abilityField[String(ability)]} /></p>
      )}
      {/* The game's own words, which a hack may have rewritten; the numbers above are the vanilla ability's. */}
      {!repeated && <p className="text-sm leading-snug text-muted">{text}</p>}
      {pickup && dex.pickup && <PickupDialog dex={dex} level={level} look={look} onOpenItem={onOpenItem} onClose={() => setPickup(false)} />}
    </li>
  );
}

/** One line of the Updates tab: what changed, then how it was and how it is. */
function ChangeRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border-2 border-line bg-white px-2 py-1">
      <span className="w-32 shrink-0 text-muted">{label}</span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">{children}</span>
    </li>
  );
}

const Then = () => <Icon name="right" className="size-4 shrink-0 text-muted" />;
const gain = "rounded-md bg-[#e3f6ea] px-1.5 text-[#17603a]";
const loss = "rounded-md bg-bad-soft px-1.5 text-bad";

/** The moves of a Pokémon that a hack changed (a move's power, type, accuracy...), with what changed. */
function movesChangedFor(dex: Dex, one: DexSpecies, eggMoves: number[]): number[] {
  const pool = new Set<number>([...one.learns.map(([, move]) => move), ...one.machines.map((machine) => dex.machines[machine - 1]), ...eggMoves]);
  return [...pool].filter((move) => dex.changes?.moves[String(move)]);
}

/** How many things the Updates tab has for a Pokémon: its own changes, and the changes to moves it learns. */
function countUpdates(dex: Dex, id: number, one: DexSpecies, eggMoves: number[]): number {
  return Object.keys(dex.changes?.species[String(id)] ?? {}).length + movesChangedFor(dex, one, eggMoves).length;
}

/** What a ROM hack changed about this Pokémon against the vanilla game it was made from. */
function Updates({ dex, id, one, eggMoves }: { dex: Dex; id: number; one: DexSpecies; eggMoves: number[] }) {
  const change = dex.changes?.species[String(id)] ?? {};
  const moveName = (move: number) => dex.moves[String(move)]?.[0] ?? `Move ${move}`;
  const machineName = (machine: number) => `${machine <= 92 ? `TM${String(machine).padStart(2, "0")}` : `HM${String(machine - 92).padStart(2, "0")}`} ${moveName(dex.machines[machine - 1])}`;
  const abilityName = (ability: number) => dex.abilities[String(ability)] ?? `Ability ${ability}`;
  const itemName = (item: number) => item ? dex.items[String(item)] ?? `Item ${item}` : "None";
  const evolution = (steps: number[][]) => steps.length
    ? steps.map(([method, param, target]) => `${evolutionPill(dex, method, param).text} → ${dex.species[String(target)]?.name ?? `#${target}`}`).join("; ") : "None";
  const evs = (list: number[]) => list.map((amount, index) => amount ? `+${amount} ${STAT_NAMES[index]}` : "").filter(Boolean).join(", ") || "None";
  const plain = (label: string, pair: [unknown, unknown] | undefined, show: (value: never) => string = String) => pair && (
    <ChangeRow label={label}><span>{show(pair[0] as never)}</span><Then /><span>{show(pair[1] as never)}</span></ChangeRow>
  );
  const moveRows = movesChangedFor(dex, one, eggMoves);
  const parts = ["Name", "Type", "Category", "Power", "Accuracy", "PP"];
  return (
    <section className="space-y-1.5">
      <h3 className="section-bar">Changed in this game</h3>
      <ul className="space-y-1">
        {plain("Name", change.name)}
        {change.types && (
          <ChangeRow label="Types">
            {change.types[0].map((type) => <Type key={type} type={type} />)}<Then />{change.types[1].map((type) => <Type key={type} type={type} />)}
          </ChangeRow>
        )}
        {change.stats && (
          <ChangeRow label="Base stats">
            {STAT_ORDER.filter((index) => change.stats![0][index] !== change.stats![1][index]).map((index) => {
              const [before, after] = [change.stats![0][index], change.stats![1][index]];
              return <span key={index} className={after > before ? gain : loss}>{STAT_NAMES[index]} {before} → {after} ({after > before ? "+" : ""}{after - before})</span>;
            })}
            <span className="text-muted">Total {change.stats[0].reduce((a, b) => a + b, 0)} → {change.stats[1].reduce((a, b) => a + b, 0)}</span>
          </ChangeRow>
        )}
        {plain("Abilities", change.abilities, (list: number[]) => [...new Set(list)].map(abilityName).join(" / ") || "None")}
        {plain("Catch rate", change.catch)}
        {plain("Base exp", change.exp)}
        {plain("EV yield", change.yield, evs)}
        {plain("Held items", change.items, (list: number[]) => [...new Set(list.filter(Boolean))].map(itemName).join(", ") || "None")}
        {plain("Gender", change.gender, genderText)}
        {plain("Growth", change.growth)}
        {plain("Egg groups", change.eggs, (list: string[]) => list.join(" · ") || "None")}
        {plain("Friendship", change.friendship)}
        {plain("Egg cycles", change.cycles)}
        {plain("Evolution", change.evolves, evolution)}
        {change.learns && (
          <ChangeRow label="Level-up moves">
            {change.learns.added.map(([level, move]) => <span key={`+${level}-${move}`} className={gain}>+ Lv {level} {moveName(move)}</span>)}
            {change.learns.removed.map(([level, move]) => <span key={`-${level}-${move}`} className={loss}>− Lv {level} {moveName(move)}</span>)}
          </ChangeRow>
        )}
        {change.machines && (
          <ChangeRow label="TMs and HMs">
            {change.machines.added.map((machine) => <span key={`+${machine}`} className={gain}>+ {machineName(machine)}</span>)}
            {change.machines.removed.map((machine) => <span key={`-${machine}`} className={loss}>− {machineName(machine)}</span>)}
          </ChangeRow>
        )}
        {change.egg && (
          <ChangeRow label="Egg moves">
            {change.egg.added.map((move) => <span key={`+${move}`} className={gain}>+ {moveName(move)}</span>)}
            {change.egg.removed.map((move) => <span key={`-${move}`} className={loss}>− {moveName(move)}</span>)}
          </ChangeRow>
        )}
        {moveRows.map((move) => {
          const [before, after] = dex.changes!.moves[String(move)];
          return (
            <ChangeRow key={move} label={`Move: ${before[0]}`}>
              {parts.map((part, index) => {
                const [was, now] = index === 0 ? [before[0], after[0]] : [before[index], after[index]];
                return was !== now && (
                  <span key={part} className="flex items-center gap-1">
                    <span className="text-muted">{part}</span>{String(was ?? "—")}<Then />{String(now ?? "—")}
                  </span>
                );
              })}
            </ChangeRow>
          );
        })}
      </ul>
    </section>
  );
}

const STAT_KEYS = ["hp", "attack", "defense", "speed", "sp_attack", "sp_defense"] as const;

/** A label and what it says, one line of a Pokémon's facts. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="whitespace-nowrap rounded bg-raised px-1.5 text-center text-sm leading-5 text-muted">{label}</dt>
      <dd className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-2">{children}</dd>
    </>
  );
}

/** One of your (or your partner's) Pokémon of this species, as a card: who it is and how it is doing at the top, its nature,
    ability and item beside its stats, its moves below, and its link at the foot. */
/** What a wild Pokémon of a species may hold, and how often: the same item twice is always held; otherwise the first half the time and the second a twentieth. */
function wildHolds([first, second]: number[]): [number, number][] {
  if (first && first === second) return [[first, 100]];
  return ([[first, 50], [second, 5]] as [number, number][]).filter(([item]) => item);
}

function YourMon({ dex, mon, look, onOpenMove, onOpenItem, onPair, onLink }: {
  dex: Dex; mon: Pokemon; look: (item: number) => { name: string; picture: string };
  onOpenMove: (move: number) => void; onOpenItem: (item: number) => void; onPair: (bond: string) => void; onLink: (key: string) => void;
}) {
  const { state, settings, dispatch } = usePreview();
  const solo = isSolo(state);
  const [asking, setAsking] = useState(false);
  const bond = solo ? undefined : bondFor(state, mon.key);
  const fallen = solo ? bondFor(state, mon.key)?.fallen : bond?.fallen;
  const partner = bond ? state.mons[bond.mine === mon.key ? bond.theirs : bond.mine] : undefined;
  const byName = new Map(Object.entries(dex.moves).map(([number, move]) => [squash(move[0]), Number(number)]));
  const held = mon.held_item ? Object.entries(dex.items).find(([, name]) => squash(name) === squash(mon.held_item!))?.[0] : undefined;
  const raises = mon.nature_raises ? STAT_NAMES[STAT_KEYS.indexOf(mon.nature_raises)] : undefined;
  const lowers = mon.nature_lowers ? STAT_NAMES[STAT_KEYS.indexOf(mon.nature_lowers)] : undefined;
  const showStats = !!mon.ivs && !!mon.evs && (settings.showIvs || settings.showEvs);
  return (
    <div className="overflow-hidden rounded-xl border-2 border-soul bg-white">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b-2 border-soul bg-soul-soft px-3 py-1.5">
        <PetSprite mon={mon} className="size-16" itemClass="size-6" />
        <div className="min-w-0 flex-1 basis-40">
          <p className="flex items-center gap-2 text-2xl"><PetName mon={mon} /><Gender mon={mon} /></p>
          <p className="text-muted">Lv {mon.level} · {placeText(mon)}</p>
        </div>
        <div className="w-full max-w-60 sm:w-60"><Health mon={mon} /></div>
      </div>

      <div className="grid gap-x-5 gap-y-3 p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] content-start items-center gap-x-2 gap-y-1.5">
          <Fact label="Nature">
            <span>{mon.nature}</span>
            {raises && lowers
              ? <span className="flex gap-x-2 text-sm"><span className="stat-up">▲{raises}</span><span className="stat-down">▼{lowers}</span></span>
              : <span className="text-sm text-muted">no stat changes</span>}
          </Fact>
          <Fact label="Ability"><span className="text-[#2a4fa3]">{mon.ability}</span></Fact>
          <Fact label="Item">
            {mon.held_item
              ? <button type="button" disabled={held === undefined} title={`Find ${mon.held_item} on the Items tab`} onClick={() => held !== undefined && onOpenItem(Number(held))}
                  className="flex items-center gap-1 rounded-md text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4 hover:bg-[#2a4fa3]/10">
                  <ItemIcon name={held !== undefined ? look(Number(held)).picture : mon.held_item} className="size-5" held />{held !== undefined ? look(Number(held)).name : mon.held_item}
                </button>
              : <span className="text-muted">None</span>}
          </Fact>
          {mon.friendship != null && settings.showFriendship && <Fact label="Friendship"><span className="tabular-nums">{mon.friendship}</span><span className="text-sm text-muted">of 255</span></Fact>}
          <Fact label="Met"><span className="min-w-0">{mon.met_location}, Lv {mon.met_level}</span></Fact>
        </dl>

        {showStats && (
          <table className="w-full table-fixed border-collapse self-start">
            <caption className="sr-only">Individual and effort values</caption>
            <thead>
              <tr className="text-sm text-muted">
                <th scope="col" className="w-[28%] pb-0.5 text-left font-normal">Stat</th>
                {settings.showIvs && <th scope="col" className="pb-0.5 text-left font-normal">IV</th>}
                {settings.showEvs && <th scope="col" className="w-12 pb-0.5 text-right font-normal">EV</th>}
              </tr>
            </thead>
            <tbody>
              {STAT_ORDER.map((index) => {
                const key = STAT_KEYS[index];
                const tone = key === mon.nature_raises ? "stat-up" : key === mon.nature_lowers ? "stat-down" : "";
                const iv = mon.ivs![key];
                const ev = mon.evs![key];
                return (
                  <tr key={key} className="border-t border-line leading-6">
                    <th scope="row" className={`whitespace-nowrap text-left font-normal ${tone}`}>{STAT_NAMES[index]}{tone && <span aria-hidden>{tone === "stat-up" ? "▲" : "▼"}</span>}</th>
                    {settings.showIvs && (
                      <td>
                        <span className="flex items-center gap-1.5 pr-2">
                          <span aria-hidden className="h-2 min-w-0 flex-1 overflow-hidden rounded-sm bg-line">
                            <span className={`block h-full ${iv === 31 ? "bg-[#f0a81c]" : "bg-[#3f93d2]"}`} style={{ width: `${(100 * iv) / 31}%` }} />
                          </span>
                          <span className="w-6 text-right tabular-nums">{iv}</span>
                        </span>
                      </td>
                    )}
                    {settings.showEvs && <td className={`text-right tabular-nums ${ev ? "" : "text-muted"}`}>{ev}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {mon.moves.length > 0 && (
        <div className="space-y-1 border-t-2 border-line px-3 py-2">
          <MoveHead lead={false} />
          <ul className="space-y-1">
            {mon.moves.map((name) => byName.has(squash(name))
              ? <MoveRow onOpen={onOpenMove} key={name} dex={dex} move={byName.get(squash(name))!} />
              : <li key={name} className="rounded-lg border-2 border-line bg-white px-2 py-0.5">{name}</li>)}
          </ul>
        </div>
      )}

      {solo ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-soul bg-soul-soft px-3 py-1.5">
          <p className="flex min-w-0 items-center gap-2">
            <Icon name="grave" className="size-5 text-soul" />
            <span className="min-w-0 truncate">{fallen ? <span className="text-bad">Fallen</span> : <span className="text-muted">Still alive</span>}</span>
          </p>
          {fallen
            ? <Button className="py-0!" onClick={() => dispatch({ type: "revive", id: gameKey(mon.key) })}>Bring back</Button>
            : !state.rules.autoFall && (
              <span className="relative">
                <Button data-confirm-toggle aria-expanded={asking} className="py-0!" onClick={() => setAsking(!asking)}>
                  <Icon name="grave" />Mark as fallen
                </Button>
                {asking && (
                  <Confirm side="above" action="Mark" cancel="Cancel" onCancel={() => setAsking(false)}
                    onConfirm={() => { dispatch({ type: "fall", id: gameKey(mon.key) }); setAsking(false); }} />
                )}
              </span>
            )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-soul bg-soul-soft px-3 py-1.5">
          <p className="flex min-w-0 items-center gap-2">
            {partner && <PetSprite mon={partner} className="size-9" itemClass="size-4" />}
            <span className="min-w-0 truncate">{partner ? <><span className="text-soul">{bond!.fallen ? "Fell with " : "Linked with "}</span>{partner.nickname}</> : <span className="text-muted">Not linked yet</span>}</span>
          </p>
          {bond
            ? <Button className="py-0!" onClick={() => onPair(bond.id)}><Icon name="link" />Open its pair</Button>
            : <Button variant="primary" className="py-0!" onClick={() => onLink(mon.key)}><Icon name="link" />Link it…</Button>}
        </div>
      )}
    </div>
  );
}

export function SpeciesSheet({ focus, onClose }: { focus: SpeciesFocus; onClose: () => void }) {
  const { state, motion, openArea, openItem, openSpecies, openBond, openLinker, openMoves, openMove, openItemPage } = usePreview();
  const solo = isSolo(state);
  const { map } = useMapPack(state.game);
  const pack = map?.pack;
  const dex = pack?.dex;
  const base: DexSpecies | undefined = dex?.species[String(focus.species)];
  // Deoxys, Wormadam, Giratina, Shaymin and Rotom have forms with their own stats, types, abilities and moves: one is chosen at a time,
  // and a new Pokémon starts on its first.
  const formsOf = dex?.forms?.[String(focus.species)];
  // One of your Pokémon opens on the form it is in (the game numbers them the way this list does: Rotom's Wash is 2, Giratina's Origin 1).
  const startForm = formsOf && focus.mon?.form && focus.mon.form <= formsOf.forms.length ? focus.mon.form : 0;
  const [formAt, setFormAt] = useState(startForm);
  useEffect(() => setFormAt(startForm), [focus.species, focus.mon?.key, startForm]);
  const form = formsOf && formAt > 0 ? formsOf.forms[formAt - 1] : undefined;
  const one: DexSpecies | undefined = base && form
    ? { ...base, stats: form.stats, types: form.types, abilities: form.abilities, learns: form.learns, machines: form.machines } : base;
  const places = useMemo(() => (pack ? wherePokemon(pack, focus.species) : []), [pack, focus.species]);
  const roams = useMemo(() => (pack ? roamingOf(pack, focus.species) : undefined), [pack, focus.species]);
  const root = useMemo(() => (dex ? rootOf(dex, focus.species) : focus.species), [dex, focus.species]);
  const [chosen, setTab] = useState<"level" | "tms" | "hms" | "egg">("level");
  // Three places to start with; the rest open on request. A new Pokémon starts closed again.
  const [allPlaces, setAllPlaces] = useState(false);
  useEffect(() => setAllPlaces(false), [focus.species]);
  // The items that lie somewhere in the game, whose evolution pills open the map.
  const onTheMap = useMemo(() => new Set(pack ? groundItems(pack).map((one) => squash(one.name)) : []), [pack]);
  // An ability a Pokémon has in both slots is one ability.
  const abilities = one ? [...new Set(one.abilities)] : [];
  // Egg moves are listed under the first stage of a line, so an evolved Pokémon shows its line's.
  const eggMoves = dex ? dex.species[String(root)]?.egg ?? [] : [];
  const tab = chosen === "egg" && !eggMoves.length ? "level" : chosen;
  const total = one ? one.stats.reduce((sum, value) => sum + value, 0) : 0;
  // A ROM hack's changes to this Pokémon (and to the moves it learns) get a tab of their own.
  const updates = dex && one ? countUpdates(dex, focus.species, one, eggMoves) : 0;
  const [view, setView] = useState<"details" | "updates">("details");
  const shown = updates > 0 ? view : "details";
  const mon = focus.mon;
  // Legendary and Mythical pages are dressed up (a coloured panel, a glow, sparkles); a pseudo-legendary one only has the edge and the label.
  const flair = one?.rarity && one.rarity !== "pseudo" ? one.rarity : undefined;
  // An ability's link to a group of moves closes this page and shows them on the Moves tab.
  const goToMoves = (title: string, moves: number[]) => { onClose(); openMoves(title, moves); };
  // Clicking a move of this Pokémon opens that move's page over this one, so several can be looked at in a row.
  const showMove = (move: number) => openMove(move);
  // An item's name and picture, and a click on one opens its page over this one (this Pokémon's page stays underneath).
  const look = (item: number) => pack ? itemLook(pack, item) : { name: `Item ${item}`, picture: "" };
  const showItem = (item: number) => openItemPage(item);
  // Whether to show what abilities do outside battle (remembered), and whether any of this Pokémon's abilities does anything there.
  const [field, setField] = useRemembered("ability-field", "off", ["off", "on"] as const);
  const hasField = !!dex?.abilityField && [...(one?.abilities ?? []), ...(one?.hidden ?? [])].some((ability) => dex.abilityField![String(ability)]);
  // The neighbours in the game's own order, going round at the ends.
  const count = dex ? Object.keys(dex.species).length : 0;
  const before = count ? (focus.species + count - 2) % count + 1 : focus.species;
  const after = count ? focus.species % count + 1 : focus.species;
  useEffect(() => {
    if (!count) return;
    const step = (event: KeyboardEvent) => {
      if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if ((event.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      // Another window open over this page (a move's) keeps the arrow keys to itself.
      if (document.querySelectorAll("dialog[open]").length > 1) return;
      event.preventDefault();
      openSpecies({ species: event.key === "ArrowLeft" ? before : after });
    };
    window.addEventListener("keydown", step);
    return () => window.removeEventListener("keydown", step);
  }, [count, before, after, openSpecies]);

  const body = !pack ? <Loading kind="bare" label="Loading" />
    : !dex || !one ? <p className="p-6 text-center">This game's data doesn't have the Pokémon pages yet. Rebuild its map pack.</p>
    : (
      <div className="space-y-4 px-4 py-[15px]">
        <div className={`flex items-center gap-5 pr-8 max-sm:flex-col max-sm:pr-0 ${flair ? `rounded-2xl border-2 p-3 ${RARITY[flair].head}` : ""}`}>
          <div className="flex shrink-0 flex-col items-center gap-1">
            {/* It moves as soon as the page opens. */}
            <SpeciesArt id={form?.art ?? focus.species} form={formsOf ? undefined : focus.mon?.form} types={one.types} className="size-44" animate={motion} rarity={flair} />
            <p className="flex items-center gap-2 text-muted">
              {[before, after].map((target, index) => (
                <button key={target} type="button" onClick={() => openSpecies({ species: target })} style={{ order: index ? 2 : 0 }}
                  aria-label={`${dex.species[String(target)]?.name ?? ""}, ${index ? "next" : "previous"} Pokémon`} title={`${dex.species[String(target)]?.name ?? ""} (${index ? "right" : "left"} arrow key)`}
                  className="grid size-7 place-items-center rounded-md border-2 border-line bg-white text-ink hover:border-ink"><Icon name={index ? "right" : "left"} className="size-4" /></button>
              ))}
              <span style={{ order: 1 }}>#{String(focus.species).padStart(3, "0")}</span>
            </p>
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2 max-sm:justify-center">
              <h2 className={`text-4xl ${flair ? `bg-gradient-to-r bg-clip-text text-transparent [text-shadow:none] ${RARITY[flair].name}` : ""}`}>{one.name}</h2>
              <span className="flex gap-1">{one.types.map((type) => <Type key={type} type={type} />)}</span>
              {one.rarity && <Rarity kind={one.rarity} />}
            </div>
            {formsOf && (
              <Choices label="Form" value={String(formAt)} onChange={(id) => setFormAt(Number(id))} tight
                options={[["0", formsOf.base], ...formsOf.forms.map((one, index) => [String(index + 1), one.name.replace(/ Rotom$/, "")] as const)]} />
            )}
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
              <dt className="text-muted">Gender</dt><dd>{genderText(one.gender)}</dd>
              <dt className="text-muted">Growth</dt><dd>{one.growth}</dd>
              <dt className="text-muted">Egg groups</dt><dd>{one.eggs.join(" · ") || "—"}</dd>
              <dt className="text-muted">Catch rate</dt><dd>{one.catch}</dd>
              <dt className="text-muted">Base exp</dt><dd>{one.exp}</dd>
              <dt className="text-muted">Friendship</dt><dd>{one.friendship}</dd>
              <dt className="text-muted">EVs</dt>
              <dd>{one.yield.map((amount, index) => amount ? `+${amount} ${STAT_NAMES[index]}` : "").filter(Boolean).join(", ") || "—"}</dd>
              <dt className="text-muted">Holds</dt>
              {/* What a wild one may hold with the chance of each, all on one line; a click opens the item's page over this one. */}
              <dd className="flex flex-nowrap items-center gap-3 overflow-hidden whitespace-nowrap">
                {wildHolds(one.items).length
                  ? wildHolds(one.items).map(([item, chance]) => (
                    <button key={item} type="button" title={`${dex.items[String(item)]}: open its page`} onClick={() => showItem(item)}
                      className="flex shrink-0 items-center gap-1 rounded-md px-1 text-[#2a4fa3] hover:bg-[#2a4fa3]/10"><ItemIcon name={dex.items[String(item)] ?? ""} className="size-5" held /><span className="underline decoration-dotted decoration-2 underline-offset-4">{dex.items[String(item)]}</span><span className="text-muted">{chance}%</span></button>))
                  : "—"}
              </dd>
            </dl>
          </div>
        </div>

        {updates > 0 && (
          <div role="group" aria-label="What to show" className="flex w-fit gap-1 rounded-lg border-2 border-ink bg-white p-0.5">
            {([["details", "Details"], ["updates", `Updates ${updates}`]] as const).map(([id, text]) => (
              <button key={id} type="button" aria-pressed={shown === id} onClick={() => setView(id)}
                className={`rounded-md px-2.5 py-0.5 ${shown === id ? "bg-ink text-white" : "text-muted hover:bg-raised"}`}>{text}</button>
            ))}
          </div>
        )}

        {shown === "updates" && <Updates dex={dex} id={focus.species} one={one} eggMoves={eggMoves} />}

        {shown === "details" && focus.set && (
          <Section title="Used here">
            <p className="rounded-xl border-2 border-[#e0a800] bg-warn-soft p-2">
              Level {focus.set.level}
              {focus.set.item ? ` · holding ${dex.items[String(focus.set.item)] ?? "an item"}` : ""}
              {focus.set.ability ? ` · ${dex.abilities[String(focus.set.ability)] ?? ""}` : ""}
              {natureInfo(focus.set.nature) ? ` · ${natureInfo(focus.set.nature)!.text} nature` : ""}
            </p>
            {focus.set.moves.filter(Boolean).length > 0 && (
              <ul className="space-y-1">{focus.set.moves.filter(Boolean).map((move) => <MoveRow onOpen={showMove} key={move} dex={dex} move={move} />)}</ul>
            )}
          </Section>
        )}

        {shown === "details" && mon && (
          <Section title={solo || ownerOf(mon.key) === "mine" ? "Yours" : `${PARTNER}'s`}>
            <YourMon dex={dex} mon={mon} look={look} onOpenMove={showMove} onOpenItem={showItem}
              onPair={(id) => { onClose(); openBond(id); }} onLink={(key) => { onClose(); openLinker(key); }} />
          </Section>
        )}

        {shown === "details" && <>
        <Section title="Base stats">
          <ul className="space-y-1.5">
            {STAT_ORDER.map((index) => {
              const value = one.stats[index];
              const tier = tierOf(value);
              return (
                <li key={index} className="grid grid-cols-[5.5rem_2.75rem_minmax(0,1fr)] items-center gap-2" title={`${STAT_NAMES[index]}: ${value} (${tier.name})`}>
                  <span className="text-muted">{STAT_NAMES[index]}</span>
                  <span className="text-right text-lg tabular-nums leading-none" style={{ color: tier.text }}>{value}</span>
                  <span className="relative h-3.5 overflow-hidden rounded-full bg-line">
                    <span className="block h-full rounded-full shadow-[inset_0_-3px_0_#00000026]"
                      style={{ width: `${Math.min(100, (value / 200) * 100)}%`, background: `linear-gradient(90deg, color-mix(in srgb, ${tier.fill} 70%, white), ${tier.fill})` }} />
                  </span>
                </li>
              );
            })}
            <li className="grid grid-cols-[5.5rem_2.75rem_minmax(0,1fr)] items-center gap-2 border-t-2 border-line pt-1">
              <span>Total</span>
              <span className="text-right text-lg tabular-nums leading-none" style={{ color: totalTier(total).text }}>{total}</span>
              <span />
            </li>
          </ul>
        </Section>

        <Section title="Abilities" aside={hasField && (
          <button type="button" aria-pressed={field === "on"} onClick={() => setField(field === "on" ? "off" : "on")}
            className="rounded-md border-2 border-ink bg-white px-2 text-sm normal-case leading-5 tracking-normal hover:bg-raised aria-pressed:bg-ink aria-pressed:text-white">
            {field === "on" ? "Hide" : "Show"} non-combat effects
          </button>
        )}>
          <ul className="grid gap-2 sm:grid-cols-2">
            {abilities.map((ability) => <AbilityCard key={ability} dex={dex} ability={ability} label="Ability" level={mon?.level ?? focus.set?.level} field={field === "on"} onOpenMoves={goToMoves} look={look} onOpenItem={showItem} />)}
            {/* Only games with hidden abilities have any. */}
            {(one.hidden ?? []).map((ability) => <AbilityCard key={`h-${ability}`} dex={dex} ability={ability} label="Hidden ability" level={mon?.level ?? focus.set?.level} field={field === "on"} onOpenMoves={goToMoves} look={look} onOpenItem={showItem} />)}
          </ul>
        </Section>

        <Section title="Evolution">
          {/* A gradient of the line's first type colour, with a big pale Poké Ball in the corner. */}
          <div className="relative overflow-hidden rounded-xl border-2 p-3"
            style={{ background: `radial-gradient(ellipse at 8% 0%, color-mix(in srgb, ${colorOf(dex.species[String(root)]?.types[0])} 38%, white), transparent 65%), linear-gradient(135deg, color-mix(in srgb, ${colorOf(dex.species[String(root)]?.types[0])} 10%, #f7faff), color-mix(in srgb, ${colorOf(dex.species[String(root)]?.types[0])} 30%, #e4ecfa))`,
              borderColor: `color-mix(in srgb, ${colorOf(dex.species[String(root)]?.types[0])} 45%, white)` }}>
            <Pokeball className="pointer-events-none absolute -bottom-12 -right-10 size-48 opacity-[0.08]" />
            <FitWidth>
              <EvolutionTree dex={dex} id={root} current={focus.species} chars={longestName(dex, root)} onPick={(id) => openSpecies({ species: id })}
                links={{
                  item: (item) => onTheMap.has(squash(item)) ? () => { onClose(); openItem(item); } : undefined,
                  place: (place) => pack!.areas.some((area) => area.name === place) ? () => { onClose(); openArea(place); } : undefined,
                }} />
            </FitWidth>
          </div>
          {dex.species[String(root)]?.evolves.length === 0 && <p className="text-muted">Does not evolve.</p>}
        </Section>

        <Section title="Where to find it">
          {places.length || roams ? (
            <ul className="space-y-1">
              {/* One that roams (Mesprit, Cresselia, the three birds) has no place to open: a row of its own, with when it starts roaming. */}
              {roams && (
                <li className="rounded-lg border-2 border-line bg-white px-1.5 py-1">
                  <div className="flex items-center gap-2">
                    <span className="w-64 shrink-0 max-sm:w-40" title="It has no place of its own: it roams the region, on routes and on water, and is met wherever it turns up.">
                      <span className="area-plate area-route area-plate-slim pointer-events-none w-full"><NavIcon name="grass" className="size-5 shrink-0" /><span className="area-name">Roams the region</span></span>
                    </span>
                    <Chip className="bg-raised text-muted">Roaming</Chip>
                    <span className="ml-auto min-w-24 shrink-0 whitespace-nowrap text-right tabular-nums text-muted">Lv {roams.low === roams.high ? roams.low : `${roams.low}–${roams.high}`}</span>
                    <span className="w-12 shrink-0" />
                  </div>
                  <ul className="mt-1 border-l-[3px] border-[#9cc3e6] pl-2 text-muted">
                    <li>It has no place of its own: it roams the routes and the water.</li>
                    {describeConditions(roams.conditions).map((parts, index) => <li key={index}><Condition map={map!} parts={parts} /></li>)}
                  </ul>
                </li>
              )}
              {(allPlaces ? places : places.slice(0, 3)).map((place, index) => (
                <li key={`${place.area}-${place.method}-${index}`} className="rounded-lg border-2 border-line bg-white px-1.5 py-1">
                  <div className="flex items-center gap-2">
                  {/* The plate of the place itself (its scenery and icon are the place's, whatever way the Pokémon is got there), always the same width. */}
                  <span className="w-64 shrink-0 max-sm:w-40">
                    <AreaPlate name={place.name} slim fill onOpen={() => { onClose(); openArea(place.name); }} />
                  </span>
                  <Chip className="bg-raised text-muted">{place.method}</Chip>
                  <span className="ml-auto min-w-24 shrink-0 whitespace-nowrap text-right tabular-nums text-muted">Lv {place.low === place.high ? place.low : `${place.low}–${place.high}`}</span>
                  <span className="w-12 shrink-0 whitespace-nowrap text-right tabular-nums">{place.chance ? `${place.chance}%` : ""}</span>
                  </div>
                  {place.note && <div className="mt-1 border-l-[3px] border-[#9cc3e6] pl-2"><ItemNote note={place.note} /></div>}
                </li>
              ))}
              {places.length > 3 && (
                <li>
                  <Button className="w-full py-0!" aria-expanded={allPlaces} onClick={() => setAllPlaces(!allPlaces)}>
                    {allPlaces ? "Show fewer places" : `Show ${places.length - 3} more place${places.length - 3 === 1 ? "" : "s"}`}
                  </Button>
                </li>
              )}
            </ul>
          ) : <p className="text-muted">Not found in the wild in this game: it comes from evolving, a gift, a trade or an event.</p>}
        </Section>
        <Section title="Moves">
          <div role="group" aria-label="Kind of move" className="flex w-fit gap-1 rounded-lg border-2 border-ink bg-white p-0.5">
            {([["level", "Level up"], ["tms", "TMs"], ["hms", "HMs"], ["egg", "Egg moves"]] as const).filter(([id]) => id !== "egg" || eggMoves.length > 0).map(([id, text]) => (
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
                className={`rounded-md px-2.5 py-0.5 ${tab === id ? "bg-ink text-white" : "text-muted hover:bg-raised"}`}>{text}</button>
            ))}
          </div>
          {form?.formMove && dex.moves[String(form.formMove)] && (
            <p className="flex flex-wrap items-center gap-x-1.5 rounded-lg bg-[#fff4cc] px-2 py-0.5">
              <span>In this form it also knows</span>
              <button type="button" onClick={() => showMove(form.formMove!)} title={`Open ${dex.moves[String(form.formMove)][0]}`}
                className="rounded-md px-1 text-[#2a4fa3] underline decoration-dotted decoration-2 underline-offset-4 hover:bg-[#2a4fa3]/10">{dex.moves[String(form.formMove)][0]}</button>
              <span className="text-muted">(it takes the place of one of its moves).</span>
            </p>
          )}
          <MoveHead />
          <ul className="space-y-1">
            {tab === "egg" && eggMoves.map((move) => <MoveRow onOpen={showMove} key={move} dex={dex} move={move} lead="Egg" />)}
            {tab === "level" && one.learns.map(([level, move], index) => <MoveRow onOpen={showMove} key={`${level}-${move}-${index}`} dex={dex} move={move} lead={level} />)}
            {tab === "tms" && one.machines.filter((machine) => machine <= 92).map((machine) => (
              <MoveRow onOpen={showMove} key={machine} dex={dex} move={dex.machines[machine - 1]} lead={`TM${String(machine).padStart(2, "0")}`} />))}
            {tab === "hms" && one.machines.filter((machine) => machine > 92).map((machine) => (
              <MoveRow onOpen={showMove} key={machine} dex={dex} move={dex.machines[machine - 1]} lead={`HM${String(machine - 92).padStart(2, "0")}`} />))}
            {(tab === "tms" || tab === "hms") && !one.machines.some((machine) => (tab === "tms") === (machine <= 92)) && <li className="text-muted">{tab === "tms" ? "Learns no TMs." : "Learns no HMs."}</li>}
          </ul>
        </Section>
        </>}

      </div>
    );

  return (
    <Dialog label={one?.name ?? "Pokémon"} onClose={onClose}
      className={`m-auto max-h-none w-[min(58rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-2xl border-[3px]! bg-surface! text-ink! ${one?.rarity ? RARITY[one.rarity].dialog : "border-ink!"}`}>
      <div className="no-scrollbar relative max-h-[calc(100dvh-2.5rem)] overflow-y-auto">
        {/* The Pokémon's first type colour across the top, fading down into nothing: all gradient, never solid. It sits behind the page. */}
        {one && <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-28"
          style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${lineColor(one.types[0])} 78%, transparent) 0%, color-mix(in srgb, ${lineColor(one.types[0])} 26%, transparent) 45%, transparent 100%)` }} />}
        {/* Over the corner of the page instead of in a row of its own, so the top has no more room than the bottom. */}
        <div className="pointer-events-none sticky top-0 z-10 h-0">
          <span className="pointer-events-auto absolute right-2 top-2"><Button variant="quiet" aria-label="Close" onClick={onClose}><Icon name="close" /></Button></span>
        </div>
        {body}
      </div>
    </Dialog>
  );
}

/** One Pokémon of the tab. It moves while the pointer (or the keyboard) is on it; a Legendary one has a gold edge, a Mythical one a purple edge, a pseudo-legendary one a steel-blue edge (and nothing else). */
function TabCard({ number, one }: { number: string; one: DexSpecies }) {
  const { motion, openSpecies } = usePreview();
  const [near, setNear] = useState(false);
  return (
    <LazyItem height="11rem" className="w-full max-w-48" style={{ contentVisibility: "auto", containIntrinsicSize: "auto 11rem" }}>
      <button type="button" onClick={() => openSpecies({ species: Number(number) })}
        onPointerEnter={() => setNear(true)} onPointerLeave={() => setNear(false)} onFocus={() => setNear(true)} onBlur={() => setNear(false)}
        className={`panel flex w-full flex-col items-center gap-0.5 p-2 text-center hover:border-ink ${one.rarity ? RARITY[one.rarity].cardEdge : ""}`}>
        <SpeciesArt id={Number(number)} types={one.types} className="size-24" animate={motion && near} lazy />
        <span className="text-muted">#{number.padStart(3, "0")}</span>
        <span className="w-full truncate text-lg leading-tight">{one.name}</span>
        <span className="flex justify-center gap-1">{one.types.map((kind) => <Type key={kind} type={kind} className="h-4 w-12" />)}</span>
      </button>
    </LazyItem>
  );
}

/** The Pokémon tab: every Pokémon of the game, found by name, number, type, ability, move or place. */
export function PokemonTab({ map }: { map: LoadedMap }) {
  const dex = map.pack.dex;
  const [search, setSearch] = useState("");
  const [type, setType] = useState<string | null>(null);

  // What the search looks through is worked out the first time something is typed, not as the page opens (the words of every Pokémon, and where each is found: about 25 ms nobody needs
  // until they search).
  const searched = useRef(false);
  if (search.trim()) searched.current = true;
  const wanted = searched.current;
  // Where each one is found, so a place name finds them too.
  const found = useMemo(() => {
    const by = new Map<string, string>();
    if (!dex || !wanted) return by;
    for (const number of Object.keys(dex.species)) by.set(number, [...wherePokemon(map.pack, Number(number)).map((place) => place.name), ...(roamingOf(map.pack, Number(number)) ? ["roaming"] : [])].join("\n").toLowerCase());
    return by;
  }, [map.pack, dex, wanted]);
  const words = useMemo(() => {
    const by = new Map<string, string>();
    if (!dex || !wanted) return by;
    for (const [number, one] of Object.entries(dex.species)) {
      by.set(number, [
        one.name, `#${number}`, number, ...one.types, ...one.abilities.map((a) => dex.abilities[String(a)] ?? ""),
        ...one.items.map((item) => dex.items[String(item)] ?? ""), one.rarity === "pseudo" ? "pseudo-legendary pseudo" : one.rarity ?? "",
        ...one.learns.map(([, move]) => dex.moves[String(move)]?.[0] ?? ""), ...one.machines.map((m) => dex.moves[String(dex.machines[m - 1])]?.[0] ?? ""),
      ].join("\n").toLowerCase());
    }
    return by;
  }, [dex, wanted]);

  if (!dex) return <p role="status" className="panel mx-auto max-w-xl p-6 text-center">This game's data doesn't have the Pokémon pages yet. Rebuild its map pack.</p>;
  const query = search.trim().toLowerCase();
  // What was typed, exactly; if nothing has it, allowing for a typing slip.
  const pick = (loose: boolean) => Object.entries(dex.species).filter(([number, one]) => (!type || one.types.includes(type))
    && (!query || (loose ? fuzzyIncludes(words.get(number)!, query) || fuzzyIncludes(found.get(number)!, query)
      : words.get(number)!.includes(query) || found.get(number)!.includes(query))));
  const exact = pick(false);
  const shown = query && !exact.length ? pick(true) : exact;
  const types = Object.keys(TYPE_COLORS);

  return (
    <div className="space-y-3">
      {/* Two rows that never rearrange: the search with a count of a set width, then the types. */}
      <div className="panel space-y-1.5 px-2 py-1.5">
        <div className="flex items-center gap-2">
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search Pokémon"
            placeholder="Name, number, type, ability, move, held item, legendary or place" className="min-w-0 flex-1 rounded-md border-2 border-ink bg-white px-2 py-0.5 text-ink" />
          <span className="w-32 shrink-0 whitespace-nowrap text-right tabular-nums text-muted">{shown.length} of {Object.keys(dex.species).length}</span>
        </div>
        <div role="group" aria-label="Type" className="flex flex-wrap gap-1">
          {types.map((one) => (
            <button key={one} type="button" aria-pressed={type === one} onClick={() => setType(type === one ? null : one)}
              title={type === one ? `${one}: showing only this type. Click to show all.` : one}
              className={`flex rounded-md border-2 p-px transition ${type === one ? "scale-110 border-ink bg-white shadow-[0_0_0_3px_#ffd23f,0_3px_0_#10182c66]" : type ? "border-transparent opacity-40 hover:opacity-100" : "border-transparent hover:border-line"}`}>
              <Type type={one} className="h-5 w-12" />
            </button>
          ))}
        </div>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] justify-items-center gap-2">
        {shown.map(([number, one]) => <TabCard key={number} number={number} one={one} />)}
        {!shown.length && <li className="col-span-full text-muted">Nothing matches.</li>}
      </ul>
    </div>
  );
}

/** The tab, once the map pack has loaded. */
export function Pokemon() {
  const { state } = usePreview();
  const { map, problem } = useMapPack(state.game);
  if (!map) return <Loading label="Loading the Pokémon" problem={problem} />;
  return <PokemonTab map={map} />;
}
