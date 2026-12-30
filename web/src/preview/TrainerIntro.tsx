// A story trainer's intro (the rival, the leaders, the Elite Four, the champion, Team Galactic's bosses), played as the game plays it when a battle opens: the trainer slides in
// from the left (8 pixels a frame, about half a second; the owner, 2026-12-29: "they do an animation pose after sliding in from the left"), then plays the game's own animation:
// the cells of their picture side by side in one sheet (tools/nds_sprites.py, class_animation), shown one after the other for the times the game gives, once, and left on the pose
// they rest in. Pressing the picture plays it again. The other trainers stand still (the stills of Trainers.tsx). Switched off with all other motion: the rest pose is what is drawn.
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type LoadedMap, pictureUrl } from "./mapPack";

type Pack = LoadedMap["pack"];
export type TrainerAnim = NonNullable<NonNullable<Pack["trainers"]>["anims"]>[string];

const added = new Set<string>();

/** How long the slide in takes: the game moves the trainer 8 pixels a frame (battle_display.c, Task_SetTrainerEncounter) across the screen, about 32 frames at 60 a second. */
const SLIDE_MS = 550;

/** Where in the sheet a cell is, as the percentage a background position needs. */
const place = (anim: TrainerAnim, cell: number) => (anim.n > 1 ? (cell / (anim.n - 1)) * 100 : 0);

/** The keyframes for a class's intro, put in the page the first time they are needed: each step holds its cell until the next one starts. */
function keyframes(pack: Pack, classId: number, anim: TrainerAnim, total: number) {
  // The pack is in the name: two games (or a hack) can use the same class number.
  const name = `trainer-intro-${pack.fingerprint}-${classId}-${anim.v}`;
  if (!added.has(name)) {
    added.add(name);
    // The slide in comes first, in the pose they arrive in; the game's own steps follow it.
    let at = 0;
    const steps = [[anim.arrive ?? anim.play[0][0], SLIDE_MS] as [number, number], ...anim.play].map(([cell, ms]) => {
      const step = `${((at / total) * 100).toFixed(3)}% { background-position-x: ${place(anim, cell)}%; }`;
      at += ms;
      return step;
    });
    const style = document.createElement("style");
    style.textContent = `@keyframes ${name} { ${steps.join(" ")} 100% { background-position-x: ${place(anim, anim.rest)}%; } }`;
    document.head.appendChild(style);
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
  // It starts when half of its box is on the screen, so a card far down the page does not play where nobody sees it. The box is watched, not the picture: until it starts the picture
  // waits outside the box (the slide in), and the box clips it, so the picture would never be seen.
  useEffect(() => {
    const element = box.current?.parentElement;
    if (!element || seen) return;
    const watcher = new IntersectionObserver(([entry]) => entry.isIntersecting && setSeen(true), { threshold: 0.5 });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [seen]);
  // The slide starts with the picture just out of its box (the box clips it): half the box and half the picture to the left of where it rests, which is the middle.
  const [from, setFrom] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (element?.parentElement) setFrom(-(element.parentElement.clientWidth + element.offsetWidth) / 2);
  }, [state]);
  const total = SLIDE_MS + anim.play.reduce((sum, [, ms]) => sum + ms, 0);
  if (state === "failed") return <>{still}</>;
  return (
    <button ref={box} type="button" onClick={onReplay} title="Play the intro again" aria-label="Play the intro again"
      className={`trainer-intro ${className}`}
      style={{
        width: `min(100%, calc(${size} * ${anim.w} / ${anim.h}))`, aspectRatio: `${anim.w} / ${anim.h}`,
        backgroundImage: `url("${url}")`, backgroundSize: `${anim.n * 100}% 100%`, backgroundPositionX: `${place(anim, anim.rest)}%`,
        opacity: loaded ? 1 : 0,
        "--slide-from": `${from}px`,
        animationName: loaded ? `trainer-slide, ${keyframes(pack, classId, anim, total)}` : undefined, animationDuration: `${SLIDE_MS}ms, ${total}ms`,
        animationDelay: "0ms, 0ms", animationTimingFunction: "linear, steps(1, end)",
        animationIterationCount: 1, animationFillMode: "both", animationPlayState: seen ? "running" : "paused",
      } as CSSProperties} />
  );
}

export function TrainerIntro(props: { pack: Pack; classId: number; anim: TrainerAnim; size: string; className: string; still: ReactNode }) {
  const [round, setRound] = useState(0);
  return <Intro key={round} {...props} onReplay={() => setRound(round + 1)} />;
}
