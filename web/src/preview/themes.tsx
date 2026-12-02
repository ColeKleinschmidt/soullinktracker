// The banner's moving designs, grouped by game. All the scenery is drawn here.
import type { Settings } from "./settings";

type Particles = "stars" | "snow" | "leaves" | "embers" | "bubbles" | "sparkles" | "diamonds"
  | "pearls" | "feathers" | "petals" | "shards" | "orbs" | "confetti" | "rain";
type Scenery = "city" | "mountains" | "forest" | "pagoda" | "sea" | "ruins" | "castle";

export interface Theme {
  id: string;
  name: string;
  /** The sky, from one side to the other. It loops back to the start. */
  sky: [string, string, string, string];
  /** The three flowing ribbons, back to front. In a route design, the hills and road. */
  ribbons: [string, string, string];
  particles?: Particles;
  /** A skyline along the bottom, in this color. */
  scenery?: [Scenery, string];
  /** Hills and a road scrolling past. */
  ride?: boolean;
}

export interface BannerGroup {
  id: string;
  name: string;
  /** The game's own two colors, for its heading. */
  colors: [string, string];
  themes: Theme[];
}

const theme = (id: string, name: string, sky: Theme["sky"], ribbons: Theme["ribbons"],
  more: Pick<Theme, "particles" | "scenery" | "ride"> = {}): Theme => ({ id, name, sky, ribbons, ...more });

const group = (id: string, name: string, colors: BannerGroup["colors"], themes: Theme[]): BannerGroup =>
  ({ id, name, colors, themes });

