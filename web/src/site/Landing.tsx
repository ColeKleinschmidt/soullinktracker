// The first page: what this is, what it keeps, and a way in. A plain light page (the owner's pick, 2026-12-28) with the app's own look inside the example window.
// The name is in one place (NAME). The owner (2026-12-28: "the whole thing should be called the nuzlocke tracker now") chose it: the site is a Nuzlocke app, and Soul Link is its two-player mode.
import { useEffect } from "react";
import { DEFAULTS, paintBackdrop } from "../preview/settings";
import { ExampleWindow } from "./ExampleWindow";
import { picture } from "./exampleRun";
import "./landing.css";

const RETURNING = "soul-link-returning";
const TRIED = "soul-link-tried";

export const NAME = "The Nuzlocke Tracker";

const NOTICE = `${NAME} is an unofficial fan project. It is not affiliated with, endorsed by or sponsored by Nintendo, Creatures Inc., GAME FREAK inc. or The Pokémon Company. Pokémon and Pokémon character names are trademarks of Nintendo. No game files are provided or hosted here: you play your own copy, and it stays in your browser.`;

const KEPT: [string, string][] = [
  ["Encounters", "The game's own map with every area's wild Pokémon, and a record of the encounters you have used or missed."],
  ["Your rules", "Turn rules on or off for the run: first encounter only, static encounters, a level cap, and whether key trainers are shown ahead of time."],
  ["Trainers and level caps", "Every trainer and what they carry, ticked off from your game. The level cap follows the next key trainer you have not beaten."],
  ["Party and boxes", "Your party and boxes read from the game as you play: level, moves, ability, held item and where each Pokémon was caught."],
];

const LINKED: [string, string][] = [
  ["Paired Pokémon", "Each of your Pokémon is paired with one of your partner's, and you see both parties side by side."],
  ["Fallen pairs", "When one of a pair faints, the pair is marked fallen and moves to the memorial."],
  ["Pair rules", "Optional rules for pairs: a type clause, a shiny exemption, and warnings for duplicates and missing nicknames."],
];

const TOGETHER: [string, string][] = [
  ["Meet", "See your partner walk through your game, each of you followed by a Pokémon. Press A beside them for a menu in the game's own style."],
  ["Trade", "Offer a Pokémon, agree, and watch the game's own trade scene, evolution included."],
  ["Battle", "Challenge your partner. You each choose your own moves, with a clock on every turn."],
];

const STEPS: [string, string][] = [
  ["Sign in with Discord", "Discord tells us your name and picture. We never see your email, servers or friends."],
  ["Start a run", "Name it and set your rules. Invite a partner if you want a Soul Link."],
  ["Load your game", "Choose your own game file once. It stays in your browser, and the site reads your progress while you play."],
];

const NEED = [
  "A computer with desktop Chrome or Edge.",
  "Your own copy of a supported Nintendo DS Pokémon game. Pokémon Platinum works today; more DS games and ROM hacks are planned.",
  "A Discord account, and a partner too if you want a Soul Link.",
];

const FAQ: [string, string][] = [
  ["Do I have to download anything?", "No. The game runs in your browser tab. You pick your own game file once and the page remembers it."],
  ["Can I play on my own?", "Yes. Start a run and do not invite anyone. The encounter map, trainers, level caps, rules, party and boxes work without a partner. Soul Link pairs begin when a partner joins. Fallen Pokémon are recorded for Soul Link pairs today, and a record for solo runs is coming."],
  ["What is a Soul Link?", "Two players run a Nuzlocke side by side. Each Pokémon you catch is paired with one your partner catches, and when one of a pair faints, the other is out of the run too."],
  ["Where do I get the game?", "From your own copy. We don't provide or host game files and can't help you find them."],
  ["Which games work?", "Pokémon Platinum today. More DS games and ROM hacks are planned, and each one is checked before it is added."],
  ["What do you keep about me?", "Your Discord name, picture and number (never your email), and what your game reports during a run. If you turn it on, a copy of your game's save too. Your game file never leaves your browser. The Privacy page lists everything, and you can export or delete it all."],
  ["Is this official?", "No. It is an unofficial fan project and is not connected to Nintendo or The Pokémon Company."],
];

