// A story trainer's intro (the rival, the leaders, the Elite Four, the champion, Team Galactic's bosses): the trainer is simply there, and plays the game's own entrance animation, the pose
// they strike when a battle opens (the owner, 2026-12-29: "i dont want them to slide in, i want them to be there always but do their animation"): the cells of their picture side by
// side in one sheet (tools/nds_sprites.py, class_animation), shown one after the other for the times the game gives, once, and left on the pose they rest in. Pressing the picture
// plays it again. The other trainers stand still (the stills of Trainers.tsx). Switched off with all other motion: the rest pose is what is drawn.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type LoadedMap, pictureUrl } from "./mapPack";

type Pack = LoadedMap["pack"];
export type TrainerAnim = NonNullable<NonNullable<Pack["trainers"]>["anims"]>[string];

const added = new Set<string>();

/** The keyframes live in a sheet of their own, and a rule is written into it through the script: the site's content policy (tracker/server.py) does not allow a `<style>` element the page
 *  adds (found 2026-12-30: on the real site every intro stood on its last pose, and no browser check showed it because the dev server sends no policy). The same way as typeColors.ts. */
let sheet: CSSStyleSheet | undefined;
const SHEETS_WORK = typeof document !== "undefined" && typeof CSSStyleSheet !== "undefined" && "adoptedStyleSheets" in document;
function addRule(rule: string) {
  if (!sheet) {
    sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  sheet.insertRule(rule, sheet.cssRules.length);
}

/** Where in the sheet a cell is, as the percentage a background position needs. */
const place = (anim: TrainerAnim, cell: number) => (anim.n > 1 ? (cell / (anim.n - 1)) * 100 : 0);

/** The keyframes for a class's intro, put in the page the first time they are needed: each step holds its cell until the next one starts. */
function keyframes(pack: Pack, classId: number, anim: TrainerAnim, total: number) {
  // The pack is in the name: two games (or a hack) can use the same class number.
  const name = `trainer-intro-${pack.fingerprint}-${classId}-${anim.v}`;
  if (!added.has(name)) {
    added.add(name);
    let at = 0;
    const steps = anim.play.map(([cell, ms]) => {
      const step = `${((at / total) * 100).toFixed(3)}% { background-position-x: ${place(anim, cell)}%; }`;
      at += ms;
      return step;
    });
    addRule(`@keyframes ${name} { ${steps.join(" ")} 100% { background-position-x: ${place(anim, anim.rest)}%; } }`);
  }
  return name;
}

/** The sheet, fetched before it is shown, so the first cell is never missing: whether it has arrived, or will not. */
function useLoaded(url: string) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    setState("loading");
    const picture = new Image();
    picture.onload = () => setState("ready");
    picture.onerror = () => setState("failed");
    picture.src = url;
  }, [url]);
  return state;
}

function Intro({ pack, classId, anim, size, className, still, onReplay }: {
  pack: Pack; classId: number; anim: TrainerAnim;
  /** How tall the picture is: a length. Its width follows, never wider than the room it has. */
  size: string; className: string; /** What is shown if the sheet will not come. */ still: ReactNode; onReplay: () => void;
}) {
  const url = `${pictureUrl(pack, `trainers/${classId}-anim.png`)}&sheet=${anim.v}`;
  const state = useLoaded(url);
  const loaded = state === "ready";
  const box = useRef<HTMLButtonElement>(null);
  const [seen, setSeen] = useState(false);
  // It starts when half of it is on the screen, so a card far down the page does not play where nobody sees it.
  useEffect(() => {
    const element = box.current;
    if (!element || seen) return;
    const watcher = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), { threshold: 0.5 });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [seen]);
  const total = anim.play.reduce((sum, [, ms]) => sum + ms, 0);
  if (state === "failed") return <>{still}</>;
  return (
    <button ref={box} type="button" onClick={onReplay} title="Play the intro again" aria-label="Play the intro again"
      className={`trainer-intro ${className}`}
      style={{
        width: `min(100%, calc(${size} * ${anim.w} / ${anim.h}))`, aspectRatio: `${anim.w} / ${anim.h}`,
        backgroundImage: `url("${url}")`, backgroundSize: `${anim.n * 100}% 100%`, backgroundPositionX: `${place(anim, anim.rest)}%`,
        opacity: loaded ? 1 : 0,
        animationName: loaded && SHEETS_WORK ? keyframes(pack, classId, anim, total) : undefined, animationDuration: `${total}ms`, animationTimingFunction: "steps(1, end)",
        animationIterationCount: 1, animationFillMode: "both", animationPlayState: seen ? "running" : "paused",
      }} />
  );
}

export function TrainerIntro(props: { pack: Pack; classId: number; anim: TrainerAnim; size: string; className: string; still: ReactNode }) {
  const [round, setRound] = useState(0);
  return <Intro key={round} {...props} onReplay={() => setRound(round + 1)} />;
}