export const GAME_GROUPS: BannerGroup[] = [
  group("diamond", "Pokémon Diamond", ["#3f5fa8", "#a8c8ff"], [
    theme("temporal", "Temporal Tower", ["#0a1440", "#27479c", "#16235c", "#3565b8"], ["#8fd0ff", "#ffffff", "#5f8fe0"], { particles: "diamonds", scenery: ["ruins", "#0a1030"] }),
    theme("acuity", "Lake Acuity", ["#1d3f6e", "#5f96c9", "#9cc6e6", "#35679c"], ["#e6f6ff", "#bfe4ff", "#ffffff"], { particles: "snow", scenery: ["mountains", "#dcecfa"] }),
  ]),
  group("pearl", "Pokémon Pearl", ["#a8527c", "#ffd1e4"], [
    theme("spacial", "Spacial Rift", ["#3b0f3f", "#8c2f7a", "#521a63", "#a8437f"], ["#ff9ed0", "#ffffff", "#c78bff"], { particles: "pearls" }),
    theme("valor", "Lake Valor", ["#4a2b52", "#a85a86", "#d99ab5", "#6e3f6e"], ["#ffe0ee", "#ffc2dc", "#ffffff"], { particles: "petals", scenery: ["forest", "#3a1f40"] }),
  ]),
  group("platinum", "Pokémon Platinum", ["#4b5268", "#d9deea"], [
    theme("platinum", "Platinum Skies", ["#22345c", "#5679aa", "#8d9fc2", "#3f5f96"], ["#e8eefb", "#9fd3ff", "#ffffff"]),
    theme("distortion", "Distortion World", ["#171026", "#4a2670", "#241a45", "#6b2f55"], ["#8a4fd0", "#d9a93a", "#c14b78"], { particles: "shards" }),
    theme("spear", "Spear Pillar", ["#0d1b45", "#1f4fa8", "#7a3f98", "#123a72"], ["#49c8ff", "#ff7fc4", "#a9f0ff"], { particles: "stars", scenery: ["ruins", "#0b1030"] }),
    theme("lake", "Lake Verity", ["#0c3b4a", "#12807e", "#3aa58a", "#14587a"], ["#7ff5df", "#bdf29a", "#9ee7ff"], { particles: "bubbles", scenery: ["forest", "#0a2f33"] }),
    theme("snowpoint", "Snowpoint City", ["#2b4670", "#6f93bd", "#a8c2dd", "#4a6c99"], ["#ffffff", "#dcefff", "#ffffff"], { particles: "snow", scenery: ["city", "#e8f2fc"] }),
    theme("eterna", "Eterna Forest", ["#10291c", "#245c37", "#17432c", "#2f6b3a"], ["#7ccf6b", "#c4e86b", "#4fae77"], { particles: "leaves", scenery: ["forest", "#081a10"] }),
    theme("stark", "Stark Mountain", ["#2a0f0c", "#7c2a17", "#4a1611", "#a2491d"], ["#ff7a2f", "#ffc23d", "#e2483f"], { particles: "embers", scenery: ["mountains", "#1a0806"] }),
    theme("hearthome", "Hearthome Nights", ["#14102e", "#3b2a63", "#1b1b48", "#512d5e"], ["#8f7bff", "#ff9ecb", "#7fb4ff"], { particles: "stars", scenery: ["city", "#0c0a20"] }),
    theme("galactic", "Team Galactic", ["#0c1530", "#16505c", "#1a1f45", "#35305f"], ["#4be0d0", "#8d7bff", "#d6f7ff"], { particles: "sparkles" }),
    theme("sunyshore", "Sunyshore Dusk", ["#3a2250", "#a8436a", "#e0814f", "#5b3270"], ["#ffd27a", "#ff8f7a", "#ffe9b0"], { scenery: ["sea", "#7a3f68"] }),
  ]),
  group("heartgold", "Pokémon HeartGold", ["#a8730f", "#ffe08a"], [
    theme("rainbow", "Rainbow Wing", ["#5a2a08", "#c9761a", "#e8b030", "#a8431a"], ["#ff6f5a", "#ffe27a", "#7fe0a0"], { particles: "feathers" }),
    theme("bell-tower", "Bell Tower", ["#5c2410", "#b8561c", "#e09a3a", "#7a3414"], ["#ffd27a", "#ff9f5a", "#ffe9b0"], { particles: "leaves", scenery: ["pagoda", "#2a1006"] }),
  ]),
  group("soulsilver", "Pokémon SoulSilver", ["#5c6b86", "#dce6f5"], [
    theme("silver-wing", "Silver Wing", ["#0f1f3d", "#3a5f96", "#7f9cc4", "#24406e"], ["#ffffff", "#b8d8ff", "#8fb0e0"], { particles: "feathers" }),
    theme("whirl", "Whirl Islands", ["#06203a", "#14567a", "#2a86a0", "#0c3a5c"], ["#9fe8ff", "#d6f6ff", "#4fc3e0"], { particles: "bubbles", scenery: ["sea", "#0d4f70"] }),
  ]),
  group("black", "Pokémon Black", ["#17171c", "#7d8296"], [
    theme("zekrom", "Fusion Bolt", ["#05060c", "#14224a", "#0a0e20", "#1b3668"], ["#4fd8ff", "#ffffff", "#2f7fe0"], { particles: "sparkles" }),
    theme("castelia", "Castelia Nights", ["#0b0d1a", "#252a4d", "#12152b", "#33305a"], ["#ffd36a", "#8fa8ff", "#ff9a7a"], { particles: "stars", scenery: ["city", "#04050c"] }),
  ]),
  group("white", "Pokémon White", ["#b9bfcc", "#ffffff"], [
    theme("reshiram", "Blue Flare", ["#7a3a22", "#d97a3a", "#e8c8a0", "#a8502a"], ["#ffffff", "#ffd9a0", "#ff8f4a"], { particles: "embers" }),
    theme("white-forest", "White Forest", ["#4a6a78", "#8fb4b8", "#b8d4c8", "#648a8c"], ["#ffffff", "#e8fff0", "#bfe8d8"], { particles: "petals", scenery: ["forest", "#2f4f4a"] }),
  ]),
  group("black2", "Pokémon Black 2", ["#101820", "#3fa9f5"], [
    theme("black-kyurem", "Freeze Shock", ["#04101c", "#0f3a5c", "#081c30", "#17567a"], ["#6fe0ff", "#ffffff", "#2f9fd8"], { particles: "shards", scenery: ["mountains", "#020a14"] }),
    theme("virbank", "Virbank Works", ["#101420", "#2a3a50", "#161c2c", "#38485c"], ["#ffb84a", "#6fc8ff", "#9aa8c0"], { particles: "rain", scenery: ["city", "#070a12"] }),
  ]),
  group("white2", "Pokémon White 2", ["#e9edf5", "#e2505a"], [
    theme("white-kyurem", "Ice Burn", ["#4a1a22", "#a8404a", "#d99aa0", "#6e2a34"], ["#ffffff", "#ffc2a0", "#ff6f6f"], { particles: "shards" }),
    theme("join-avenue", "Join Avenue", ["#4a3a78", "#a86a9a", "#e8a878", "#6a4a88"], ["#ffe27a", "#ff9ec2", "#9fe0ff"], { particles: "confetti", scenery: ["city", "#2a1f48"] }),
  ]),
  group("md-rescue", "Pokémon Mystery Dungeon: Blue Rescue Team", ["#1f5fb8", "#7fd0ff"], [
    theme("rescue-sky", "Rescue Team Base", ["#2a6fc4", "#6fb8f0", "#9fd8f8", "#3f8ad8"], ["#ffffff", "#e8f8ff", "#ffffff"], { particles: "orbs", scenery: ["forest", "#2f7a4a"] }),
    theme("sky-tower", "Sky Tower", ["#0f1a4a", "#2f4fa0", "#6a5ac0", "#1f2f70"], ["#9fe8c0", "#7fb4ff", "#d8c8ff"], { particles: "stars", scenery: ["castle", "#0a1030"] }),
  ]),
  group("md-time", "Pokémon Mystery Dungeon: Explorers of Time", ["#0f6f78", "#6fe8d8"], [
    theme("time-gear", "Time Gear", ["#052a30", "#0f7078", "#0a4650", "#17908c"], ["#7ffff0", "#c8ff9f", "#4fd0c8"], { particles: "orbs" }),
    theme("beach-dusk", "Treasure Town Shore", ["#5a2a48", "#c25a5a", "#f09a58", "#8a3a60"], ["#ffe08a", "#ff9a70", "#ffd0a0"], { particles: "bubbles", scenery: ["sea", "#8a3f58"] }),
  ]),
  group("md-darkness", "Pokémon Mystery Dungeon: Explorers of Darkness", ["#2a1448", "#9a6fe0"], [
    theme("dark-future", "Paralyzed Future", ["#08060f", "#241238", "#100a1c", "#381a48"], ["#7a4fc0", "#c04f8a", "#4f5fc0"], { particles: "embers", scenery: ["ruins", "#030208"] }),
    theme("crystal-cave", "Crystal Cave", ["#10143a", "#2f3a8a", "#5a2f8a", "#1a2058"], ["#9ff0ff", "#d89fff", "#7fa0ff"], { particles: "diamonds", scenery: ["mountains", "#090c24"] }),
  ]),
  group("md-sky", "Pokémon Mystery Dungeon: Explorers of Sky", ["#2f8ad8", "#ffd86a"], [
    theme("sky-peak", "Sky Peak", ["#1f6ab8", "#6fc0e8", "#f0d890", "#3f8ac8"], ["#ffffff", "#fff0b8", "#d8f4ff"], { particles: "petals", scenery: ["mountains", "#3f7a5a"] }),
    theme("guild", "Wigglytuff's Guild", ["#6a2a58", "#d8688a", "#f0a878", "#9a3a70"], ["#ffe08a", "#ffb8d0", "#fff0c8"], { particles: "sparkles", scenery: ["castle", "#3f1838"] }),
  ]),
  group("ranger", "Pokémon Ranger", ["#b8321f", "#ffb04a"], [
    theme("capture", "Capture Line", ["#6a1408", "#d04018", "#f08828", "#98220c"], ["#ffe86a", "#ffffff", "#ffb04a"], { particles: "orbs" }),
    theme("fiore", "Fiore Region", ["#1f5a7a", "#3f9ab0", "#6fc078", "#2a7090"], ["#d8ff9f", "#ffe08a", "#9ff0ff"], { particles: "leaves", scenery: ["forest", "#12403a"] }),
  ]),
  group("almia", "Pokémon Ranger: Shadows of Almia", ["#1f3f5a", "#4fe0a0"], [
    theme("almia-night", "Shadows of Almia", ["#06141c", "#12384a", "#0a2430", "#1a4f58"], ["#4fffb0", "#4fb8ff", "#8a6fff"], { particles: "sparkles", scenery: ["castle", "#02090e"] }),
  ]),
  group("guardian", "Pokémon Ranger: Guardian Signs", ["#0f7ab8", "#ffe14a"], [
    theme("oblivia", "Oblivia Isles", ["#0a5a9a", "#1fa0c8", "#4fd0c0", "#1478b0"], ["#fff07a", "#ffffff", "#9fffe0"], { particles: "bubbles", scenery: ["sea", "#0f6fa0"] }),
  ]),
  group("conquest", "Pokémon Conquest", ["#7a1424", "#e8b84a"], [
    theme("ransei", "Ransei in Bloom", ["#4a0c1c", "#a82840", "#d8687a", "#6e1428"], ["#ffd86a", "#ffc2d0", "#fff0c8"], { particles: "petals", scenery: ["pagoda", "#26050e"] }),
  ]),
];

