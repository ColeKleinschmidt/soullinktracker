// Now and then one of Rotom's forms visits a link cable, each in its own way.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

const SPRITES = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/";
// A visit is rare: somewhere between about three and a half and ten minutes apart.
const LEAST_MS = 215000;
const MOST_MS = 570000;
/** If one fell due while the screen was closed, it comes this soon after opening. */
const OVERDUE_MS = 4000;
/** Plays the whole visit this much slower than it is written below. */
const SLOW = 1.5;
/** How often the effects change shape, like frames of a sprite. */
const FRAME_MS = 110;
/** Effects are drawn this much smaller, then enlarged into square pixels. */
const PIXEL = 3;
const SIZE = 34;
/** Every form's visit takes exactly this long (before slowing). */
const VISIT_MS = 2450;
/** The stretch where each form does its own thing, and when its big moment hits. */
const ACT_FROM = 850;
const ACT_MS = 1000;
const CLIMAX = 0.7;
/** How much of each effect's size and strength is shown. */
const CALM = 0.55;
/** Past this point along the cable, Rotom has gone into the other end. */
const GONE = 0.96;

/** Whether a Rotom is out right now, anywhere on the page. */
let outNow = false;
const gap = () => LEAST_MS + Math.random() * (MOST_MS - LEAST_MS);
// When the next one is due. It's kept here so that leaving the screen and coming
// back doesn't bring one sooner.
let dueAt = performance.now() + gap();

/** Settings can ask for a visit straight away. */
export const CALL_ROTOM = "soul-link-call-rotom";

type FormId = "volt" | "heat" | "wash" | "frost" | "fan" | "mow";
const FORMS: { id: FormId; file: string; glow: string }[] = [
  { id: "volt", file: "479", glow: "#fff35a" },
  { id: "heat", file: "479-heat", glow: "#ff8a2a" },
  { id: "wash", file: "479-wash", glow: "#58c8ff" },
  { id: "frost", file: "479-frost", glow: "#bff4ff" },
  { id: "fan", file: "479-fan", glow: "#ffffff" },
  { id: "mow", file: "479-mow", glow: "#8cf26b" },
];

interface Cable { from: number; to: number }
interface Point { x: number; y: number }
/** `wide` and `tall` squash and stretch it. */
interface Pose { t: number; scale: number; wide: number; tall: number; lift: number; spin: number; face: number; dash: boolean }

/** A point `t` of the way along a cable, in screen pixels. */
function along(width: number, from: number, to: number, t: number): Point {
  const u = 1 - t;
  // The same curve the cable is drawn with.
  return {
    x: 3 * u * u * t * (width / 2) + 3 * u * t * t * (width / 2) + t * t * t * width,
    y: from * (u ** 3 + 3 * u * u * t) + to * (3 * u * t * t + t ** 3),
  };
}

const out = (p: number) => 1 - (1 - p) ** 3;
const back = (p: number) => p * p * p;
const wave = (p: number, times: number) => Math.sin(p * Math.PI * 2 * times);
const clamp = (p: number) => Math.max(0, Math.min(1, p));
/** 0 to 1 and back over the part of `p` between `from` and `to`. */
const arc = (p: number, from: number, to: number) => Math.sin(Math.PI * clamp((p - from) / (to - from)));
/** A quick flattening, for landings. */
const squash = (p: number, at: number): Partial<Pose> => {
  const hit = arc(p, at, at + 0.12);
  return { wide: 1 + 0.45 * hit, tall: 1 - 0.38 * hit };
};

/** What each form does while it stops halfway. `p` runs from 0 to 1, and its
    big moment lands at CLIMAX. */
