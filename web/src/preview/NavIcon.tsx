// Pixel art for icons the bag has nothing fitting for.
import type { ReactNode } from "react";
import { pixelPaths, pixelsOfRows } from "./pixelPaths";

const COLORS: Record<string, string> = {
  k: "#10182c", w: "#ffffff", e: "#e8e2cf", d: "#a9a18a", b: "#4aa8e8", l: "#bfe6ff",
  g: "#4ee07a", r: "#e2483f", u: "#3568d4", y: "#ffd23f", o: "#e8901c", p: "#ff7fb2", m: "#d4447f",
  // Tombstone stone, its shade and its carving.
  "#": "currentColor",
  // Leaves, wood and a ghost's shadows.
  h: "#2f7a38", j: "#a8ee6a", n: "#6e4424", i: "#b07a44", z: "#c9b8f4", v: "#6a4ab0",
  t: "#cfd6e6", s: "#98a2ba", c: "#5f6880", f: "#4fa850",
  // The trash can's soft reds.
  q: "#f6b3b3", x: "#e58f8f",
};

// The PC from a Pokémon Center: a monitor on its stand, with a keyboard.
const PC = [
  ".kkkkkkkkkkkkkk.",
  ".keeeeeeeeeeeek.",
  ".kekkkkkkkkkkek.",
  ".keklllbbbbbkek.",
  ".kekllbbbbbbkek.",
  ".keklbbbbbbbkek.",
  ".kekbbbbbbbbkek.",
  ".kekkkkkkkkkkek.",
  ".keeeeeeeeegedk.",
  ".kkkkkkkkkkkkkk.",
  "......kddk......",
  "....kkkddkkk....",
  "..kkkkkkkkkkkk..",
  ".kewewewewewewk.",
  ".kddddddddddddk.",
  ".kkkkkkkkkkkkkk.",
];

// A tombstone with a Poké Ball carved into it.

// A soul: a glowing heart with a Poké Ball at its middle.
const SOUL = [
  "................",
  "..kkkk....kkkk..",
  ".kppppk..kppppk.",
  "kpwwpppkkpppppmk",
  "kpwppppppppppmmk",
  "kppppkkkkkkppmmk",
  "kpppkrrrrrrkpmmk",
  "kpppkkkwwkkkpmmk",
  ".kppkwwwwwwkmmk.",
  "..kppkkkkkkmmk..",
  "...kppppppmmk...",
  "....kppppmmk....",
  ".....kppmmk.....",
  "......kmmk......",
  ".......kk.......",
  "................",
];

// A heart, for friendship.
const HEART = [
  "..kkk.kkk..",
  ".krrrkrrrk.",
  "krwrrrrrrrk",
  "krwrrrrrrrk",
  "krrrrrrrrrk",
  ".krrrrrrrk.",
  "..krrrrrk..",
  "...krrrk...",
  "....krk....",
  ".....k.....",
];

// Information: a blue disc with a white "i".
const INFO = [
  "................",
  ".....kkkkkk.....",
  "...kkbbbbbbkk...",
  "..kblllbbbbbbk..",
  "..kllbwwwwbbbk..",
  ".kllbbwwwwbbbuk.",
  ".kbbbbbbbbbbbuk.",
  ".kbbbbwwwbbbbuk.",
  ".kbbbbbwwbbbbuk.",
  ".kbbbbbwwbbbbuk.",
  ".kbbbbbwwbbbbuk.",
  "..kbbwwwwwwbuk..",
  "..kbbbbbbbbuuk..",
  "...kkuuuuuukk...",
  ".....kkkkkk.....",
  "................",
];

