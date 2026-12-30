# Art direction: "the DS menu, made for two players"

The website looks like the Start menu of a Nintendo DS Pokémon game: a bright blue backdrop, cream windows with dark ink outlines and a blue inner edge, lettering drawn in pixels with a soft drop shadow, and the game's own pictures. It is a tool two people use beside a running game, so it feels like part of that game, not like a dashboard laid over it.

Since 2026-12-28 the app has **two zones** (the owner chose "option B, two zones" from three mock-ups): the screens that copy the game keep everything below, and the windows that are tools (Settings, the rules, rename and delete) take the website's look, so the app and the start page read as one product. See "Two zones" below.

This describes what the site already is (read from `web/src/preview/preview.css`, `themes.tsx` and the components) and what to hold to when adding to it. The owner's individual decisions are in `.claude/skills/add-game/reference/11-ui-conventions.md`; this page is the summary and the reasons.

## What kind of surface this is

Using the vocabulary of the Impeccable design skill, nearly all of the site is **Operate** (a person finishing a task: reading a party, linking a catch, checking a trainer): scanability, consistency and what the player already knows from the game outrank expression, and the personality lives in precise details. Only the landing and sign-in screens are **Persuade**. The sign-in screens use the same world; the landing page (since 2026-12-28) is plain paper with the app's real screens in a window, so it shows what the site is instead of describing it (see `11-ui-conventions.md`, "The landing page").

## The look