const ACTS: Record<FormId, (p: number) => Partial<Pose>> = {
  // Looks both ways, leaps, flips and slams down with a thunderclap.
  volt: (p) => p < 0.42
    ? { face: p > 0.14 && p < 0.3 ? -1 : 1, lift: -7 * Math.abs(wave(p / 0.42, 1)), spin: 12 * wave(p, 6) }
    : p < CLIMAX
      ? { lift: -30 * arc(p, 0.42, CLIMAX), spin: 360 * out((p - 0.42) / (CLIMAX - 0.42)), tall: 1.15, wide: 0.9 }
      : { lift: 0, scale: 1 + 0.35 * arc(p, CLIMAX, 0.95), ...squash(p, CLIMAX) },
  // Shakes harder and swells red hot, then erupts.
  heat: (p) => p < CLIMAX
    ? { spin: 20 * p * wave(p, 13), scale: 1 + 0.55 * back(p / CLIMAX), wide: 1 + 0.08 * wave(p, 9) }
    : { lift: -26 * arc(p, CLIMAX, 1), scale: 1.55 - 0.55 * out((p - CLIMAX) / (1 - CLIMAX)), spin: -14 * arc(p, CLIMAX, 1) },
  // Spins like a washing drum, faster and faster, then stops with a splash.
  wash: (p) => p < CLIMAX
    ? { spin: 1080 * (p / CLIMAX) ** 2, lift: -9 * Math.abs(wave(p, 2)), t: 0.5 + 0.04 * wave(p, 2.2), wide: 1 + 0.15 * wave(p, 4), tall: 1 - 0.15 * wave(p, 4) }
    : { spin: 24 * wave(p, 9) * (1 - p), lift: 0, ...squash(p, CLIMAX) },
  // Skates out and back in a wide sweep, then strikes a pose as ice blooms.
  frost: (p) => p < CLIMAX
    ? { t: 0.5 + 0.2 * wave(p / CLIMAX, 1), spin: -18 * Math.cos((p / CLIMAX) * Math.PI * 2), face: p < CLIMAX / 4 || p > (CLIMAX * 3) / 4 ? 1 : -1, wide: 1.12, tall: 0.9 }
    : { spin: 5 * wave(p, 20) * (1 - p), scale: 1 + 0.3 * out((p - CLIMAX) / 0.12) * (1 - back(clamp((p - 0.88) / 0.12))) },
  // Rides its own whirlwind up high, spinning, and drops back.
  fan: (p) => ({
    lift: -38 * arc(p, 0, 0.95), spin: p < CLIMAX ? 30 * wave(p, 2) : 720 * out((p - CLIMAX) / (1 - CLIMAX)),
    t: 0.5 + 0.1 * wave(p, 1.5), face: wave(p, 1.5) < 0 ? -1 : 1, scale: 1 + 0.2 * arc(p, 0.3, 0.95),
  }),
  // One quick rev, a single pass each way, and a skidding stop.
  mow: (p) => p < 0.2
    ? { spin: 10 * wave(p, 16), wide: 1.15, tall: 0.9 }
    : p < CLIMAX
      ? { t: 0.5 + 0.22 * wave((p - 0.2) / (CLIMAX - 0.2), 1), lift: -3 * Math.abs(wave(p, 11)), face: Math.cos(((p - 0.2) / (CLIMAX - 0.2)) * Math.PI * 2) > 0 ? 1 : -1, spin: 8, wide: 1.2, tall: 0.88 }
      : { lift: -18 * arc(p, CLIMAX, 0.95), spin: -20 * arc(p, CLIMAX, 0.9), ...squash(p, 0.88) },
};

/** Softens squashing and swelling, which read as rubbery at full strength. */
const gentle = (value: number) => 1 + (value - 1) * 0.55;

/**
 * It peeks out of the plug, looks about and ducks back before coming out, darts
 * halfway, does its act, winds up, then bolts off.
 */