// A padlock in brass and steel, shut and open.
const LOCK = [
  "................",
  ".....kkkkkk.....",
  "....kttttssk....",
  "...kttkkkkssk...",
  "...ktk....ksk...",
  "...ktk....ksk...",
  "..kkkkkkkkkkkk..",
  "..kwwwyyyyyyok..",
  "..kwyyyyyyyyok..",
  "..kyyyykkyyyok..",
  "..kyyyykkyyyok..",
  "..kyyyyykyyyok..",
  "..kyyyyykyyyok..",
  "..kooooooooook..",
  "...kkkkkkkkkk...",
  "................",
];
const UNLOCK = [
  ".....kkkkkk.....",
  "....kttttssk....",
  "...kttkkkkssk...",
  "...ktk....ksk...",
  "...ktk....kkk...",
  "...ktk..........",
  "..kkkkkkkkkkkk..",
  "..kwwwyyyyyyok..",
  "..kwyyyyyyyyok..",
  "..kyyyykkyyyok..",
  "..kyyyykkyyyok..",
  "..kyyyyykyyyok..",
  "..kyyyyykyyyok..",
  "..kooooooooook..",
  "...kkkkkkkkkk...",
  "................",
];
// A tick in the same chunky pixels as the lettering.
const TICK = [
  "......##",
  ".....##.",
  "##..##..",
  ".####...",
  "..##....",
];

// The professor's briefcase the starters come in: brown like a suitcase (k outline, n dark leather, i leather, y the clasp and the stitching).
const BRIEFCASE = [
  "....kkkkkk....",
  "...knnnnnnk...",
  "...kn....nk...",
  "..kkkkkkkkkk..",
  ".kiiiiiiiiiik.",
  ".kiiiiyyiiiik.",
  ".kiiiyyyyiiik.",
  ".knnnnyynnnnk.",
  ".kiiiiiiiiiik.",
  ".kiyiiiiiiyik.",
  ".kkkkkkkkkkkk.",
];

// A door with a red arrow leaving it, for logging out.
const EXIT = [
  "kkkkkkkkkk..........",
  "kttttttttk..........",
  "ktddddddsk..........",
  "ktdttttdsk.....k....",
  "ktdttttdsk.....kk...",
  "ktdttttdskkkkkrrk...",
  "ktdtttydskrrrrrrrk..",
  "ktdttttdskkkkkrrk...",
  "ktdttttdsk.....kk...",
  "ktddddddsk.....k....",
  "kttttttttk..........",
  "kssssssssk..........",
  "kkkkkkkkkk..........",
];