/** Designs that suit any game. */
export const SHARED_GROUP: BannerGroup = group("any", "Miscellaneous", ["#38507f", "#8fe0c8"], [
  theme("ride-day", "Route Ride: Day", ["#4aa3e0", "#8fd0f5", "#6cbbe9", "#a5dcf7"], ["#6fc06a", "#4da558", "#d9b877"], { ride: true }),
  theme("ride-sunset", "Route Ride: Sunset", ["#6b3a72", "#d8647a", "#f2a25c", "#8e4a7a"], ["#8a5a6a", "#5f3f5c", "#a9744f"], { ride: true }),
  theme("ride-night", "Route Ride: Night", ["#0b1233", "#1c2b63", "#121c47", "#25346e"], ["#24415a", "#182e45", "#4a4560"], { ride: true, particles: "stars" }),
  theme("classic", "Classic Navy", ["#1c2947", "#2f4170", "#1c2947", "#263861"], ["#6f8fd0", "#9fb4e8", "#4a659f"]),
  theme("pokeball", "Poke Ball", ["#8f1f1f", "#d23b34", "#a82a27", "#e2554a"], ["#ffffff", "#ffd0c8", "#ffffff"]),
  theme("greatball", "Great Ball", ["#123a7a", "#2f6fc4", "#1c4f99", "#3b86d8"], ["#e2483f", "#ffffff", "#9fd3ff"]),
  theme("ultraball", "Ultra Ball", ["#151515", "#3a3a3a", "#202020", "#4a4326"], ["#ffd23f", "#ffffff", "#e0a800"]),
  theme("masterball", "Master Ball", ["#2d1250", "#6a2fa0", "#451a72", "#8a3f9c"], ["#ff6fb0", "#ffffff", "#c79bff"], { particles: "sparkles" }),
  theme("premier", "Premier Ball", ["#5a6272", "#9aa3b5", "#737c8f", "#b3bac9"], ["#ffffff", "#e2483f", "#ffffff"]),
  theme("fire", "Fire Type", ["#6b1d0c", "#d0561f", "#9a2f12", "#e8832a"], ["#ffb13d", "#ffe27a", "#ff6a2f"], { particles: "embers" }),
  theme("water", "Water Type", ["#0c2f66", "#2268c0", "#134a92", "#2f8ad8"], ["#9fe3ff", "#ffffff", "#4fc3f2"], { particles: "bubbles" }),
  theme("grass", "Grass Type", ["#173d17", "#3c8a30", "#235f22", "#5aa83c"], ["#b8f26b", "#e8ff9a", "#6fd05a"], { particles: "leaves" }),
  theme("electric", "Electric Type", ["#3f3306", "#a88a0c", "#6b5608", "#c9a814"], ["#fff27a", "#ffffff", "#ffd23f"], { particles: "sparkles" }),
  theme("psychic", "Psychic Type", ["#4d1038", "#b8336f", "#78205a", "#d4568f"], ["#ff9ecb", "#ffd1e8", "#c77bff"], { particles: "orbs" }),
  theme("dragon", "Dragon Type", ["#1a0f52", "#4b27c0", "#2c178a", "#5f3be0"], ["#ff8a5c", "#8fd0ff", "#b79bff"], { particles: "shards" }),
  theme("deepsea", "Deep Sea", ["#04162e", "#0a3a5c", "#062642", "#0f4d6b"], ["#2fb7c9", "#4fe0c0", "#1c7fa8"], { particles: "bubbles" }),
  theme("starry", "Starry Night", ["#050816", "#141c42", "#0a0f28", "#1d2455"], ["#3a4a8a", "#5a4a9a", "#2a3a6a"], { particles: "stars", scenery: ["mountains", "#02040c"] }),
  theme("shiny", "Shiny Sparkle", ["#164a52", "#2f9aa0", "#7a5aa8", "#b88a3a"], ["#fff3a8", "#ffffff", "#a8fff0"], { particles: "sparkles" }),
]);