function pose(ms: number, form: FormId): Pose {
  const part = (start: number, length: number) => clamp((ms - start) / length);
  const base = { t: 0.5, scale: 1, wide: 1, tall: 1, lift: 0, spin: 0, face: 1, dash: false };
  if (ms < 560) {
    const p = part(0, 560);
    if (p < 0.22) return { ...base, t: 0.05, scale: 0.72 * out(p / 0.22), spin: -18 };
    if (p < 0.52) return { ...base, t: 0.05, scale: 0.72, spin: -18 + 6 * wave(p, 4), face: p > 0.37 ? -1 : 1 };
    if (p < 0.68) return { ...base, t: 0.05 - 0.03 * arc(p, 0.52, 0.84), scale: 0.72 - 0.5 * arc(p, 0.52, 0.84) };
    const q = (p - 0.68) / 0.32;
    return { ...base, t: 0.05 + 0.05 * out(q), scale: 0.5 + 0.5 * out(q), lift: -9 * Math.sin(Math.PI * q) };
  }
  if (ms < ACT_FROM) {
    const p = part(560, ACT_FROM - 560);
    return { ...base, t: 0.1 + 0.4 * out(p), wide: p < 0.6 ? 1.12 : 1, tall: p < 0.6 ? 0.9 : 1, spin: 14 * (1 - p), dash: p < 0.6 };
  }
  if (ms < ACT_FROM + ACT_MS) {
    const acted = { ...base, ...ACTS[form](part(ACT_FROM, ACT_MS)) };
    return { ...acted, wide: gentle(acted.wide), tall: gentle(acted.tall), scale: gentle(acted.scale), lift: acted.lift * 0.75 };
  }
  const windUp = ACT_FROM + ACT_MS;
  if (ms < windUp + 200) {
    const p = part(windUp, 200);
    return { ...base, t: 0.5 - 0.08 * out(p), wide: 1 + 0.18 * out(p), tall: 1 - 0.15 * out(p), lift: 2, spin: -20 * out(p) };
  }
  const p = part(windUp + 200, VISIT_MS - windUp - 200);
  return { ...base, t: 0.42 + 0.58 * back(p), wide: 1.22, tall: 0.84, spin: 18, dash: true };
}

// ----- effects, drawn in whole pixels -------------------------------------------------

type Paint = (x: number, y: number, color: string, wide?: number, tall?: number) => void;

function line(paint: Paint, a: Point, b: Point, color: string, thick: number) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / PIXEL));
  for (let i = 0; i <= steps; i++) {
    paint(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps, color, thick, thick);
  }
}

/** The same "random" numbers for a whole frame, so shapes hold still between frames. */
function dice(seed: number) {
  let value = seed * 7919 + 13;
  return (reach: number) => {
    value = (value * 48271) % 2147483647;
    return (value % 1000) / 1000 * reach - reach / 2;
  };
}

interface Scene {
  paint: Paint;
  roll: (reach: number) => number;
  /** Where Rotom is right now. */
  at: Point;
  /** Points on the cable from just behind Rotom up to it. */
  trail: Point[];
  frame: number;
}