// Little scenes for the area nameplates, each lit from the upper left.
const GRASS = [
  "................",
  ".......k........",
  "......kjk.......",
  "..k...kjk....k..",
  ".kjk..kjfk..kjk.",
  ".kjfk.kjfk.kjfk.",
  ".kjfk.kjfk.kjfk.",
  "..kjfkkjfkkjfk..",
  "k.kjfkjjfhkjfk.k",
  "jkkjffjffhjffkkj",
  "kjkkjfjffhjfkkjk",
  "kjfkjfjfhhjfkjfk",
  "kjffjfffhhffjffk",
  "kffffhfhhhfhfffk",
  "khhhhhhhhhhhhhhk",
  ".kkkkkkkkkkkkkk.",
];
const TREE = [
  ".......kk.......",
  "......kjfk......",
  ".....kjjffk.....",
  "....kjjfffhk....",
  "...kkkjfffkkk...",
  "....kjjffffk....",
  "...kjjfffffhk...",
  "..kjjfffffffhk..",
  ".kkkkjffffhkkkk.",
  "...kjjfffffhk...",
  "..kjjfffffffhk..",
  ".kjffffffffhhhk.",
  ".kkkkkkinkkkkkk.",
  "......kink......",
  "......kink......",
  ".....kkkkkk.....",
];
const ROCK = [
  "................",
  "................",
  "......kkkk......",
  "....kktttskk....",
  "...kttwttsssk...",
  "..kttwttsssssk..",
  "..ktttttssksssk.",
  ".kttttsssksssck.",
  ".kttsssskkssscck",
  "kttssksssssscccc",
  "ktsssskssssccccc",
  "ktssssssssscccck",
  "kssssssssccccckk",
  "kccccccccccccck.",
  ".kkkkkkkkkkkkk..",
  "................",
];
const WATER = [
  "................",
  "................",
  "....kkk.........",
  "...kwwlk....kkk.",
  "..kwlbbbk..kwwlk",
  ".kwlbbkkbkkwlbbb",
  "kwlbbk..kbbbbkkb",
  "lbbbbbkkbbbbbbbb",
  "bbbwwbbbbbwwbbbb",
  "bbwbbwbbbwbbwbbb",
  "ubbbbbuubbbbbuub",
  "uubbbuuuubbbuuuu",
  "uuuuuuuuuuuuuuuu",
  "kuuuuuuuuuuuuuuk",
  ".kkkkkkkkkkkkkk.",
  "................",
];
const HOUSE = [
  "................",
  ".......kk.......",
  "......kprk.kkk..",
  ".....kprrrkkdk..",
  "....kprrrrrkdk..",
  "...kprrrrrrrdk..",
  "..kprrrrrrrrrk..",
  ".kprrrrrrrrrrrk.",
  "kkkkkkkkkkkkkkkk",
  ".kweeeeeeeeeeek.",
  ".kekkkekkkkelbk.",
  ".kekiiikekeeblk.",
  ".kekiiikekeeeek.",
  ".kekiyikekkkkek.",
  ".kdkiiikdddddek.",
  ".kkkkkkkkkkkkkk.",
];
const WORKS = [
  "..ww.....ww.....",
  ".wtw....wwtw....",
  "..kkk.....kkk...",
  "..kdk.....kdk...",
  "..krk.....krk...",
  "..kdk..k..kdk...",
  "..kdk.kek.kdk..k",
  "..kdkkeeekkdk.ke",
  "kkkkkeeeeekkkkee",
  "keeeeeeeeeeeeeek",
  "kekkkekkkekkkeek",
  "kekykekykekykeek",
  "kekkkekkkekkkeek",
  "keeeeeekkkeeeedk",
  "kddddddkckdddddk",
  "kkkkkkkkkkkkkkkk",
];