/** Every group: the ones for any game first, then the run's own game. */
export const bannerGroups = (game: string): BannerGroup[] => [
  SHARED_GROUP,
  ...GAME_GROUPS.filter((one) => one.id === game),
  ...GAME_GROUPS.filter((one) => one.id !== game),
];

export function findTheme(game: string, id: string): Theme {
  const groups = bannerGroups(game);
  const own = GAME_GROUPS.find((one) => one.id === game) ?? SHARED_GROUP;
  return groups.flatMap((one) => one.themes).find((one) => one.id === id) ?? own.themes[0];
}

/** Twice over, so sliding it by half lands on an identical picture. */
export const gradient = ([a, b, c, d]: Theme["sky"]) =>
  `linear-gradient(90deg, ${a}, ${b} 12.5%, ${c} 25%, ${d} 37.5%, ${a} 50%, ${b} 62.5%, ${c} 75%, ${d} 87.5%, ${a})`;

/** A wave that repeats every quarter of its width. */
const wave = (middle: number, height: number) =>
  `M0 ${middle} ${Array.from({ length: 4 }, (_, i) =>
    `C${i * 300 + 100} ${middle - height} ${i * 300 + 200} ${middle + height} ${i * 300 + 300} ${middle}`).join(" ")} V100 H0 Z`;