const EFFECTS: Record<FormId, (scene: Scene) => void> = {
  volt: ({ paint, roll, at, trail }) => {
    const jagged = trail.map((p, i) => ({ x: p.x, y: p.y + (i === 0 || i === trail.length - 1 ? 0 : (i % 2 ? 4 : -4) + roll(6)) }));
    for (const [color, thick] of [["#f08c1e", 3], ["#fff35a", 1]] as const) {
      jagged.slice(1).forEach((p, i) => line(paint, jagged[i], p, color, thick));
    }
    for (let i = 0; i < 1; i++) {
      const start = { x: at.x + roll(34), y: at.y + roll(34) };
      const bend = { x: start.x + roll(14), y: start.y + roll(14) };
      line(paint, start, bend, i ? "#fff35a" : "#ffffff", 1);
      line(paint, bend, { x: bend.x + roll(12), y: bend.y + roll(12) }, "#8ff4ff", 1);
    }
  },
  heat: ({ paint, roll, at, trail }) => {
    trail.forEach((p, i) => {
      const tall = 1 + Math.round((i / trail.length) * 3 + Math.abs(roll(2)));
      paint(p.x, p.y - tall * 2, "#d8321a", 2, tall + 1);
      paint(p.x, p.y - tall, "#ff9a24", 1, tall);
      paint(p.x, p.y - 2, "#ffe65a");
    });
    for (let i = 0; i < 4; i++) paint(at.x + roll(40), at.y - 10 - Math.abs(roll(42)), i % 3 ? "#ff9a24" : "#ffe65a", 1 + (i % 2), 1 + (i % 2));
  },
  wash: ({ paint, roll, at, trail, frame }) => {
    const ripple = trail.map((p, i) => ({ x: p.x, y: p.y + Math.sin(i * 1.4 + frame) * 4 }));
    ripple.slice(1).forEach((p, i) => line(paint, ripple[i], p, "#2f86e8", 2));
    ripple.forEach((p, i) => i % 2 && paint(p.x, p.y - 3, "#bfeaff"));
    for (let i = 0; i < 3; i++) {
      const x = at.x + roll(46);
      const y = at.y + roll(40) - 6;
      // A bubble: a hollow square with its corners off, and a glint.
      for (const [dx, dy] of [[1, 0], [2, 0], [0, 1], [3, 1], [0, 2], [3, 2], [1, 3], [2, 3]]) paint(x + dx * PIXEL, y + dy * PIXEL, "#8fd8ff");
      paint(x + PIXEL, y + PIXEL, "#ffffff");
    }
  },
  frost: ({ paint, roll, at, trail }) => {
    trail.slice(1).forEach((p, i) => line(paint, trail[i], p, "#bff4ff", 2));
    trail.forEach((p, i) => {
      if (i % 2) return;
      const tall = 4 + Math.abs(roll(8));
      line(paint, p, { x: p.x + roll(5), y: p.y - tall }, "#ffffff", 1);
    });
    for (let i = 0; i < 3; i++) {
      const x = at.x + roll(52);
      const y = at.y + roll(48);
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) paint(x + dx * PIXEL, y + dy * PIXEL, dx || dy ? "#9fe4ff" : "#ffffff");
    }
  },
  fan: ({ paint, roll, at, frame }) => {
    for (let i = 0; i < 3; i++) {
      const x = at.x + roll(76);
      const y = at.y + roll(44);
      const long = 10 + Math.abs(roll(24));
      line(paint, { x, y }, { x: x + long, y }, i % 2 ? "#ffffff" : "#bfe6ff", 1);
      line(paint, { x: x + long, y }, { x: x + long + 4, y: y - 4 }, "#ffffff", 1);
    }
    for (let i = 0; i < 10; i++) {
      const turn = frame * 0.9 + i * 0.5;
      paint(at.x + Math.cos(turn) * (14 + i), at.y + 12 + Math.sin(turn) * (4 + i * 0.4), "#e6f6ff");
    }
  },
  mow: ({ paint, roll, at, trail }) => {
    trail.forEach((p, i) => {
      if (i % 2) return;
      for (const lean of [-4, 0, 4]) line(paint, p, { x: p.x + lean, y: p.y - 5 - Math.abs(roll(5)) }, lean ? "#3f9e34" : "#7ee860", 1);
    });
    for (let i = 0; i < 4; i++) {
      const x = at.x + roll(48);
      const y = at.y - Math.abs(roll(34));
      paint(x, y, ["#7ee860", "#3f9e34", "#c8f77a"][i % 3], i % 2 ? 2 : 1, i % 2 ? 1 : 2);
    }
  },
};

