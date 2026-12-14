// The first page: what this is, what it is good for, and a way in. No top bar.
import { useEffect } from "react";
import { itemUrl } from "../lib/sprites";
import { DEFAULTS, paintBackdrop } from "../preview/settings";

const RETURNING = "soul-link-returning";
const TRIED = "soul-link-tried";

const BIG = "inline-flex items-center justify-center gap-2 rounded-lg border-2 border-ink px-5 py-2.5 text-lg shadow-[0_3px_0_#1c2947] hover:brightness-110 active:translate-y-0.5 active:shadow-none";

const FEATURES = [
  ["Poke Ball", "Both parties in one place", "See your party and PC next to your partner's. It updates by itself while you play."],
  ["Soul Dew", "Links and falls", "Pairs your Pokémon with your partner's, marks them fallen when one faints, and keeps a memorial and history."],
  ["Town Map", "Encounter map", "The game's own map with every area's wild Pokémon, and a record of the encounters you've used or missed."],
  ["Vs Recorder", "Trainers and level caps", "Every trainer and what they carry, ticked off from your game, with a level cap that follows the next big battle."],
] as const;

const STEPS = [
  ["Sign in with Discord", "We only see your name and picture."],
  ["Start a run together", "One of you creates it and sends the invite link. The other opens it to join."],
  ["Connect your game", "Each of you links your own game once. The site walks you through it."],
] as const;

export function Landing({ onExample, invited = false }: { onExample: () => void; /** Arrived by an invite link, so signing in comes first. */ invited?: boolean }) {
  useEffect(() => paintBackdrop(DEFAULTS.backdrop), []);
  // This browser signed in before and the session has run out: go through Discord again by
  // itself, once, rather than waiting for a click.
  const returning = localStorage.getItem(RETURNING) === "1" && !sessionStorage.getItem(TRIED);
  useEffect(() => {
    if (!returning) return;
    sessionStorage.setItem(TRIED, "1");
    location.replace("/auth/discord/login");
  }, [returning]);
  if (returning) return <p role="status" className="on-color mt-24 text-center">Signing you in…</p>;

  return (
    <main className="mx-auto max-w-4xl space-y-5 px-4 pb-16 pt-10 text-ink max-sm:px-3">
      <section className="panel p-8 text-center max-sm:p-5">
        <img src="/logo.svg" alt="" width={96} height={96} className="mx-auto mb-3 [image-rendering:pixelated]" />
        <h1 className="text-5xl max-sm:text-4xl">Soul Link Tracker</h1>
        <p className="mx-auto mt-3 max-w-xl text-xl">
          A tracker for two people playing a Pokémon Soul Link together.
        </p>
        <p className="mx-auto mt-2 max-w-xl text-muted">
          It reads both players' games as you play and keeps everything in one place, so you
          don't have to look things up or swap between windows.
        </p>
        {invited && (
          <p role="status" className="mx-auto mt-4 max-w-xl rounded-lg bg-warn-soft p-2">
            You've been invited to a run. Sign in with Discord and you'll be asked to join it.
          </p>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <a href="/auth/discord/login" className={`${BIG} bg-accent text-white`}>Sign in with Discord</a>
          <button type="button" onClick={onExample} className={`${BIG} bg-white`}>View an example run</button>
        </div>
        <p className="mx-auto mt-3 max-w-xl text-sm text-muted">
          By signing in you agree to the <a href="/terms" className="underline decoration-dotted underline-offset-2">Terms</a> and the{" "}
          <a href="/privacy" className="underline decoration-dotted underline-offset-2">Privacy page</a>. Your game file never leaves your browser.
        </p>
      </section>

      <section aria-label="What it does" className="grid gap-4 sm:grid-cols-2">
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

      <section aria-label="Getting started" className="panel overflow-hidden">
        <div className="nav-title px-3 py-2"><h2 className="text-lg">Getting started</h2></div>
        <ol className="grid gap-4 p-4 sm:grid-cols-3">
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

      <section aria-label="What you need" className="panel p-4">
        <h2 className="text-lg">What you need</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
          <li>A Windows PC with desktop Chrome or Edge, and the DeSmuME emulator.</li>
          <li>Your own copy of a supported Nintendo DS Pokémon game. Pokémon Platinum works today; more DS games and ROM hacks are being added.</li>
          <li>A partner with the same setup.</li>
        </ul>
      </section>

      <p className="on-color text-center">
        Not affiliated with Nintendo or The Pokémon Company. <a href="/credits" className="underline">Credits</a> · <a href="/privacy" className="underline">Privacy</a> · <a href="/terms" className="underline">Terms</a>
      </p>
    </main>
  );
}