// A gym: the emblem on the roof, and pillars either side of the door.
const GYM = [
  ".....kkkkkk.....",
  "....krrrrrrk....",
  "...krrrrrrrrk...",
  "...kkkkwwkkkk...",
  "...kwwwwwwwwk...",
  "....kwwwwwwk....",
  ".....kkkkkk.....",
  "kkkkkkkkkkkkkkkk",
  "kttttttttttttttk",
  "kssssssssssssssk",
  "kkkkkkkkkkkkkkkk",
  ".kewk.kkkk.kewk.",
  ".kewk.kcck.kewk.",
  ".kewk.kcyk.kewk.",
  ".kdwk.kcck.kdwk.",
  "kkkkkkkkkkkkkkkk",
];
// An ordinary building: grey, with rows of windows.
const BUILDING = [
  "................",
  "..kkkkkkkkkkkk..",
  "..ktttttttttck..",
  "..ktbbtbbtbbck..",
  "..ktbbtbbtbbck..",
  "..ktttttttttck..",
  "..ktbbtbbtbbck..",
  "..ktbbtbbtbbck..",
  "..ktttttttttck..",
  "..ktbbtbbtbbck..",
  "..ktbbtbbtbbck..",
  "..ktttttttttck..",
  "..ktttkkkkttck..",
  "..ktttkcckttck..",
  "..ktttkcckttck..",
  "..kkkkkkkkkkkk..",
];
// Place icons drawn for the Trainers screen: a windmill, ruins, the Distortion World, Spear Pillar and the League.
const WINDMILL = [
  ".kwdwkk..kkwdwk.",
  ".kkwwwkkkkwwwkk.",
  "..kkwdwkkwdwkk..",
  "...kkwwwwwwkk...",
  "....kkwyywkk....",
  "....kkwyywkk....",
  "...kkeeeeddkk...",
  "..kkweeeeddwkk..",
  "..kwwddddddwwk..",
  "..kdweebbddwdk..",
  "..kkkeebbddkkk..",
  "...kddddddddk...",
  "...keeenneddk...",
  "...keeenneddk...",
  "..kkdddnndddkk..",
  "..keeeenneeddk..",
];
const RUINS = [
  "................",
  "................",
  "kkkkkkkk........",
  "kttttttk........",
  "kttttttk........",
  "kktttskkkkkk....",
  ".ksssskktktkk...",
  ".ktttskkttttkk..",
  ".ktftskkttttsk..",
  ".kfssskkttttsk..",
  ".ktttskkttttskkk",
  ".ktttskktfttssss",
  ".ksssskkttftssss",
  "kktttskkttttssss",
  "dddddddddddddddd",
  "nnnnnnnnnnnnnnnn",
];
const DISTORTION = [
  "...kkkkvvkkkk...",
  "..kkwvvvvwvvkk..",
  ".kkvvvvvvvvvvkk.",
  "kkvvzzzzzwvvzvkk",
  "kvvzzzwwzzzvvvwk",
  "kvzzvvvvvwzvvzvk",
  "kvzwvwzkkvzwvzvk",
  "vvzvvzkkkkzwvzvv",
  "vvzvwzkkkkzvvzvv",
  "kvzvwzvkkzwvwzvk",
  "kvzvvzwvvvvvzzvk",
  "kwvvvzzzwwzzzvvk",
  "kkvzvvwzzzzzvvkk",
  ".kkvvvvvvvvvvkk.",
  "..kkvvwvvvvwkk..",
  "...kkkkvvkkkk...",
];
const PILLAR = [
  "kkkkkkkkkkkkkkkk",
  "kuuuuuuyyuuuuuuk",
  "kuwuuuyyyyuuuwuk",
  "kuuuuuuwyuuuuuuk",
  "kuuuuuuttuuuuuuk",
  "kvuuuuuttsuuuuvk",
  "kvvuuuuttsuuuvvk",
  "kvvutsuttsutsvvk",
  "kvvutsuttsutsvvk",
  "kvvutsuzzsutsvvk",
  "kvvutsuttsutsvvk",
  "kvvutsuttsutsvvk",
  "kvttttttttttttvk",
  "kssssssssssssssk",
  "kcccccccccccccck",
  "kkkkkkkkkkkkkkkk",
];
// Rotom: the plasma that moves into the appliances of its room, a round orange body with big eyes and bolts about it.
const ROTOM = [
  "..y..........y..",
  "..yy..kkkk..yy..",
  "...yykooookyy...",
  "....kooooook....",
  "...kkooooookk...",
  "..koowwoowwook..",
  "..koowkookwook..",
  "..koowwoowwook..",
  "..kooooooooook..",
  "..kooryyyyrook..",
  "...krrrrrrrrk...",
  "....kkrrrrkk....",
  "...y.kkrrkk.y...",
  "..yy..k..k..yy..",
  "...y..y..y..y...",
  "......y..y......",
];
const LEAGUE = [
  "......knrrrk....",
  "......knrrrk....",
  "......knkkkk....",
  ".....kknk.......",
  "....kkwkkkkk....",
  "...kkwyyyookk...",
  "...kyyyyyoook...",
  "kkkkyyyyyoookkkk",
  "uuuyyyyyyoooouuu",
  "eeedeedeedeedeee",
  "eeedeedbbdeedeee",
  "ebedeedbbdeedebe",
  "eeedeedbbdeedeee",
  "eeedeedbbdeedeee",
  "tttttttttttttttt",
  "ssssssssssssssss",
];
const GHOST = [
  ".....kkkkkk.....",
  "...kkwwwwwwkk...",
  "..kwwwwwwwwwwk..",
  ".kwwwwwwwwwwwzk.",
  ".kwwkkwwwwkkwzk.",
  "kwwkvvkwwkvvkwzk",
  "kwwkvwkwwkvwkwzk",
  "kwwwkkwwwwkkwwzk",
  "kwppwwwwwwwwppzk",
  "kwwwwwwkkwwwwwzk",
  "kwwwwwkvvkwwwzzk",
  "kwwwwwwkkwwwwzzk",
  "kwwwwwwwwwwwzzzk",
  "kwzkwwzkkwzzkzzk",
  "kzk.kzk..kzk.kzk",
  ".k...k....k...k.",
];
const FLAG = [
  "................",
  "..kk............",
  ".kyyk...........",
  "..kkkkkk........",
  "..ktkprrkkk.....",
  "..ktkprrrrrkkk..",
  "..ktkrrrwwrrrrk.",
  "..ktkrrwwwwrrrrk",
  "..ktkrrrwwrrrkk.",
  "..ktkrrrrrrkk...",
  "..ktkkkkkkk.....",
  "..ktk...........",
  "..ktk...........",
  "..ktk...........",
  ".kkskk..........",
  "kdddddk.........",
];