| Part | Rule |
| --- | --- |
| **Backdrop** | A vertical blue gradient (`#5aa6d8` to `#2f6c9c`), the colour of the DS menus. Never dark mode, never violet. |
| **Windows** (`panel`) | Cream `#fbf9f1`, 3px ink `#1c2947` outline, 0.875rem corners, a 2px blue inner edge, a flat 5px drop underneath (no blur). Content sits in windows. |
| **Top bar** | Ink `#1c2947` finished with the Poké Ball band: a cream line, then red `#d23b34`, then ink. The one place the brand red is a large shape. |
| **Colour roles** | Ink for text, red for the accent and danger-adjacent calls to act, teal `#0a7d70` for "soul linked", green good, amber warn, red bad. Each Pokémon type keeps the game's colour (`typeColors.ts`). Nothing else gets a colour of its own. |
| **Lettering** | In the game zone, one pixel font, **SoulLink Pixel**, drawn for this project; one weight (never faked bold). (The tool zone's type is under "Two zones".) Sizes are **20px and 30px only**, so it stays crisp; the only 10px text is a few tiny tags (the KO chip, the HP tag, the "???" type). Text carries the game's soft 2px shadow (`data-shadow="off"` turns it off). |
| **Pictures** | The game's own: item, Pokémon and menu pictures, and pixel icons drawn on a grid and shown at whole-number scales (`NavIcon`); a shop is marked with a small round Poké Dollar badge. `image-rendering: pixelated`. No icon library, no emoji, no photographs, no stock art. |
| **Gradients** | Soft and gentle, and always a gradient, never a hard seam: a Pokémon page's top line fades from its type colour; plates are soft drifting washes. Special things get special surfaces: gifts a gingham, statics a holographic sheen, the starter its own wash. |
| **Banners** | A themed sky, ribbons, drifting particles and a skyline per game (`themes.tsx`), the one place the design is allowed to be scenery. |
| **Depth** | Flat hard shadows (a 2-5px offset in a dark ink at low opacity), outlines and inner edges. No blur, no glass, no neon glows (a window's backdrop is a flat dim). |

## Two zones (the owner, 2026-12-28: "go with option B")

**The game zone** is the DS menu described above: Party, PC, Pokémon, Items, Moves, Map, Trainers, Team Builder, Journal, the Pokémon, move, item and shop pages, the linker and the pair sheet, the account and run menus, everything that shows the game's own pictures. Nothing in it changes.

**The tool zone** is a window where a person sets something rather than reads the game: **Settings (every page), the rules window, rename and delete** (the class `tool-window`, at the end of `preview.css`). It uses the website's look, the same as the start page:

| Part | Rule |
| --- | --- |
| **Window** | White, a 2px ink `#1c2947` outline, 16px corners, a flat 5px drop underneath; panes `#f1f6fa`, hairlines `#cdd9e6` and `#b9cadb`. |
| **Type** | **Bricolage Grotesque** for the title and each group's heading, **Hanken Grotesk** for the rest (both open licence, served from the site, `web/src/site/fonts/`), real weights, 15 to 17px text (the `--text-*` sizes are set again inside the window), no pixel font and no drop shadow. |
| **Choices** | Rounded pills: the open one filled ink, the others outlined (`.answer`, `Choices`, the tabs); a checkbox is a rounded square filled blue when on. |
| **Buttons** | A filled button is the website's blue `#1f5f93` (`bg-action`, hover `#184d78`), everywhere in the app; a plain one is white with a pale outline and no hard shadow. |
| **Focus** | The website's orange `#e8832a`, a 3px ring, everywhere in the app. |

The red accent (`--color-accent`) is not a button colour any more: it stays for the game screens' own marks (the Poké Ball band, the red edge of a lit tab in the game zone, small icons).

**The mark** replaces the game's own logo in the top bar: the app's pin alone, flat on the bar (the owner, 2026-12-29: "that aligns more with the 1180px wide one"); "The Nuzlocke Tracker" is its tooltip and accessible name. The game the run is on is named in the run's button, "Pokémon Platinum - (badge) Soul Link - Sunny" (from `tracker/data/games.json`; a hack shows its own name). No official game logo is used anywhere.

**The screens' tabs** are the website's rounded buttons (white, a pale outline, the open one filled ink), not tiles of a menu. They carry their words whenever the bar is wide enough (from 1110 px of its own width, `data-tabs="labels"`), the picture in a round bubble at the button's end; only a bar too narrow for the words shows pictures alone and the name of the open screen (`data-tabs="icons"`; a button's full name is its tooltip and accessible name). A phone keeps its bottom bar of tiles, naming only the open screen.

**The top bar is one slim row** (the owner, 2026-12-29, shown three options: "i like optin 1, the one slim row looks great"; then: "i want the home to log the nav bar items ... to be centered completely, maybe we minimize the run name thing heavily"): 65 px. At the left the pin and **the run's button**, one small line of three parts on one centre line, a hairline between them: the game, the kind of run in a round badge (a gravestone for a Nuzlocke, a chain for a Soul Link) with its name, and the partner ("Pokémon Platinum | (badge) Nuzlocke"; 32 px tall, the badge 22 px; with little room the game goes and the badge sits at the pill's edge, and only the partner's name is cut short); the run's own name is its tooltip and the first line of its row in the list. In the middle **the screens' buttons, exactly centred on the bar** (a grid of `1fr auto 1fr`, so the two sides are one width). At the right **the account as one round pill** (you, Settings, DeSmuME, your partner): only your name and Sign in keep their words, the other tiles are pictures (tooltip and screen-reader name stay). The run's list is a tool window (white, the website's fonts; a badge, the name and the game and kind of each run, a check on the open one with a pencil and a bin beside it, "Start or join a run" at the bottom) hanging from the run's left edge. **No width number picks the layout**: the page tries the steps in `BAR_STEPS` (`PreviewApp.tsx`) from the richest and takes the first that fits, where fitting means the buttons plus twice the wider side: one row with full names, short names, pictures with the open screen's name, pictures with the run's button without the game's name, then two rows (111 px: the buttons, still centred, on a row of their own, in the same ways). So a long run name, a partner, the Home tile or the start page's four-tile example all find their own step. A phone is one row at the top (pin, run, account) with the buttons at the bottom of the screen.

**The backdrop colour is still the player's** (Settings, Display): a window of the tool zone sits on it as before.

## Layout habits (the owner's rules, in short)

- **Static.** Bars and boxes do not float or stick unless they must. Pop-ups appear over, not between, things.
- **One line.** Controls fit on one row; a long list shows what fits and a "+N".
- **Fixed sizes.** Cards, rows and plates keep one size whatever they hold (truncate, don't wrap).
- **Pictures over words**, with the name beside the picture.
- **Anything clickable looks clickable** (a dotted underline on a link in a sentence, a hover lift or glow on a tile). Anything not clickable doesn't.
- **A tooltip describes what is under the pointer**, exactly.
- The top bar lays itself out by what fits in its own width, not by screen size (`data-row` one or two, `data-bar` full, short, icons, phone, `data-tabs` for whether the tabs carry words, `data-mark` full or pin).

## Motion

The site is calm: motion confirms a touch or gives a place some life, and never gets in the way of the game being played beside it. The lag rule applies: nothing may cost frames (no polling, no per-frame work).

Current practice:
- Hover and press: **120ms** on transform and colour (`menu-tile`, `slot`), a lift of 2px or a scale of 1.02 to 1.08.
- Things appearing: **180 to 240ms**, `ease-out`, a short rise or slide (`rise`, `slide-in`, `run-in`). Nothing appears from nothing: always a little offset or fade, never `scale(0)`.
- Game-like steps: bars and pulses use `steps()` (the HP bar, the link cable) so they move like the game's, not like a web page.
- Ambient loops (sky, particles, plates, the "found" ring) are scenery and signals, never on data you must read.
- `prefers-reduced-motion` turns all of it off.

To hold to when adding motion (from Emil Kowalski's design-engineering skill, as far as it fits this look):
- Animate `transform` and `opacity`, not layout; name the properties (no `transition: all`).
- `ease-out` (or `steps()`) for things entering; never `ease-in` on interface; keep interface motion under about 300ms.
- A pressed button gives feedback (a small scale-down or a shifted shadow), and a hover that does not need the pointer moving again (hover-only motion is gated to devices that can hover).
- Pop-ups grow from what opened them (the pointer arrows do this); modal windows stay centred.
- Prefer transitions to keyframes for anything that can be interrupted (a hover, a toggle); use keyframes for one-way entrances and loops.

## Voice

Plain words, the game's own names (the in-game spelling of items, moves, places), sentence case, short. A button says what it does, not how ("Switch account", "Log out of this device"); a line says what is wrong and what to do ("DeSmuME isn't running"). No filler such as "seamless", "powerful" or "simply", no exclamation marks, no explaining the obvious. Errors and empty states are written like the game's own messages.

## What this is not

A dark SaaS dashboard; a violet gradient; frosted glass; cards with pastel blobs; gradient text; a bento grid; stock photography or hero illustrations; emoji or an icon pack; centred-everything marketing sections; a second typeface **in the game zone** (the tool zone's two website fonts are on purpose). If a design reads as generic, it has left the game's world: go back to a menu in Platinum and look at what it would do.

## Checking a change

1. Does it use the tokens above (no new colour, no new size, no second font in the game zone)? Is it in the right zone: a screen that shows the game's pictures is the game zone; a window where something is set is the tool zone?
2. Is every picture crisp at its scale, and does it come from the game or from the pixel icon set?
3. Does it hold at the top bar's widths (1900, 1500, 1300, 1100, 900) and at a phone width, in one line where the rules say one line?
4. Is every clickable thing recognisably clickable, and does each hover text say the truth?
5. Does the motion stay inside the rules above and switch off with reduced motion?
6. Screenshot it (see `tools/browser_check/drive.mjs`) before calling it done.

## Known loose ends (found while writing this)

- Done 2026-12-10: the older dark violet interface (`web/src/styles.css`, `App.tsx`, the unused `components/` and the old links and partner libraries with their tests) is deleted (checked by walking every import from `index.html` and `preview.html`: nothing reached it); `web/index.html` declares `color-scheme: light`; menu tiles, slots, map pins, buildings, people and shop rows have a pressed state (`:active`); the hover rules that move or grow something (`scale`, `translate`, `transform`) are inside `@media (hover: hover)`. Still open: colour-only hovers are not gated (they do no harm on touch), and the site and admin pages (`web/src/site`, `web/src/admin`) were not checked for the same two rules.