// A made-up Soul Link, drawn with the same pictures the app uses: one side, the other side, and whether the pair has fallen.
const PAIRS: { a: [string, number, number]; b: [string, number, number]; fallen?: boolean }[] = [
  { a: ["Turtwig", 387, 17], b: ["Piplup", 393, 17] },
  { a: ["Staravia", 397, 15], b: ["Kricketune", 402, 15] },
  { a: ["Shinx", 403, 15], b: ["Bidoof", 399, 12] },
  { a: ["Geodude", 74, 12], b: ["Zubat", 41, 11], fallen: true },
];

function Mon({ mon, right = false }: { mon: [string, number, number]; right?: boolean }) {
  return <div className={`lp-mon${right ? " r" : ""}`}><img src={picture(mon[1])} alt="" decoding="async" /><span>{mon[0]}<small>Level {mon[2]}</small></span></div>;
}

const Rows = ({ items }: { items: [string, string][] }) => <>{items.map(([title, text]) => <li key={title}><h3>{title}</h3><p className="lp-muted">{text}</p></li>)}</>;
const Cells = ({ items }: { items: [string, string][] }) => <>{items.map(([title, text]) => <div key={title}><h3>{title}</h3><p className="lp-muted">{text}</p></div>)}</>;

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
  // A plain white page behind the start page. The app paints its own backdrop when it opens, so nothing has to be put back.
  useEffect(() => { if (!returning) document.body.style.background = "#fff"; }, [returning]);
  if (returning) return <p role="status" className="on-color mt-24 text-center">Signing you in…</p>;

  return (
    <div className="lp" id="top">
      <a className="lp-skip" href="#main">Skip to the content</a>
      <header className="lp-top">
        <div className="lp-wrap">
          <a className="lp-brand" href="/"><img src="/logo.svg" alt="" />{NAME}</a>
          <nav className="lp-nav" aria-label="Sections">
            <a href="#features">What it keeps</a><a href="#link">Soul Link</a><a href="#how">How it works</a><a href="#faq">Questions</a>
          </nav>
          <span className="lp-sp" />
          <button type="button" className="lp-link" onClick={onExample}>Example run</button>
          <a className="lp-btn sm" href="/auth/discord/login">Sign in<span className="lp-lg">&nbsp;with Discord</span></a>
        </div>
      </header>

      <main id="main">
        {invited && <p role="status" className="lp-invited">You've been invited to a run. Sign in with Discord and you'll be asked to join it.</p>}
        <section className="lp-wrap lp-hero" aria-label="Introduction">
          <h1>Play your Nuzlocke in the browser.</h1>
          <p className="lede lp-muted">Your encounters, level cap and rules are tracked while you play. Add a partner for a Soul Link.</p>
          <div className="lp-cta">
            <a className="lp-btn" href="/auth/discord/login">Sign in with Discord</a>
            <button type="button" className="lp-btn alt" onClick={onExample}>View an example run</button>
          </div>
          <p className="lp-fine lp-muted">
            Nothing to download: the game runs in your browser tab, and your game file stays there. Pokémon Platinum works today; more DS games and ROM hacks are planned.
            By signing in you agree to the <a href="/terms">Terms</a> and the <a href="/privacy">Privacy page</a>.
          </p>
        </section>
        <section className="lp-wrap lp-show" aria-label="An example run"><ExampleWindow onOpen={onExample} /></section>

        <section className="lp-band alt" id="features"><div className="lp-wrap lp-head">
          <div><h2>What a run keeps</h2><p className="lp-muted intro">Read from your game while you play.</p></div>
          <ul className="lp-feat"><Rows items={KEPT} /></ul>
        </div></section>

        <section className="lp-band" id="link"><div className="lp-wrap">
          <div className="lp-split">
            <div>
              <h2>Play it as a Soul Link</h2>
              <p className="lp-muted" style={{ marginTop: 16, maxWidth: "30em" }}>
                Two players run a Nuzlocke side by side. Each Pokémon you catch is paired with one your partner catches, and when one of a pair faints, the other is out of the run too.
              </p>
              <ul className="lp-feat" style={{ marginTop: 30 }}><Rows items={LINKED} /></ul>
            </div>
            <div className="lp-strip" role="img" aria-label="Two linked parties side by side, one pair fallen">
              <div className="names"><span>You</span><span>Your partner</span></div>
              {PAIRS.map((pair) => (
                <div key={pair.a[0]} className={`lp-pair${pair.fallen ? " lp-fallen" : ""}`}>
                  <Mon mon={pair.a} /><div className="lp-cable"><i /></div><Mon mon={pair.b} right />
                </div>
              ))}
              <p className="cap lp-muted">A made-up Soul Link: three living pairs and one that has fallen.</p>
            </div>
          </div>
          <div className="lp-trio"><Cells items={TOGETHER} /></div>
          <p className="lp-after lp-muted">A tab in the game tells you when your partner wants to trade or battle. Trading and battling work with Pokémon Platinum today.</p>
        </div></section>

        <section className="lp-band alt" id="how"><div className="lp-wrap">
          <h2>How it works</h2>
          <ol className="lp-steps">
            {STEPS.map(([title, text], index) => <li key={title}><span className="n">{index + 1}</span><h3>{title}</h3><p className="lp-muted">{text}</p></li>)}
          </ol>
        </div></section>

        <section className="lp-band" id="faq"><div className="lp-wrap lp-head">
          <div><h2>What you need</h2><ul className="lp-ticks" style={{ marginTop: 28 }}>{NEED.map((text) => <li key={text}>{text}</li>)}</ul></div>
          <div>
            <h2 style={{ fontSize: 32, marginBottom: 22 }}>Questions</h2>
            {FAQ.map(([question, answer], index) => <details key={question} open={index === 0}><summary>{question}</summary><p className="lp-muted">{answer}</p></details>)}
          </div>
        </div></section>

        <section className="lp-go"><div className="lp-wrap"><h2>Start a run.</h2><a className="lp-btn" href="/auth/discord/login">Sign in with Discord</a></div></section>
      </main>

      <footer className="lp-foot"><div className="lp-wrap">
        <div className="cols">
          <div>
            <a className="lp-brand" href="/"><img src="/logo.svg" alt="" />{NAME}</a>
            <p className="lp-muted" style={{ marginTop: 14, maxWidth: "20em", fontSize: 15 }}>Pokémon DS Nuzlockes in your browser, with a Soul Link mode for two.</p>
          </div>
          <div><h3>The site</h3><ul>
            <li><a href="/about">About</a></li><li><a href="#how">How it works</a></li>
            <li><button type="button" className="lp-link" style={{ textDecoration: "none", color: "#34436a" }} onClick={onExample}>Example run</button></li>
            <li><a href="/auth/discord/login">Sign in</a></li>
          </ul></div>
          <div><h3>Legal</h3><ul>
            <li><a href="/privacy">Privacy</a></li><li><a href="/terms">Terms</a></li>
            <li><a href="/credits">Credits, licences and source code</a></li><li><a href="/privacy#your-data">Export or delete your data</a></li>
          </ul></div>
          <div><h3>Contact</h3><ul>
            <li><a href="/about#contact">Contact us</a></li><li><a href="/about#contact">Report a problem</a></li>
            <li><a href="/credits#source">Source code (GPL)</a></li>
          </ul></div>
        </div>
        <div className="legal lp-muted"><p>{NOTICE}</p><p>&copy; 2026 {NAME}</p></div>
      </div></footer>
    </div>
  );
}