// Two chain links joined by a bar, and the same two pulled apart. They take the
// color of the text around them.
const CHAIN = [
  ".#####....#####.",
  "##...##..##...##",
  "#.....#..#.....#",
  "#...########...#",
  "#...########...#",
  "#.....#..#.....#",
  "##...##..##...##",
  ".#####....#####.",
];
const BROKEN = [
  ".#####....#####.",
  "##...##..##...##",
  "#.....#..#.....#",
  "#...##....##...#",
  "#...##....##...#",
  "#.....#..#.....#",
  "##...##..##...##",
  ".#####....#####.",
];

// A partner's connection, like the wireless bars on the DS.
const SIGNAL = [
  "................",
  "...........kkkk.",
  "...........kggk.",
  "...........kggk.",
  "......kkkk.kggk.",
  "......kggk.kggk.",
  "......kggk.kggk.",
  ".kkkk.kggk.kggk.",
  ".kggk.kggk.kggk.",
  ".kggk.kggk.kggk.",
  ".kggk.kggk.kggk.",
  ".kkkk.kkkk.kkkk.",
];
const NO_SIGNAL = SIGNAL.map((row, y) => {
  const grey = row.replace(/g/g, "d");
  // A small cross where the missing bars would be.
  const cross: Record<number, string> = { 1: ".r.r", 2: "..r.", 3: ".r.r" };
  return cross[y] ? cross[y] + grey.slice(4) : grey;
});

/** The "VS" screen before a battle: two sides split by a bolt of lightning. */
function versus(): string[] {
  const bolt = [11, 10, 10, 9, 8, 10, 9, 9, 8, 7, 7, 6];
  const grid: string[][] = bolt.map((at) => Array.from({ length: 16 }, (_, x) =>
    x < at ? "r" : x === at || x === at + 1 ? "y" : "u"));
  const stamp = (art: string[], left: number, top: number) => {
    for (const [color, shift] of [["k", 1], ["w", 0]] as const) {
      art.forEach((row, y) => [...row].forEach((mark, x) => {
        if (mark === "#" && grid[top + y + shift]?.[left + x + shift]) grid[top + y + shift][left + x + shift] = color;
      }));
    }
  };
  stamp(["#...#", "#...#", "#...#", "#...#", ".#.#.", ".#.#.", "..#.."], 1, 1);
  stamp([".####", "#....", "#....", ".###.", "....#", "....#", "####."], 10, 4);
  const edge = "k".repeat(16);
  return [`.${edge}.`, ...grid.map((row) => `k${row.join("")}k`), `.${edge}.`];
}

/** A link cable: a plug at each end and the wire between them. */
function cable(): string[] {
  const grid = Array.from({ length: 16 }, () => Array<string>(16).fill("."));
  const put = (x: number, y: number, mark: string) => { if (grid[y]?.[x] !== undefined) grid[y][x] = mark; };
  const plug = (x: number, y: number) => {
    for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 4; dx++) put(x + dx, y + dy, dy === 0 || dy === 4 || dx === 0 || dx === 3 ? "k" : "t");
    put(x + 1, y + 1, "y"); put(x + 2, y + 1, "y"); put(x + 1, y + 3, "y"); put(x + 2, y + 3, "y");
  };
  // The wire sags between the two plugs.
  const path: [number, number][] = [[4, 3], [5, 3], [6, 4], [7, 5], [7, 6], [8, 7], [8, 8], [9, 9], [9, 10], [10, 11]];
  for (const [x, y] of path) { put(x, y, "k"); put(x, y + 1, "k"); put(x + 1, y, "k"); }
  for (const [x, y] of path) put(x, y, "r");
  plug(0, 1);
  plug(11, 10);
  return grid.map((row) => row.join(""));
}

