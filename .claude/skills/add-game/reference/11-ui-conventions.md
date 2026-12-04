# UI conventions and decisions (the owner's design rules)

These are decisions the owner has made about how the app looks and behaves, collected while building Platinum. They apply to every game: when a new game adds a screen, a filter, a plate or an icon, follow them. **When a new decision is made, add it here the same day** (see "Keeping this current" in `SKILL.md`).

## Principles

- **Static things.** Bars, boxes and menus do not float or stick unless they must (the Rules page top bar and message box were un-stuck for this). Opening a menu must never push the page or map around: expanding things hover over the content (`absolute`, `z-index`), or sit in a space already reserved.
- **One line.** The owner dislikes controls that wrap into several lines. Prefer one row that fits; if a list is long, show what fits plus a "+N" button that opens a floating panel with only the rest (never repeat what is already visible). No sideways scroll bars for result lists.
- **Fixed sizes.** Things that can vary in content keep one size: banners, plates, cards, rows (fixed height, `truncate`, `whitespace-nowrap`) so nothing pushes its neighbours.
- **Pictures over words.** Prefer the game's own item pictures, pixel art and small icons to text, with the name next to them. Use the same icon for the same thing everywhere (Town Map for the map, Pokémon Center for living pairs, Itemfinder/Dowsing Machine for hidden things).
- **Accurate hover text.** A tooltip must describe the thing under the pointer. `ItemIcon` says "Holding X" only with the `held` prop (a Pokémon's real held item); anywhere else it is just the item's name.
- **Pixel art stays crisp.** Draw `NavIcon` art on a grid and show it at an integer scale (16-pixel art at `size-4`, `size-8`); odd sizes blur. When the owner points at a real game sprite (a link), use that sprite, shrunk: download it, make the white surround transparent (flood fill from the corners), keep a native or smooth-downscaled copy in `web/src/preview/assets/` (the Pokémon Center is `pokemon-center.png`, 48 px, shown at 24). Otherwise draw original pixel art in the game's style. Item and Pokémon pictures come from PokeAPI's sprite repository.
- **Soft, not harsh.** Colours and effects are gentle: the starter plate is a soft drifting mint, coral and sky wash, not hard stripes.
- **Lag matters.** Nothing polls the game near every frame; animations respect `prefers-reduced-motion`.

## Filters and search

- The map's top bar, in order: **encounter kind** (None, All, Wild, Gift, Egg, Static, Trade, Honey Tree, Daily), **area status** (None, All, Uncaught, Caught, Missed), then a **small search box** last, all on one line. The Pokémon filtering menu is first.
- Every filter group starts with **None** (the default, nothing highlighted), then **All** (everything of that kind), then the specific choices. Clicking the chosen choice again returns to None.
- **Item filter**: its own thin bar at the bottom of the map (styled like the top bar, `nav-title`), choices None, All, Items, Poké Balls, TMs, HMs, Berries, Key items, Hidden, each with the game's picture and a count. Pictures: Potion, Poké Ball, TM disc, blue HM disc (`hm05`), Leppa Berry, Town Map, Dowsing Machine. Items are also found by typing their name in the search box.
- **Left and right arrow keys** move through a filter group's choices once a button in it has focus (`Choices` in `parts.tsx`).
- **Matching places**: one floating row over the top of the map (it never pushes the map), the first row of chips, then "+N" opening a floating panel of only the remaining places. Chip row height is exactly one chip plus its 3D edge.
- A filter result bar must not cover the run menu: the map panels are their own stacking layers (`isolate`).

## Plates and scenery (`AreaPlate.tsx`)

- A place's plate has scenery by kind, judged from the name: route grass, forest, cave rock (all caves, Ravaged Path and similar included), water, town, factory, building, windmill, ruins, Distortion World swirl, Spear Pillar starry dusk, League gold on blue, gym red, ghost purple haze.
- **Gifts** get a slanted green, white and pink gingham that drifts; **statics** a holographic shimmer; the **starter** its own plate labelled "Starter" in soft mint, coral and sky with a slow drift and faint glints. These show where the Pokémon was obtained, which may be the same route as a wild catch.
- **Gifts and statics never count as an area's wild encounter** (status, auto-link, "uncaught"), but their picture still shows on the map at the place they were obtained. When an area has a wild catch and a gift, the wild one is the big disc and up to two more sit beside it in small discs.

## Map items

- Each item on the map is its picture on a warm semi-transparent amber disc with a pale ring (dashed ring for hidden items). They show at zoom 3 and closer. Items inside buildings and caves have no overworld spot, so they appear only in the area's "Items here" list.
- **The area panel follows the filters:** with an item filter on and no Pokémon filter, clicking an area shows only its "Items here" (of the chosen kind) and nothing about Pokémon; with a Pokémon filter (encounter kind or area status) and no item filter, only its Pokémon sections and no items; with both on, or neither, everything.
- **TMs and HMs** are named with their move ("TM27 - Return") everywhere (map, lists, search) and their disc is the colour of that move's type (`tm-electric`, `tm-normal`...), never a plain "TM27" in one colour.
- **Items here** is a collapsible row in the area panel, open by default for each area (the owner's choice; closing it lasts only until another area is chosen), one full-width row per item so names are never cut off, tagged Hidden, Given, or its kind.

## Trainers and the home screen

- **What is a key trainer:** a fight you are forced to take part in to progress the story, win or lose (the first rival fight counts although winning it is optional). Optional fights, rematches, post-game fights and multi battles beside your partner do not.
- **Beaten trainers** (Trainers screen): a trainer you have beaten is shown a little greyed out (faded and desaturated) in the list and in the banner. Opening one shows, in a gold-trimmed navy panel in the same card style as the trainer's own team (`Victory.tsx`), **the party that beat them**, recorded when the tracker saw the flag appear: yours, and your partner's under it if they have beaten the trainer too. A chip `BeatCount` with one tick box per player and "1/2" or "2/2" shows how many of the two of you have beaten them (nothing until one has). A trainer beaten before the tracker was watching has no recorded party and shows no panel.
- **Jumping to a key trainer from another screen** (the home card's trainer name) opens the key trainer banner at the top of the Trainers screen on that trainer and scrolls to the top; only a non-key trainer opens its own card in the list.
- **Spoiler setting "Show key trainers"** (a run rule under Limits, on by default, `showKeyTrainers`; an earlier `showNextTrainer` is retired): when off, **every key trainer you have not beaten** is hidden everywhere. That is the Trainers banner and the tooltips of its numbered boxes, the whole list below it (a hidden trainer is one compact card showing a single "?" with no name, class, portrait, team or level, and it cannot be opened), the search (it never finds them), a place heading that would give them away (a place holding only hidden key trainers shows "? ? ?"), the home card, and the level cap badge's head icon. Hidden things are **a question mark, never the word "Hidden"**: a hidden Pokémon card is one whole "?" container, and so are the cards of trainers hidden by the teams setting. Hovering says `KEY_HINT` ("Turn on Show key trainers to see this"). Once beaten they show normally. The level cap, if on, still shows its number.
- **Key trainers** (Trainers screen): the row of boxes under the banner has **no numbers** (28 of them do not fit with digits): plain coloured boxes (current gold, next green, beaten white with a tick, coming up dim), each with its trainer's name as a tooltip. The boxes are **rounded squares** (never tall rectangles), one line, shrinking together as the count grows. The left and right arrow keys step through them **in a loop** (left of the first goes to the last, right of the last to the first), and the keyboard focus outline moves to the box now shown, so the outline never stays on the box that was clicked. The arrow keys also work unless focus is in a text box or a filter group (those use the arrows themselves). Fights that come in versions (the rival's, by which starter he has) show only the version the player will meet, chosen from the starter they own, and count as beaten once any version is.
- Elite Four and Champion banners: gold rim and a glint that sweeps the whole banner, fading in at the start and out at the end, then rests. The Champion's banner is a night sky with twinkling stars and a gold name. ACE Pokémon get gold "ACE" lettering. Cards keep a fixed size.
- **Next key trainer card (home screen)**: each row is a leading icon then its content, like the other cards. Row 1: the trainer's class head icon (leading, outside the name), then their name in a bordered white button (clickable, opens their card), then their level. Row 2: a Town Map picture (leading), then the location as the Trainers screen's plate in its slim form (`slim` and `fill` on `AreaPlate`: as tall as a text row, name shortened with an ellipsis; clickable, opens the map), then the team's sprites (small, overlapping) or a count. **The name button and the place plate are the same width and height**, and each is followed by a column of equal width (the level; the team). No "map" text. The three cards must stay the same width and height: cards are `min-w-0`, names truncate, plates never grow the row.
- **Level cap badge** (top of the party screen): a large gold plate (56 px tall) with the next key trainer's head icon, "LEVEL CAP" on one line in capitals, and the number very large in a dark inset box. It must never wrap the words onto two lines.
- **Living pairs** use the Pokémon Center sprite (shrunk from the real one); fallen pairs the gravestone. **The two icons are shown at the same size** (32 px, which is the 16 px tombstone at exactly 2x), side by side in the home card, each in a row exactly 32 px tall (`Line tall`), so they sit inside their row with nothing sticking out above or below. **The gravestone** is the owner's own 16 by 16 pixel tombstone (`web/src/preview/assets/pokemon-tombstone.png`, from their Downloads folder), shown by `Icon name="grave"` everywhere a gravestone appears; it replaced two earlier drawn versions.
- **Trainer sheets** (a Pokémon's card): name, types, then held item and ability, then four move cards. A move card shows the move's **name first, then its category icon (physical, special, status) after it**. An empty held item is a dashed box with a dash, never the words "No item"; empty move slots are the same dashed box.
- **Elite Four and Champion banners**: the class is shown **once**, as a golden chip beside the location (not again at the top). Other trainers' class chips are plain.
- **Double battles** (Jupiter and Mars, Cyrus and a partner, and so on): the team's Pokémon are marked blue and red by trainer, and the two trainers' names are shown only as a small coloured legend inline in the chip row ("Double battle ● Jupiter ● Mars"), never as a row above the team. A double battle's card must be exactly as tall as a single battle's.
- **A team of one type must still get a background**: the banner gradient mixes the team's two commonest types, and with one type it must reuse the first, otherwise the whole CSS value is invalid and the banner is white with white text (this made the first Barry card, a lone Chimchar, blank).
- The **Team Builder** pair preview shows each Pokémon, its name, level and types only; no move lists.

## Runs

- **Renaming and deleting** a run: two small matching bordered buttons (a line-drawn pencil and a line-drawn trash can, 20 px, same size and style) beside the current run's name inside the open "Your runs" menu. Nothing sits beside the run menu in the top bar. Each opens its own window (rename: type a name; delete: the long explanation, with the Delete button appearing only after a two second pause).
- The partner's signal icon (three bars) does not change size on hover.

## Rules (soul link options)

- **Screens remember where you left them**: a screen with tabs or a chosen view stores it with `useRemembered` (`web/src/preview/remember.ts`, kept in the browser, ignored if the saved value no longer exists). The Rules page reopens on the tab you left. Use it for any new screen with tabs.
- **Rules are three tabs** (Linking, Limits, Honor), one kind shown at a time, so the whole tab fits on screen. The explanation of the rule being pointed at or focused is in a **static box at the bottom** under the options (fixed height, never moves the rows). A floating explanation next to each rule was tried and the owner rejected it: the page was "terrible"; keep tabs plus the bottom box. Added: "Ignore early deaths" (deaths before either player has more than one non-egg Pokémon do not count, on by default).
- The level cap rule shows a cap from the next unbeaten key trainer.

## Reader and speed

- The live reader script never drives the emulator's frame loop and must not affect the speed-up button (see `reference/02-live-reader.md`).
