// The first page: what this is, a way in, and a way to look around without signing in.
import { useEffect } from "react";
import { itemUrl, spriteUrl } from "../lib/sprites";
import { GameLogo } from "../preview/GameLogo";
import { DEFAULTS, paintBackdrop } from "../preview/settings";
import { HeaderSky } from "../preview/themes";
import { wildPicture } from "../preview/wildMon";

const GAME = "platinum";
const STARTERS = [387, 390, 393]; // Turtwig, Chimchar, Piplup

const BIG = "inline-flex items-center justify-center gap-2 rounded-lg border-2 border-ink px-5 py-2.5 text-lg shadow-[0_3px_0_#1c2947] hover:brightness-110 active:translate-y-0.5 active:shadow-none";

const FEATURES = [
  ["Poke Ball", "Two parties, side by side", "Your team, your partner's team and the PC, with every soul link pair shown together. Links are made for you when you both catch something in the same place."],
  ["Town Map", "The whole Sinnoh map", "Every area on the real map, what lives there at each time of day, and a button for the encounters you missed."],
  ["Vs Recorder", "Trainers and level caps", "Every trainer and their Pokémon, ticked off from your game, with the next big battle and its level cap."],
] as const;

const STEPS = [
  ["Sign in", "With your Discord account. We only see your name and picture."],
  ["Start a run together", "One of you creates it and sends the other an invite code."],
  ["Connect your game", "A few clicks, once. We'll walk you through it."],
] as const;

export function Landing({ onExample }: { onExample: () => void }) {
  useEffect(() => paintBackdrop(DEFAULTS.backdrop), []);

  return (
    <div className="text-ink">
      <header className="top-bar relative text-white">
        <HeaderSky game={GAME} settings={{ theme: "platinum", movingBar: true }} />
        <div className="relative mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2">
          <GameLogo game={GAME} />
          <a href="/auth/discord/login" className="menu-tile flex items-center gap-2 px-4 py-2">Sign in</a>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 pb-16 pt-8 max-sm:px-3">
        <section className="panel relative overflow-hidden p-8 text-center max-sm:p-5">
          <div className="mb-3 flex items-end justify-center gap-1" aria-hidden>
            {STARTERS.map((species) => (
              <img key={species} src={spriteUrl(wildPicture(species))} alt="" className="sprite size-24 max-sm:size-16" />
            ))}
          </div>
          <p className="eyebrow">Pokémon Platinum</p>
          <h1 className="mt-1 text-5xl max-sm:text-4xl">Soul Link Tracker</h1>
          <p className="mx-auto mt-3 max-w-xl text-lg text-muted">
            One calm place for your whole run: both of your parties, every link and every fall,
            the map, and the trainers ahead.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <a href="/auth/discord/login" className={`${BIG} bg-accent text-white`}>Sign in with Discord</a>
            <button type="button" onClick={onExample} className={`${BIG} bg-white`}>See an example run</button>
          </div>
          <p className="mt-3 text-muted">Free. We only read your Discord name and picture.</p>
        </section>

        <section aria-label="What it does" className="grid gap-4 md:grid-cols-3">
          {FEATURES.map(([icon, title, text]) => (
            <article key={title} className="panel overflow-hidden">
              <div className="nav-title flex items-center gap-2 px-3 py-2">
                <img src={itemUrl(icon)} alt="" className="sprite size-8" />
                <h2 className="text-lg">{title}</h2>
              </div>
              <p className="p-4 text-muted">{text}</p>
            </article>
          ))}
        </section>

        <section aria-label="How it works" className="panel overflow-hidden">
          <div className="nav-title px-3 py-2"><h2 className="text-lg">How it works</h2></div>
          <ol className="grid gap-4 p-4 md:grid-cols-3">
            {STEPS.map(([title, text], index) => (
              <li key={title} className="flex gap-3">
                <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg border-2 border-ink bg-warn-soft text-lg">{index + 1}</span>
                <span>
                  <span className="block text-lg">{title}</span>
                  <span className="block text-muted">{text}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <p className="on-color text-center">
          Works on a Windows PC with desktop Chrome or Edge and DeSmuME.
          Not affiliated with Nintendo or The Pokémon Company.
        </p>
      </main>
    </div>
  );
}