/** The sky at three times of day. */
function sky(kind: "dawn" | "day" | "night"): string[] {
  const grid = Array.from({ length: 16 }, () => Array<string>(16).fill("."));
  const put = (x: number, y: number, mark: string) => { if (grid[y]?.[x] !== undefined) grid[y][x] = mark; };
  const disc = (cx: number, cy: number, r: number, fill: string, edge: string, keep = (_x: number, _y: number) => true) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r && keep(x, y)) put(x, y, d > r - 1 ? edge : fill);
    }
  };
  if (kind === "night") {
    disc(7, 8, 6, "y", "o");
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (Math.hypot(x - 10, y - 6) <= 5) put(x, y, ".");
    for (const [x, y] of [[12, 2], [14, 8], [11, 12], [3, 2]]) put(x, y, "o");
  } else if (kind === "day") {
    disc(7.5, 7.5, 3.9, "y", "o");
    for (let k = 0; k < 8; k++) {
      const angle = (k * Math.PI) / 4;
      for (const reach of [5.6, 6.9]) {
        const x = Math.floor(7.5 + reach * Math.cos(angle) + 0.5 * Math.sign(Math.cos(angle) || 0.001) - 0.5);
        const y = Math.floor(7.5 + reach * Math.sin(angle) + 0.5 * Math.sign(Math.sin(angle) || 0.001) - 0.5);
        put(x, y, "o");
        if (k % 2 === 0) { put(x + (k % 4 === 0 ? 0 : 1), y + (k % 4 === 0 ? 1 : 0), "o"); }
      }
    }
  } else {
    const cy = 11;
    disc(8, cy, 4, "y", "o", (_x, y) => y <= 11);
    for (const [dx, dy] of [[0, -7], [5, -5], [7, 0], [-5, -5], [-7, 0]]) {
      put(8 + dx, cy + dy, "o");
    }
    for (let y = 12; y < 16; y++) for (let x = 0; x < 16; x++) put(x, y, y === 12 ? "k" : y === 13 ? "j" : "h");
  }
  return grid.map((row) => row.join(""));
}

const ART = {
  pc: PC, versus: versus(), heart: HEART, soul: SOUL, info: INFO, lock: LOCK, unlock: UNLOCK,
  link: CHAIN, unlink: BROKEN, tick: TICK, exit: EXIT, briefcase: BRIEFCASE,
  grass: GRASS, tree: TREE, rock: ROCK, water: WATER, house: HOUSE, works: WORKS, gym: GYM, building: BUILDING, windmill: WINDMILL, ruins: RUINS, distortion: DISTORTION, pillar: PILLAR, rotom: ROTOM, league: LEAGUE, ghost: GHOST, flag: FLAG, signal: SIGNAL, nosignal: NO_SIGNAL,
  cable: cable(), dawn: sky("dawn"), day: sky("day"), night: sky("night"),
};

export type NavArt = keyof typeof ART;

/** Each picture's shapes, made once: a path for each colour (see pixelPaths.tsx), not a rect for each pixel. */
const SHAPES = new Map<NavArt, ReactNode[]>();

export function NavIcon({ name, className }: { name: NavArt; className?: string }) {
  const art = ART[name];
  const width = Math.max(...art.map((row) => row.length));
  const top = (width - art.length) / 2;
  if (!SHAPES.has(name)) SHAPES.set(name, pixelPaths(pixelsOfRows(art, COLORS)));
  return (
    <svg viewBox={`0 ${-top} ${width} ${width}`} shapeRendering="crispEdges" aria-hidden className={className}>
      {SHAPES.get(name)}
    </svg>
  );
}