/** The big moment of each act: `p` runs from 0 to 1 as it bursts outward. */
const BURSTS: Record<FormId, (scene: Scene, p: number) => void> = {
  volt: ({ paint, roll, at }, p) => {
    // Forked bolts in every direction, white-hot at first.
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2;
      let from = { x: at.x + Math.cos(angle) * 14, y: at.y + Math.sin(angle) * 14 };
      for (let k = 1; k <= 3; k++) {
        const to = { x: at.x + Math.cos(angle) * (14 + k * 16 * (0.4 + p)) + roll(12), y: at.y + Math.sin(angle) * (14 + k * 16 * (0.4 + p)) + roll(12) };
        line(paint, from, to, p < 0.3 ? "#ffffff" : k < 3 ? "#fff35a" : "#f08c1e", k < 2 ? 2 : 1);
        from = to;
      }
    }
  },
  heat: ({ paint, roll, at }, p) => {
    for (let i = 0; i < 28; i++) {
      const angle = (i / 28) * Math.PI * 2;
      const far = 14 + 62 * out(p) + roll(10);
      const size = p < 0.6 ? 3 : 2;
      paint(at.x + Math.cos(angle) * far, at.y + Math.sin(angle) * far * 0.8, i % 3 ? "#ff8a1e" : "#d8321a", size, size);
      paint(at.x + Math.cos(angle) * far * 0.68, at.y + Math.sin(angle) * far * 0.55, "#ffe65a", 2, 2);
    }
  },
  wash: ({ paint, at }, p) => {
    // Drops fly up and out, then fall.
    for (let i = 0; i < 22; i++) {
      const angle = Math.PI + (i / 21) * Math.PI;
      const far = 12 + 60 * out(p) * (0.6 + (i % 3) * 0.2);
      const x = at.x + Math.cos(angle) * far;
      const y = at.y + Math.sin(angle) * far + 70 * p * p;
      paint(x, y, "#2f86e8", 2, 3);
      paint(x, y - PIXEL, "#bfeaff");
    }
  },
  frost: ({ paint, at }, p) => {
    // Six crystal arms grow out, with side branches.
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + 0.26;
      const reach = 16 + 46 * out(p);
      const tip = { x: at.x + Math.cos(angle) * reach, y: at.y + Math.sin(angle) * reach };
      line(paint, at, tip, "#8fe0ff", 2);
      line(paint, at, tip, "#ffffff", 1);
      for (const along of [0.55, 0.8]) {
        const joint = { x: at.x + (tip.x - at.x) * along, y: at.y + (tip.y - at.y) * along };
        for (const side of [-0.9, 0.9]) line(paint, joint, { x: joint.x + Math.cos(angle + side) * 12, y: joint.y + Math.sin(angle + side) * 12 }, "#d8f6ff", 1);
      }
    }
  },
  fan: ({ paint, at, frame }, p) => {
    // A whirlwind of widening rings, stacked up.
    for (let level = 0; level < 7; level++) {
      const wide = 10 + level * 8 * (0.5 + p * 0.5);
      const y = at.y + 30 - level * 12;
      for (let k = 0; k < 16; k++) {
        const turn = (k / 16) * Math.PI * 1.5 + frame * 1.3 + level;
        paint(at.x + Math.cos(turn) * wide, y + Math.sin(turn) * 4, k % 4 ? "#e6f6ff" : "#9fd0ff", k < 4 ? 2 : 1, 1);
      }
    }
  },
  mow: ({ paint, roll, at }, p) => {
    for (let i = 0; i < 34; i++) {
      const angle = Math.PI + (i / 33) * Math.PI;
      const far = 10 + (30 + (i % 4) * 14) * out(p);
      paint(at.x + Math.cos(angle) * far + roll(8), at.y + 8 + Math.sin(angle) * far + 60 * p * p,
        ["#7ee860", "#3f9e34", "#c8f77a"][i % 3], i % 2 ? 3 : 1, i % 2 ? 1 : 3);
    }
  },
};

/** Little pictures Rotom thinks, five pixels square. */
const GLYPHS: Record<string, [art: string[], color: string]> = {
  notice: [["..#..", "..#..", "..#..", ".....", "..#.."], "#e8901c"],
  wonder: [[".###.", "#..#.", "..#..", ".....", "..#.."], "#3568d4"],
  tune: [["..###", "..#.#", "..#..", "###..", "###.."], "#3568d4"],
  love: [[".#.#.", "#####", "#####", ".###.", "..#.."], "#e2487a"],
  dizzy: [["#...#", ".#.#.", "..#..", ".#.#.", "#...#"], "#7a4fc0"],
  chilly: [["..#..", "#.#.#", ".###.", "#.#.#", "..#.."], "#2f9fd8"],
  grr: [["#...#", ".#.#.", ".....", ".#.#.", "#...#"], "#c8321f"],
};

