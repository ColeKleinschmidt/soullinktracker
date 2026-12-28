// The example run on the start page: pictures of the app itself, with a run anyone can look at (the server's /api/example, made by tools/publish_example.py).
// The pictures are in shots/, taken from the real app by tools/landing_shots.mjs (run it again when the app's look or the example run changes), so nothing here is drawn by hand.
// A live copy of the app in a frame was tried first (the owner, 2026-12-28) and did not fit its box: pictures fit, load at once, and the real thing is one click away.
// The window has its own tab buttons (they work at every width); a click on the picture opens the real example run.
import { useRef, useState } from "react";
import shots from "./shots/shots.json";

const urls = import.meta.glob<string>("./shots/*.webp", { eager: true, query: "?url", import: "default" });

type Shot = { layout: "wide" | "narrow"; tab: string; label: string; file: string; width: number; height: number };
const all = shots as Shot[];
const wide = all.filter((shot) => shot.layout === "wide");
const pick = (layout: Shot["layout"], tab: string) => all.find((shot) => shot.layout === layout && shot.tab === tab) ?? wide[0];
const url = (shot: Shot) => urls[`./shots/${shot.file}`];
/** The screen width at and under which the narrow pictures (taken at a phone-like width) are shown. */
const NARROW = "(max-width: 700px)";

const ALT: Record<string, string> = {
  party: "The app's Party screen: both players' parties side by side, each pair joined by a link cable, with the level cap on top.",
  pc: "The app's PC screen: both players' boxes and a pair's two Pokémon with their stats and moves.",
  pokemon: "The app's Pokémon screen: every Pokémon of the game, to search by name, type, ability, move or place.",
  map: "The app's Map screen: the Sinnoh map with the places caught or missed, and the wild Pokémon of the place picked.",
  trainers: "The app's Trainers screen: the next key trainer, Commander Mars, with her team and the level cap.",
  team: "The app's Team Builder screen: each linked pair and the types they cover.",
};

/** Loads a picture ahead of its being shown, so changing screens does not flash empty. */
function load(shot: Shot): Promise<unknown> {
  const image = new Image();
  image.src = url(shot);
  return image.decode().catch(() => undefined);
}
const layoutNow = (): Shot["layout"] => (window.matchMedia(NARROW).matches ? "narrow" : "wide");

export function ExampleWindow({ onOpen }: { onOpen: () => void }) {
  const first = wide[0].tab;
  /** The screen asked for (its button is lit at once) and the one on show (it changes when its picture has loaded). */
  const [asked, setAsked] = useState(first);
  const [shown, setShown] = useState(first);
  const latest = useRef(first);
  const choose = (tab: string) => {
    setAsked(tab);
    latest.current = tab;
    void load(pick(layoutNow(), tab)).then(() => { if (latest.current === tab) setShown(tab); });
  };
  const big = pick("wide", shown);
  const small = pick("narrow", shown);
  return (
    <figure className="lp-window">
      <div className="lp-tabs">
        {wide.map((shot) => (
          <button key={shot.tab} type="button" aria-pressed={asked === shot.tab} onClick={() => choose(shot.tab)}
            onPointerEnter={() => void load(pick(layoutNow(), shot.tab))} onFocus={() => void load(pick(layoutNow(), shot.tab))}>{shot.label}</button>
        ))}
      </div>
      <div className="lp-shot">
        <picture>
          <source media={NARROW} srcSet={url(small)} width={small.width} height={small.height} />
          <img src={url(big)} width={big.width} height={big.height} alt={ALT[shown] ?? big.label} decoding="async" />
        </picture>
        {/* A click on the picture opens the example run too (for the mouse; the caption's button is the one for the keyboard and for screen readers). */}
        <button type="button" className="lp-shot-open" onClick={onOpen} tabIndex={-1} aria-hidden="true" />
      </div>
      <figcaption className="lp-caption">
        <span>Pictures of the app itself, with an example run: made up, and early in Pokémon Platinum. Open it to click around.</span>
        <button type="button" className="lp-btn sm" onClick={onOpen}>Open the example run</button>
      </figcaption>
    </figure>
  );
}
