// The header and footer of the site's own pages: the start page and the pages about the site (about, privacy, terms, credits) share them, so they read as one site (the owner,
// 2026-12-31: "the contact pages and stuff are not with the current design and setup of the application"). On the start page the links go to its sections and the example
// opens in place; on another page they go to the start page.
import type { CSSProperties } from "react";
import { Brand, NAME } from "./Brand";
import { DiscordMark } from "./DiscordMark";
import "./landing.css";

export const NOTICE = `${NAME} is an unofficial fan project. It is not affiliated with, endorsed by or sponsored by Nintendo, Creatures Inc., GAME FREAK inc. or The Pokémon Company. Pokémon and Pokémon character names are trademarks of Nintendo. No game files are provided or hosted here: you play your own copy, and it stays in your browser. The Discord logo is a trademark of Discord Inc., shown only to say that you sign in with Discord.`;

/** Opens the example run: a button on the start page (which keeps the page), a link to the start page's example from any other page. */
function ExampleLink({ onExample, className = "lp-link", style }: { onExample?: () => void; className?: string; style?: CSSProperties }) {
  return onExample
    ? <button type="button" className={className} style={style} onClick={onExample}>Example run</button>
    : <a className={className} style={style} href="/#example">Example run</a>;
}

export function SiteHeader({ onExample }: {
  /** Given on the start page only: the example opens in place. */
  onExample?: () => void;
}) {
  // On the start page the sections are on the page; from another page they are on the start page.
  const at = onExample ? "" : "/";
  return (
    <>
      <a className="lp-skip" href="#main">Skip to the content</a>
      <header className="lp-top">
        <div className="lp-wrap">
          <Brand />
          <nav className="lp-nav" aria-label="Sections">
            <a href={`${at}#modes`}>Ways to play</a><a href={`${at}#features`}>What it keeps</a><a href={`${at}#games`}>Games</a><a href={`${at}#how`}>How it works</a><a href={`${at}#faq`}>Questions</a>
          </nav>
          <span className="lp-sp" />
          <ExampleLink onExample={onExample} />
          <a className="lp-btn sm" href="/auth/discord/login" aria-label="Sign in with Discord"><DiscordMark className="lp-mark" />Sign in</a>
        </div>
      </header>
    </>
  );
}

export function SiteFooter({ onExample }: { onExample?: () => void }) {
  const at = onExample ? "" : "/";
  return (
    <footer className="lp-foot"><div className="lp-wrap">
      <div className="cols">
        <div>
          <Brand />
          <p className="lp-muted" style={{ marginTop: 14, maxWidth: "20em", fontSize: 15 }}>Pokémon DS Nuzlockes in your browser, with a Soul Link mode for two.</p>
        </div>
        <div><h3>The site</h3><ul>
          <li><a href="/about">About</a></li><li><a href={`${at}#how`}>How it works</a></li>
          <li><ExampleLink onExample={onExample} style={{ textDecoration: "none", color: "#34436a" }} /></li>
          <li><a href={`${at}#games`}>Supported games</a></li>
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
  );
}