/** What each form thinks, and when: [from, to, which]. Times are unslowed. */
const MOODS: Record<FormId, [number, number, string][]> = {
  volt: [[120, 400, "wonder"], [860, 1150, "notice"], [1600, 1880, "tune"]],
  heat: [[120, 400, "notice"], [900, 1450, "grr"]],
  wash: [[120, 400, "wonder"], [860, 1150, "tune"], [1580, 1950, "dizzy"]],
  frost: [[120, 400, "wonder"], [1000, 1300, "tune"], [1580, 1950, "chilly"]],
  fan: [[120, 400, "notice"], [900, 1300, "tune"], [1600, 1950, "love"]],
  mow: [[120, 400, "wonder"], [860, 1060, "grr"], [1600, 1900, "tune"]],
};

/** A pixel speech bubble above and beside Rotom. */
function bubble(paint: Paint, at: Point, name: string) {
  const [art, color] = GLYPHS[name];
  const left = at.x + 12;
  const top = at.y - 42;
  const dot = (x: number, y: number, fill: string) => paint(left + x * PIXEL, top + y * PIXEL, fill);
  for (let y = -1; y <= 7; y++) {
    for (let x = -1; x <= 7; x++) {
      const corner = (x === -1 || x === 7) && (y === -1 || y === 7);
      if (!corner) dot(x, y, x === -1 || x === 7 || y === -1 || y === 7 ? "#10182c" : "#ffffff");
    }
  }
  dot(0, 8, "#10182c");
  dot(1, 8, "#ffffff");
  dot(2, 8, "#10182c");
  dot(0, 9, "#10182c");
  art.forEach((row, y) => [...row].forEach((mark, x) => mark === "#" && dot(x + 1, y + 1, color)));
}