/** One stretch of each skyline, 200 wide with the ground at 100. */
const SKYLINES: Record<Scenery, string> = {
  city: "M0 100V70h14V52h18v22h8V40h10v-8h4v8h10v34h12V60h22v18h10V46h16v-6h6v6h6v36h14V66h18v16h14V74h18v26Z",
  mountains: "M0 100V84L30 52l16 18 28-36 34 46 18-20 26 30 20-24 28 34v16Z",
  forest: "M0 100V80l10-22 10 22 8-30 12 30 9-20 10 20 12-34 13 34 8-18 9 18 12-28 12 28 9-22 11 22 10-30 12 30 13-16 10 16v20Z",
  pagoda: "M0 100V86h58l-10-8h14V66l-12-7h18V48l-10-6h14l6-18 4 0 6 18h14l-10 6v11h18l-12 7v12h14l-10 8h62v14Z",
  sea: "M0 100V80q12-10 25 0t25 0 25 0 25 0 25 0 25 0 25 0 25 0v20Z",
  ruins: "M0 100V88h16V50h-4v-6h20v6h-4v38h18V62h-4v-5h20v5h-4v26h34V40h-5v-7h24v7h-5v48h20V70h-4v-5h18v5h-4v18h38v12Z",
  castle: "M0 100V84h40V58h8V46h6v12h8V40l8-16 8 16v18h8V46h6v12h8v26h26V68h8v-8h6v8h8v16h44v16Z",
};

const WAVES = [
  { middle: 46, height: 34, opacity: 0.22, seconds: 19 },
  { middle: 66, height: 28, opacity: 0.2, seconds: 12 },
  { middle: 82, height: 18, opacity: 0.18, seconds: 8 },
];
const HILLS = [
  { middle: 62, height: 30, seconds: 40 },
  { middle: 78, height: 20, seconds: 24 },
];
const BITS = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 47) % 100, top: (i * 29) % 92, delay: (i % 11) * 0.7, size: 3 + (i % 3) * 2,
}));

/**
 * What flows behind the top bar. Only positions and opacity animate, which the
 * graphics card can do without redrawing.
 */
export function HeaderSky({ game, settings }: { game: string; settings: Pick<Settings, "theme" | "movingBar"> }) {
  const chosen = findTheme(game, settings.theme);
  return (
    <span aria-hidden className={`pointer-events-none absolute inset-0 block overflow-hidden ${settings.movingBar ? "" : "sky-still"}`}>
      <span className="sky-slide absolute inset-y-0 left-0 block w-[200%]" style={{ background: gradient(chosen.sky) }} />
      {(chosen.ride ? HILLS : WAVES).map((layer, i) => (
        <svg key={`${chosen.id}-${layer.seconds}`} viewBox="0 0 1200 100" preserveAspectRatio="none"
          className="sky-slide absolute inset-y-0 left-0 h-full w-[200%]"
          style={{ animationDuration: `${layer.seconds}s` }}>
          <path d={wave(layer.middle, layer.height)} fill={chosen.ribbons[i]}
            opacity={chosen.ride ? 0.85 : WAVES[i].opacity} />
        </svg>
      ))}
      {chosen.scenery && (
        <svg className="absolute inset-x-0 bottom-0 h-3/4 w-full" opacity={0.75}>
          <defs>
            <pattern id={`scenery-${chosen.id}`} width="200" height="100%" patternUnits="userSpaceOnUse"
              viewBox="0 0 200 100" preserveAspectRatio="xMidYMax slice">
              <path d={SKYLINES[chosen.scenery[0]]} fill={chosen.scenery[1]} />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#scenery-${chosen.id})`} />
        </svg>
      )}
      {chosen.particles && BITS.map((bit, i) => (
        <span key={i} className={`bit bit-${chosen.particles}`}
          style={{ left: `${bit.left}%`, top: `${bit.top}%`, width: bit.size, height: bit.size, animationDelay: `${-bit.delay}s` }} />
      ))}
      {chosen.ride && (
        <span className="absolute inset-x-0 bottom-0 block h-3 overflow-hidden" style={{ background: chosen.ribbons[2] }}>
          <span className="road absolute inset-y-0 left-0 block w-[200%]" />
        </span>
      )}
      {/* Keeps the lettering readable over the brightest parts. */}
      <span className="absolute inset-0 block bg-[linear-gradient(#00000014,#0000004d)]" />
    </span>
  );
}
