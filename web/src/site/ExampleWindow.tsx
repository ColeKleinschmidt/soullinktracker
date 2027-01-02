// An example run on the start page: pictures of the app itself, with a run anyone can look at (the server's /api/example, made by tools/publish_example.py). There are two, one for
// each way to play (a Nuzlocke on your own, a Soul Link of two), and the pictures of each are in shots/<mode>/.
// The pictures are taken from the real app by tools/landing_shots.mjs (run it again, for each mode, when the app's look or an example run changes), so nothing here is drawn by hand.
// A live copy of the app in a frame was tried first (the owner, 2026-12-28) and did not fit its box: pictures fit, load at once, and the real thing is one click away.
// The window has its own tab buttons (they work at every width); a click on the picture opens the real example run.
import { useRef, useState } from "react";
import type { RunMode } from "../lib/modes";

const sets = import.meta.glob<Shot[]>("./shots/*/shots.json", { eager: true, import: "default" });
const urls = import.meta.glob<string>("./shots/*/*.webp", { eager: true, query: "?url", import: "default" });

type Shot = { layout: "wide" | "narrow"; tab: string; label: string; file: string; width: number; height: number };
/** The screen width at and under which the narrow pictures (taken at a phone-like width) are shown. */
const NARROW = "(max-width: 700px)";

const ALT: Record<RunMode, Record<string, string>> = {
  nuzlocke: {
    home: "The app's Home screen: your party and the trainer card on one side, the place you are in and the next key trainer on the other, and the game between them once you have signed in and chosen one.",
    party: "The app's Party screen in a Nuzlocke: your party with the level cap on top, and the memorial of the Pokémon that have fallen.",
    pc: "The app's PC screen: your boxes, and a Pokémon with its stats and moves.",
    pokemon: "The app's Pokémon screen: every Pokémon of the game, to search by name, type, ability, move or place.",
    map: "The app's Map screen: the Sinnoh map with the places caught or missed, and the wild Pokémon of the place picked.",
    trainers: "The app's Trainers screen: the next key trainer, Commander Mars, with her team and the level cap.",
    team: "The app's Team Builder screen: your party and the types it covers.",
  },
  soullink: {
    party: "The app's Party screen in a Soul Link: both players' parties side by side, each pair joined by a link cable, with the level cap on top.",
    pc: "The app's PC screen in a Soul Link: both players' boxes and a pair's two Pokémon with their stats and moves.",
    team: "The app's Team Builder screen in a Soul Link: each linked pair and the types they cover.",
  },
};

const CAPTION: Record<RunMode, string> = {
  nuzlocke: "Pictures of the app itself, with an example Nuzlocke: made up, and early in Pokémon Platinum. Open it to click around.",
  soullink: "Pictures of the app itself, with an example Soul Link of two made-up players, early in Pokémon Platinum. Open it to click around.",
};

/** Loads a picture ahead of its being shown, so changing screens does not flash empty. */
function load(mode: RunMode, shot: Shot): Promise<unknown> {
  const image = new Image();
  image.src = urlOf(mode, shot);
  return image.decode().catch(() => undefined);
}
const urlOf = (mode: RunMode, shot: Shot) => urls[`./shots/${mode}/${shot.file}`];
const layoutNow = (): Shot["layout"] => (window.matchMedia(NARROW).matches ? "narrow" : "wide");

export function ExampleWindow({ mode = "nuzlocke", onOpen }: { mode?: RunMode; onOpen: () => void }) {
  const all = sets[`./shots/${mode}/shots.json`];
  const wide = all.filter((shot) => shot.layout === "wide");
  const pick = (layout: Shot["layout"], tab: string) => all.find((shot) => shot.layout === layout && shot.tab === tab) ?? wide[0];
  const url = (shot: Shot) => urlOf(mode, shot);
  // The window opens on Party, as the example run does, whatever order its buttons are in (Home is first, as in the app's bar).
  const first = wide.find((shot) => shot.tab === "party")?.tab ?? wide[0].tab;
  /** The screen asked for (its button is lit at once) and the one on show (it changes when its picture has loaded). */
  const [asked, setAsked] = useState(first);
  const [shown, setShown] = useState(first);
  const latest = useRef(first);
  const choose = (tab: string) => {
    setAsked(tab);
    latest.current = tab;
    void load(mode, pick(layoutNow(), tab)).then(() => { if (latest.current === tab) setShown(tab); });
  };
  const big = pick("wide", shown);
  const small = pick("narrow", shown);
  return (
    <figure className="lp-window">
      <div className="lp-tabs">
        {wide.map((shot) => (
          <button key={shot.tab} type="button" aria-pressed={asked === shot.tab} onClick={() => choose(shot.tab)}
            onPointerEnter={() => void load(mode, pick(layoutNow(), shot.tab))} onFocus={() => void load(mode, pick(layoutNow(), shot.tab))}>{shot.label}</button>
        ))}
      </div>
      <div className="lp-shot">
        <picture>
          <source media={NARROW} srcSet={url(small)} width={small.width} height={small.height} />
          <img src={url(big)} width={big.width} height={big.height} alt={ALT[mode][shown] ?? big.label} decoding="async" />
        </picture>
        {/* A click on the picture opens the example run too (for the mouse; the caption's button is the one for the keyboard and for screen readers). */}
        <button type="button" className="lp-shot-open" onClick={onOpen} tabIndex={-1} aria-hidden="true" />
      </div>
      <figcaption className="lp-caption">
        <span>{CAPTION[mode]}</span>
        <button type="button" className="lp-btn sm" onClick={onOpen}>Open the example {mode === "soullink" ? "Soul Link" : "Nuzlocke"}</button>
      </figcaption>
    </figure>
  );
}