/** `cables` are each cable's two ends, as percentages of the height. */
export function Jolt({ cables, on }: { cables: Cable[]; on: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const riders = useRef<(HTMLImageElement | null)[]>([]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [visit, setVisit] = useState<{ id: number; cable: Cable; flip: boolean; form: typeof FORMS[number] } | null>(null);
  const latest = useRef(cables);
  latest.current = cables;
  const lastForm = useRef<FormId | null>(null);

  useLayoutEffect(() => {
    const watcher = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    watcher.observe(frame.current!);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    let mine = false;
    const wait = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(begin, ms);
    };
    function begin() {
      // One is already out, so asking again does nothing.
      if (outNow) return;
      const choices = latest.current;
      if (document.visibilityState !== "visible" || !choices.length) return wait(OVERDUE_MS * 5);
      // Never the same form twice running.
      const forms = FORMS.filter((form) => form.id !== lastForm.current);
      const form = forms[Math.floor(Math.random() * forms.length)];
      lastForm.current = form.id;
      outNow = mine = true;
      setVisit({ id: Date.now(), form, flip: Math.random() < 0.5, cable: choices[Math.floor(Math.random() * choices.length)] });
      clearTimeout(timer);
      timer = setTimeout(() => {
        outNow = mine = false;
        setVisit(null);
        const pause = gap();
        dueAt = performance.now() + pause;
        wait(pause);
      }, VISIT_MS * SLOW);
    }
    wait(Math.max(OVERDUE_MS, dueAt - performance.now()));
    window.addEventListener(CALL_ROTOM, begin);
    return () => {
      window.removeEventListener(CALL_ROTOM, begin);
      clearTimeout(timer);
      if (mine) outNow = false;
      setVisit(null);
    };
  }, [on]);

  // Runs only during a visit. Rotom and its effects are placed on the same tick,
  // so neither can get ahead of the other.
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!visit || !context || !size.width) return;
    const form = visit.form.id;
    // Coming from the right is the same path walked backwards.
    const where = (t: number) => (visit.flip ? 1 - t : t);
    const cable = { from: (visit.cable.from / 100) * size.height, to: (visit.cable.to / 100) * size.height };
    const point = (t: number) => along(size.width, cable.from, cable.to, where(Math.max(0, Math.min(1, t))));
    const paint: Paint = (x, y, color, wide = 1, tall = 1) => {
      context.fillStyle = color;
      context.fillRect(Math.round(x / PIXEL) - Math.floor(wide / 2), Math.round(y / PIXEL) - Math.floor(tall / 2), wide, tall);
    };
    const started = performance.now();
    let request = requestAnimationFrame(function step(now: number) {
      const ms = (now - started) / SLOW;
      const current = pose(ms, form);
      // Once it reaches the far plug it's gone at once, echoes and all.
      const gone = ms >= VISIT_MS || (ms > ACT_FROM + ACT_MS && current.t >= GONE);
      riders.current.forEach((image, i) => {
        if (!image) return;
        // The later copies are faint echoes a moment behind, seen while dashing.
        const then = i ? pose(Math.max(0, ms - i * 55), form) : current;
        const spot = point(then.t);
        const face = (visit.flip ? -1 : 1) * then.face;
        image.style.transform = `translate(${spot.x - SIZE / 2}px, ${spot.y - SIZE / 2 - 6 + then.lift}px) `
          + `rotate(${then.spin * face}deg) scale(${then.scale * then.wide * -face}, ${then.scale * then.tall})`;
        image.style.opacity = gone ? "0" : i === 0 ? "1" : current.dash ? String(0.5 / i) : "0";
      });
      context.clearRect(0, 0, context.canvas.width, context.canvas.height);
      if (!gone) {
        const reach = current.dash ? 0.24 : 0.1;
        const spot = point(current.t);
        const at = { x: spot.x, y: spot.y - 6 + current.lift };
        // The trail stays on the cable even when Rotom hops off it.
        const trail = Array.from({ length: 9 }, (_, i) => point(current.t - reach * (1 - i / 8)));
        const tick = Math.floor((now - started) / FRAME_MS);
        const scene = { paint, roll: dice(tick), frame: tick, trail, at };
        // The trail starts once it's properly out of the plug.
        context.globalAlpha = 0.8;
        if (ms > 560) EFFECTS[form](scene);
        const burst = (ms - ACT_FROM - CLIMAX * ACT_MS) / 340;
        if (burst > 0 && burst < 1) {
          // The big moment, drawn closer in and fading as it spreads.
          context.globalAlpha = 0.85 * (1 - burst * 0.6);
          BURSTS[form]({ ...scene, paint: (x, y, color, wide = 1, tall = 1) =>
            paint(at.x + (x - at.x) * CALM, at.y + (y - at.y) * CALM, color, Math.max(1, wide - 1), Math.max(1, tall - 1)) }, burst);
        }
        context.globalAlpha = 1;
        const mood = MOODS[form].find(([from, to]) => ms >= from && ms < to);
        if (mood) bubble(paint, at, mood[2]);
      }
      if (ms < VISIT_MS) request = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(request);
  }, [visit, size]);

  return (
    <div ref={frame} aria-hidden className="pointer-events-none absolute inset-0 z-[5]">
      {visit && (
        <div key={visit.id}>
          <canvas ref={canvas} width={Math.ceil(size.width / PIXEL)} height={Math.ceil(size.height / PIXEL)}
            className="sprite absolute left-0 top-0"
            style={{ width: Math.ceil(size.width / PIXEL) * PIXEL, height: Math.ceil(size.height / PIXEL) * PIXEL }} />
          {[0].map((i) => (
            <img key={i} ref={(image) => { riders.current[i] = image; }} src={`${SPRITES}${visit.form.file}.gif`} alt=""
              className="sprite absolute left-0 top-0 object-contain opacity-0"
              style={{ width: SIZE, height: SIZE, filter: "drop-shadow(0 1px 1px #0b1226aa)" }} />
          ))}
        </div>
      )}
    </div>
  );
}
