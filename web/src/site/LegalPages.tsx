// The pages about the site: what it is and how to reach it (about), what it keeps (privacy), the terms of using it, and whose work it is built on (credits). Each is at an address of its own and loads without signing in.
// Written in the site's plain voice, and only to say what the site really does: when the site changes, these change with it (the date is in legal.ts).
import { useEffect, useState, type ReactNode } from "react";
import { LEGAL_PAGES, LEGAL_TITLES, LEGAL_UPDATED, type LegalPage } from "./legal";
import licenses from "./licenses.json";

interface Site {
  contact: string | null;
  source: string | null;
  version: string | null;
}

const SOURCE_FALLBACK = "https://github.com/ColeKleinschmidt/soullinktracker";

function A({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="underline decoration-dotted underline-offset-2 hover:text-accent">{children}</a>;
}

function Part({ title, id, children }: { title: string; /** Where a link to this part lands. */ id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-4 space-y-2">
      <h2 className="section-bar">{title}</h2>
      {children}
    </section>
  );
}

const List = ({ children }: { children: ReactNode }) => <ul className="list-disc space-y-1.5 pl-6">{children}</ul>;

/** Where to write: the address the host has set, else the project's page. */
function Contact({ site }: { site: Site | null }) {
  const source = site?.source || SOURCE_FALLBACK;
  if (site?.contact) return <a href={`mailto:${site.contact}`} className="underline decoration-dotted underline-offset-2 hover:text-accent">{site.contact}</a>;
  return <>the project's issues page on GitHub (<A href={`${source}/issues`}>{`${source.replace(/^https?:\/\//, "")}/issues`}</A>). It is public, so leave out personal details; for your own data use Settings, Your data</>;
}

function Shell({ page, children }: { page: LegalPage; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-3 pb-16 pt-6 max-sm:px-2">
      <header className="panel flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
        <a href="/" className="hover:text-accent">← The Nuzlocke Tracker</a>
        <nav aria-label="About the site" className="flex gap-4">
          {LEGAL_PAGES.map((one) => (
            <a key={one} href={`/${one}`} aria-current={one === page ? "page" : undefined}
              className={`underline-offset-4 ${one === page ? "underline" : "hover:underline"}`}>{LEGAL_TITLES[one]}</a>
          ))}
        </nav>
      </header>
      <article className="panel space-y-5 p-5 max-sm:p-3">
        <div>
          <h1 className="text-3xl">{LEGAL_TITLES[page]}</h1>
          <p className="text-muted">Last changed {LEGAL_UPDATED}</p>
        </div>
        {children}
      </article>
      <p className="on-color text-center">An unofficial fan project. Not affiliated with Nintendo, Game Freak, Creatures or The Pokémon Company.</p>
    </div>
  );
}

// About ----------------------------------------------------------------------------------------

function About({ site }: { site: Site | null }) {
  return (
    <>
      <Part title="What this is">
        <p>
          The Nuzlocke Tracker is a free site for playing Nintendo DS Pokémon games as a Nuzlocke. You play your own copy of the game in your browser, and the site follows it:
          the encounters you have used or missed, the level cap, your rules, your party and your boxes. Add a partner and the run becomes a soul link: each of your Pokémon is
          paired with one of theirs, and you can meet, trade and battle inside the game.
        </p>
        <p>Pokémon Platinum works today. More DS games and ROM hacks are planned, and each one is checked before it is added.</p>
      </Part>

      <Part title="Who is behind it">
        <p>It is an unofficial fan project, run by volunteers for fun and not for profit. There is no company behind it, nothing is sold, and there are no adverts.</p>
        <p>It is not made, endorsed or sponsored by Nintendo, Game Freak, Creatures or The Pokémon Company. The <a href="/terms" className="underline decoration-dotted underline-offset-2">terms</a> say what you can expect from it, and the <a href="/credits" className="underline decoration-dotted underline-offset-2">credits</a> say whose work it is built on.</p>
      </Part>

      <Part title="What it keeps about you">
        <p>Your Discord name and picture, and what your game reports during a run. Your game file never leaves your browser. The <a href="/privacy" className="underline decoration-dotted underline-offset-2">privacy page</a> lists everything, and you can download or delete it all.</p>
      </Part>

      <Part id="contact" title="Contact, and reporting a problem">
        <p>To report a bug, ask a question or send a request about your data: <Contact site={site} />.</p>
        <p>If you hold rights in something shown on the site and want it removed, say what it is and where it is on the site, and that you are the rights holder or act for them (see the end of the <a href="/credits" className="underline decoration-dotted underline-offset-2">credits page</a>).</p>
      </Part>
    </>
  );
}

// Privacy --------------------------------------------------------------------------------------

const KEPT: [what: string, holds: string, why: string, long: string][] = [
  ["Your account", "Your Discord number, display name and the code of your picture (nothing else of your Discord account: no email, no servers, no friends).", "To sign you in and to show your name to your run partner.", "Until you delete your account."],
  ["Your sign-in", "A random code. We keep only a scrambled copy of it; your browser keeps the code in a cookie.", "So you stay signed in.", "90 days, or until you sign out or delete your account."],
  ["Your runs", "A run's name, its game, who is in it, its invite code, its rules, your soul links, fallen pairs and the areas you marked as missed.", "A run is what the two of you share.", "Until the run or your account is deleted. A run with a partner carries on without you."],
  ["What your game reports", "Your party and PC Pokémon with their details (species, nickname, level, moves, ability, nature, held item, where and when caught, shiny), your trainer name and number, which character you are, the name you gave your rival, which trainers you have beaten, and your place on the map.", "To fill the tracker's screens for you and your partner.", "While the run exists, also after you leave it, until you delete your account or the run is deleted."],
  ["Your game's own save (only if \"Keep a copy on my account\" is on)", "The game's save file (compressed), the game's name, when it was saved and a random ID of the browser that sent it. Never the game file, and never save states.", "So another computer can continue your game.", "Until you delete it in the saves window, or delete your account."],
  ["Helper programs you paired", "A name you chose, the date, and a scrambled copy of its code.", "So a program on your computer can send your game's data.", "Until you remove it or delete your account."],
  ["Where you are in the game, live, and a Pokémon you offer in a trade", "Only in the server's memory: your position is passed to your partner so their screen can draw you, and a Pokémon you offer in a trade is passed to your partner and checked, until the trade is done or called off. Then it is forgotten. (What the trade changed in your game is reported like everything else your game reports, above.)", "To show your partner's character in your game, and to make a trade between the two of you.", "Seconds, or until the trade ends."],
];

function Privacy({ site }: { site: Site | null }) {
  return (
    <>
      <Part title="In short">
        <List>
          <li>You sign in with Discord. We see your Discord name and picture, and nothing else about your Discord account.</li>
          <li>The tracker keeps what your game reports (your Pokémon, your trainer name, where you are) so that you and your run partner can see each other's run.</li>
          <li>Your game file is never sent to us. It stays in your browser.</li>
          <li>There are no ads, no analytics and no tracking services, and nothing is sold or shared for money.</li>
          <li>You can download a copy of everything we keep about you, and delete all of it, in Settings, Your data.</li>
        </List>
      </Part>

      <Part title="What we keep on our server">
        <div className="space-y-2">
          {KEPT.map(([what, holds, why, long]) => (
            <div key={what} className="rounded-lg border-2 border-line bg-white p-2.5">
              <p className="text-accent">{what}</p>
              <p>{holds}</p>
              <p className="text-muted">Why: {why} How long: {long}</p>
            </div>
          ))}
        </div>
        <p>We do not keep an access log of requests ourselves. Our host, Render, handles every request and may keep its own records (usually your address, the time and the page asked for) under its own policy.</p>
      </Part>

      <Part title="What your run partner sees">
        <p>
          The person you play a run with sees what the tracker shows of you: your Discord name and picture, your trainer name and number, your party and PC Pokémon with their details, which trainers you have beaten,
          what you named your rival, where you are on the map and whether your game is running, and what you share (soul links, fallen pairs, the rules). They do not see your Discord number, your saves, or anything kept in your browser.
        </p>
        <p>Anyone who has a run's invite can join it (two players at most), so only share an invite with people you are happy to share this with.</p>
      </Part>

      <Part title="What stays in your browser">
        <List>
          <li><b>Cookies:</b> one that keeps you signed in (90 days), and one used for ten minutes while you sign in with Discord. The site cannot work without them, so there is no cookie banner.</li>
          <li><b>Site storage:</b> your settings (look, volume, controls), which run you last had open, a few remembered choices, the size of the game column, the sizes of Pokémon pictures, small pictures and times for the game cards, the last game you played, and a random ID of this browser.</li>
          <li><b>Database storage:</b> the game files you chose to keep in this browser, their saves and save states. These do not leave your browser (except a save, if you keep a copy on your account).</li>
          <li><b>Cache:</b> Pokémon pictures, so that they load fast.</li>
        </List>
        <p>You can clear all of this in your browser's site settings. Deleting your account here does not clear what is on your device.</p>
      </Part>

      <Part title="Who else is involved">
        <List>
          <li><b>Discord</b> signs you in, and sees that you use this site. Its policy applies to that. Your Discord picture is loaded from Discord's servers.</li>
          <li><b>Render</b> hosts the site, and <b>MongoDB Atlas</b> keeps the database.</li>
          <li><b>GitHub</b> serves the Pokémon and item pictures (PokeAPI's sprite collection): your browser asks GitHub for them, so GitHub sees your address and that you loaded those pictures.</li>
        </List>
        <p>That is all. Your data is not sold, rented or used for advertising. The host and the database run in data centres that may be in another country from yours.</p>
      </Part>

      <Part id="your-data" title="Your choices">
        <List>
          <li><b>Download your data:</b> Settings, Your data, Download my data. It is everything above that is about you, and nothing that is your partner's.</li>
          <li><b>Delete everything:</b> Settings, Your data, Delete my account. It removes your account, your sign-ins, your game saves, your helpers, what your game reported in every run, the soul links that name your Pokémon, and your part of what a run keeps. A run with a partner carries on for them (with a new invite code); a run only you were in is deleted. It cannot be undone.</li>
          <li><b>Correct it:</b> your name and picture come from Discord. Change them there and sign in again.</li>
          <li><b>More rights:</b> where the law gives you more (the European Union, the United Kingdom, California and some other places: to see, correct, delete, restrict or object to the use of your data, to take it with you, or to complain to the authority that watches over data), you have them. Use the buttons above, or write to {" "}
            <Contact site={site} />. We do not sell or share personal information, so there is nothing to opt out of.</li>
        </List>
      </Part>

      <Part title="Children">
        <p>The Nuzlocke Tracker is for people old enough to use Discord where they live, and never under 13. If you think a child has an account, write to us and it will be deleted.</p>
      </Part>

      <Part title="Keeping it safe">
        <p>The site uses HTTPS only, keeps sign-in codes only as scrambled copies, and takes requests that change anything only from its own pages. No system is perfectly safe: if something goes wrong with your data, we will tell you as the law requires.</p>
      </Part>

      <Part title="Changes, and who to ask">
        <p>If this page changes in a way that matters, the date at the top changes, and the sign-in page says so. Questions, and requests about your data that the buttons cannot do: <Contact site={site} />.</p>
      </Part>
    </>
  );
}

// Terms ----------------------------------------------------------------------------------------

function Terms({ site }: { site: Site | null }) {
  const source = site?.source || SOURCE_FALLBACK;
  return (
    <>
      <p>By signing in or using the Nuzlocke Tracker you agree to these terms and to the <a href="/privacy" className="underline decoration-dotted underline-offset-2">privacy page</a>. If you do not, please do not use the site.</p>

      <Part title="What this is">
        <p>The Nuzlocke Tracker is a free, unofficial fan tool for people playing Nintendo DS Pokémon games as a Nuzlocke, on their own or together with a partner as a soul link run. It runs the game in your browser, follows it, and keeps the record of the run (and, with a partner, shows you each other's progress). It is run by volunteers, for fun, and not for profit.</p>
      </Part>

      <Part title="Your game">
        <List>
          <li>You need your own legally obtained copy of the game. The site does not provide, host, share or link to game files, BIOS files or sites that offer them, and will not help you find them.</li>
          <li>The game file you choose stays in your browser. We never receive it.</li>
          <li>Use the site only with games you are allowed to use in this way where you live.</li>
        </List>
      </Part>

      <Part title="Your account">
        <List>
          <li>You sign in with Discord, and you must be old enough to use Discord where you live (never under 13). One account is for one person.</li>
          <li>You are responsible for what is done with your account, and for the people you invite to a run.</li>
          <li>You can delete your account at any time (Settings, Your data). We may suspend or remove an account that breaks these terms, harms other people or harms the site.</li>
        </List>
      </Part>

      <Part title="How to behave">
        <List>
          <li>Do not try to break, overload, scrape or get around the site, or to reach anyone else's data.</li>
          <li>Do not harass your partner or anyone else. Run names and trainer names are shown to your partner, so keep them civil and lawful.</li>
          <li>Do not use the site to share game files or anything else you have no right to share.</li>
        </List>
      </Part>

      <Part title="Saves can be lost">
        <p>Your saves and save states are kept in your browser, and, if you turn it on, a copy of the game's own save on your account. Browsers can clear their storage, and a site can fail. Download your saves from the saves window and keep your own backups. The tracker is not a place to keep anything you cannot afford to lose.</p>
      </Part>

      <Part title="No promises">
        <p>
          The site is provided as it is, without any warranty, and may be wrong, slow, changed or stopped at any time. To the most that the law allows, the people who run and wrote it are not liable for any loss or damage from using it,
          including lost saves, lost runs, or anything that happens to your game, your computer or your account. Nothing here limits rights you have by law that cannot be waived.
        </p>
      </Part>

      <Part title="Other people's work, and takedowns">
        <p>
          Pokémon and everything that belongs to the games belong to Nintendo, Game Freak, Creatures and The Pokémon Company, and this site is not connected to them. Whose work the site is built on is on the <a href="/credits" className="underline decoration-dotted underline-offset-2">credits page</a>.
          If you hold rights in something shown here and want it removed, write to <Contact site={site} /> saying what it is, where on the site it is, and that you are the rights holder or act for them. It will be looked at and, where it is right, removed promptly.
        </p>
      </Part>

      <Part title="The code is free software">
        <p>The site's own code is free software under the GNU General Public License, version 2 or later: <A href={`${source}`}>{source.replace(/^https?:\/\//, "")}</A>. These terms are about using the site, not about your rights to the code under that licence.</p>
      </Part>

      <Part title="Changes, and who to ask">
        <p>These terms may change; the date at the top says when. Using the site after a change means you accept it. Questions: <Contact site={site} />.</p>
      </Part>
    </>
  );
}

// Credits --------------------------------------------------------------------------------------

type Group = { name: string; version: string; license: string; url: string }[];

function Licences({ title, rows }: { title: string; rows: Group }) {
  return (
    <div>
      <p className="text-accent">{title}</p>
      <ul className="space-y-0.5">
        {rows.map((one) => (
          <li key={one.name} className="flex flex-wrap justify-between gap-x-3">
            {one.url ? <A href={one.url}>{one.name}</A> : <span>{one.name}</span>}
            <span className="text-muted">{one.version} · {one.license}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Credits({ site }: { site: Site | null }) {
  const source = site?.source || SOURCE_FALLBACK;
  const emulator = `${source}/tree/${site?.version || "main"}/emulator`;
  return (
    <>
      <Part title="Not affiliated">
        <p>
          The Nuzlocke Tracker is an unofficial fan project. It is not made, endorsed or sponsored by Nintendo, Game Freak, Creatures or The Pokémon Company. Pokémon and Pokémon character names are trademarks of Nintendo.
          The games, their names, characters, logos and artwork belong to their owners. This project has no right to license them and does not claim any.
        </p>
      </Part>

      <Part title="Pictures from the games">
        <p>
          A few menu icons, the pictures of the overworld, and the trainer and character pictures on the map and trainers screens come from Pokémon Platinum. They are Nintendo's, are not offered under any licence,
          and are shown here as a reference for people who play the game. The Pokémon and item pictures are loaded as you use the site from <A href="https://github.com/PokeAPI/sprites">PokeAPI's sprite collection</A>, and belong to Nintendo too.
          The boxes on the list of supported games are small copies of each game's English box. They are Nintendo's and The Pokémon Company's too, and are there only to say which game is which.
          If you hold the rights and want any of it removed, see the end of this page.
        </p>
      </Part>

      <Part title="The emulator">
        <p>
          The game runs in your browser on <A href="https://desmume.org">DeSmuME</A> (the DeSmuME team, GPL-2.0-or-later), compiled to WebAssembly. Its pieces, each under its own licence:
        </p>
        <List>
          <li>the WebAssembly port by 44670, <A href="https://github.com/44670/desmume-wasm">desmume-wasm</A> (GPL-2.0);</li>
          <li>the patch published by <A href="https://linkcable.app/desmume/source/">Link Cable</A> (GPL-2.0-or-later, copyright linkcable.app): a JIT that compiles the game's code to WebAssembly, and fixes to DeSmuME. It is used exactly as they published it, and it is why the game runs fast enough. Thank you;</li>
          <li>the runtime that Emscripten adds (MIT, the Emscripten authors);</li>
          <li>the glue, the build and everything else in this project, which are our own.</li>
        </List>
        <p>
          The complete source of what you are served is <A href={emulator}>in this project's repository</A> (the <code>emulator</code> folder: the build, the patches and how to rebuild it), plus the two upstream sources named there. No game, ROM or BIOS is provided: you bring your own.
          The Nuzlocke Tracker's multiplayer and tracking are its own design, written from the public Platinum decompilation and our own code, not from Link Cable's or anyone else's.
        </p>
      </Part>

      <Part title="Data and text">
        <List>
          <li><A href="https://pokeapi.co">PokeAPI</A> (BSD-3-Clause): the Pokémon, move, ability and type data.</li>
          <li>
            The pictures of Pokémon following a player in the game are the overworld sprites of the <A href="https://github.com/rh-hideout/pokeemerald-expansion">pokeemerald-expansion</A> project, made by its community (credited there, among
            them princess-phoenix, larryturbo and kidkatt). They are loaded from that project's repository while you play and are not kept by this site; the Pokémon they show belong to Nintendo.
          </li>
          <li>
            <A href="https://bulbapedia.bulbagarden.net">Bulbapedia</A> and its contributors: the notes on where an item comes from and the notes on gift and egg Pokémon (on the map, items and Pokémon screens) are taken from its pages, under the{" "}
            <A href="https://creativecommons.org/licenses/by-nc-sa/2.5/">Creative Commons Attribution-NonCommercial-ShareAlike 2.5</A> licence. That is why the Nuzlocke Tracker stays non-commercial, and why those notes stay under that licence.
          </li>
          <li><A href="https://github.com/pret/pokeplatinum">pokeplatinum</A> (the Pokémon Platinum decompilation), <A href="https://github.com/kwsch/PKHeX">PKHeX</A> and community notes on the DS save format were read to find where the game keeps its data. None of their code is copied.</li>
          <li>The pixel lettering was drawn for this project.</li>
          <li>
            The start page is set in <A href="https://fonts.google.com/specimen/Bricolage+Grotesque">Bricolage Grotesque</A> (Mathieu Triay) and <A href="https://fonts.google.com/specimen/Hanken+Grotesk">Hanken Grotesk</A> (Hanken Design Co.), both under the
            {" "}<A href="https://openfontlicense.org">SIL Open Font License 1.1</A>. They are served from this site, not from Google.
          </li>
        </List>
      </Part>

      <Part title="Software">
        <Licences title="In your browser" rows={licenses.page} />
        <Licences title="Used to build it" rows={licenses.builtWith} />
        <Licences title="On the server" rows={licenses.server} />
        <p className="text-muted">Read from the packages' own information. The full notices are in the project's <A href={`${source}/blob/main/NOTICE`}>NOTICE</A> and LICENSE files.</p>
      </Part>

      <Part id="source" title="This project">
        <p>
          The project's own code is free software under the GNU General Public License, version 2 or later: <A href={source}>{source.replace(/^https?:\/\//, "")}</A>.
          {site?.version ? <> This is version <code>{site.version.slice(0, 8)}</code>.</> : null}
        </p>
      </Part>

      <Part title="If you hold the rights">
        <p>
          If something here is yours and you want it removed, write to <Contact site={site} />, saying what it is, where on the site it is, and that you are the rights holder or act for them. It will be looked at and, where it is right, removed promptly.
        </p>
      </Part>
    </>
  );
}

// ----------------------------------------------------------------------------------------------

export default function LegalPages({ page }: { page: LegalPage }) {
  const [site, setSite] = useState<Site | null>(null);
  useEffect(() => {
    document.title = `${LEGAL_TITLES[page]} · The Nuzlocke Tracker`;
    // A link to a part of a page (the privacy page's "Your choices") lands there once the page has been drawn.
    if (location.hash) setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), 0);
    fetch("/api/site").then((response) => (response.ok ? response.json() : null)).then(setSite, () => undefined);
  }, [page]);
  return (
    <Shell page={page}>
      {page === "about" && <About site={site} />}
      {page === "privacy" && <Privacy site={site} />}
      {page === "terms" && <Terms site={site} />}
      {page === "credits" && <Credits site={site} />}
    </Shell>
  );
}
