# Installable app and a helper that does not need the browser: the options and a plan

Written for the owner, to decide what to build, and for the sessions that build it. It starts from [SETUP_FLOW.md](SETUP_FLOW.md) (which already ranked four options and proved that a program outside DeSmuME can read the game: `tools/direct_read_test.py`) and widens it to what the owner now wants: every way to get a player's game to the site that still fits the app, with room for **the partner's player model inside your game** and **a run of several players**, and an onboarding that is clear for each way. What is **checked** and what is only **reasoned** or **to verify** is marked.

## Status (as built, 2026-12-10)

The name is **The Nuzlocke Tracker** (the owner, 2026-12-28) and the logo is the solid blue and orange rings on the dark tile (see the logo entry in `11-ui-conventions.md`); the helper uses the same icon (`tools/helper/assets/`, made by `tools/make_icons.py`).

**Built and tested with a made-up emulator** (phase 1, the server and the reading; nothing pushed, nothing live):

- **Server** (`tracker/`): pairing codes (`POST /api/helper/code` from the signed-in page, `POST /api/helper/pair` from the helper), a long-lived token per helper (only its hash is kept), `Authorization: Bearer` accepted by `/api/snapshot`, `/api/position`, `/api/heartbeat` in place of the cookie and the page's headers (and by nothing else), `GET /api/helper/me`, the list and removal of helpers (`/api/helper/devices`, `/api/helper/revoke`), at most five helpers a player, a helper tied to one run and ended the moment the player leaves or deletes it, codes single-use for ten minutes, and a limit on guessing codes (10 a minute from one place, 60 overall).
- **Two senders**: while a helper has sent in the last 30 seconds (`HELPER_QUIET_SECONDS`), a browser page still sending for the same player is told `{"helper": true}` and changes nothing, so the two never trade snapshots (each would hash the game its own way and ask the other for a resend). `/api/state` says who is reading in `via` (`"helper"` or `"page"`), and the connection messages name the helper when it is the one.
- **Helper** (`tools/helper/`, Windows, read-only): `reader.py` makes the Lua script's snapshot and position line (same keys and states) from the table `tools/data/reader_platinum.json`, which a test checks against `lua/soullink_reader.lua`; every read is taken twice and used only if both agree, the save's address is checked at the start and the end, the PC is read in full every third snapshot or when the party changes; it finds the emulator's memory once, keeps it, and searches again (with a wait that grows to 10 s) only when a read fails. `uplink.py` is `lib/sync.ts` and `lib/position.ts` in Python. `app.py` is the loop (wakes four times a second, snapshot each second, position twice a second and only when it changed or every 4 s) and its plain-words status. It runs below normal priority and sleeps between passes. Commands: `python -m tools.helper pair | run | check | compare | forget`.
- **Tray program** (`tools/helper/tray.py`, `windows.py`, `launch.py`): double-click it, type the code once (a small dialog), and it sits in the tray with its status in the tooltip and menu (Open the Nuzlocke Tracker, Pause reading, Start with Windows, Pair again, Quit); a second copy tells you the first is running. `tools/helper/build.py` makes the **installer**, `runtime/helper-build/dist/SoulLinkHelperSetup.exe` (22 MB; built 2026-12-11): the program as a PyInstaller *folder* (no console, the logo as its icon, about 73 MB in 1,161 files because Python, Tk and Pillow come with it) wrapped by Inno Setup 6 from `tools/helper/installer.iss`. It installs for the current Windows user only (no administrator window) into `%LOCALAPPDATA%\Programs\Soul Link Helper`, adds a Start menu entry, an uninstaller and, if the player leaves the box ticked, "Start with Windows" (the same Run-key value the tray menu writes); setup waits for a running helper to be closed (`AppMutex`), and uninstalling removes the program, the Run value and the saved pairing (`%APPDATA%\SoulLinkTracker\helper.json`). Why not the single file: PyInstaller's one-file program unpacks about 30 MB into a new temp folder at every start, which antivirus programs scan again each time (3.5 s per start against 1.4 s here, and Avast "scans for a while"), and its bootloader is a common false-positive trigger; the folder is scanned once, where it was installed. Tested 2026-12-11 with a silent install into a scratch folder, an upgrade over it, the startup box, `check` from the installed program (exit 0 against the real DeSmuME) and a silent uninstall that left nothing behind. `--portable` also builds the old single file, `--console` a copy that prints, for checking a build. It is not signed: the build prints the installer's SHA-256.
- **The screens** (built 2026-12-10, in Settings, the Run page; `web/src/site/ConnectHelper.tsx`): *Connect your game* is helper-first, three steps that tick themselves (download, pair with a code that counts down and works once, open your game; their words come from the site's own status, so "Waiting for the helper", "The helper can't read your game. Is DeSmuME open with your game loaded?" and "Lost contact with the helper. Is it running?" show as they happen), then one line and the list of paired helpers with Remove and Pair another computer. The script and folder way is under *Another way* (and, when it is the one working, the helper is under *Use the helper instead*). Each player in the run has a line saying how their game is read ("Connected through the helper"). The folder banner is not shown while the helper reads the game. The site sends the download's address from `HELPER_URL`, an optional `HELPER_VERSION`, and the hash read from the small `.sha256` file beside the release (or `HELPER_SHA256` if set) (`GET /api/helper/download`; `/download/SoulLinkHelperSetup.exe` redirects to it). In the design preview the same screen runs on stand-ins (`tools/preview_server.py`: `/preview-api/helper/...` and `POST /preview-api/simulate/helper` with `{"pair": true}`, `{"reading": true}` or `{"reset": true}` to move through the states).
- **Tests**: `tests/test_helper.py` (39 tests, with `tests/helper_fakes.py`: torn reads, a save that moves, two copies of the game code, a closed and reopened emulator, the table against the Lua) and, in `tests/test_tracker.py`, the pairing and token tests and one test that pairs, reads a made-up game, uploads, and shows it to the other player.

**Checked on the owner's real DeSmuME (2026-12-10)**: `check` found the game's memory in about 1.3 s, read the loaded save (trainer, then one Pokémon after the starter was chosen) and the live position as the player moved, with nothing written. It also showed what the plan could not know: the emulator's process holds the game code in several places (4 to 33 were seen, more as its memory grew), and only one is the live game. Unrelated memory passed the first test (both ends of the 4 MB block readable), so a place now counts only if the **whole** block is readable, and when more than one place holds a game with a save (an old savestate or rewind copy) the one whose memory changes is used. The built program, tried from the command line, behaved the same and Avast (the active antivirus on that machine; Defender is switched off there) said nothing.

**Not done**, in the order to do them:

1. **The comparison with the Lua script, and the speed-up key.** With the Lua script running in the same game, `python -m tools.helper compare --lua lua/snapshot.json` compares every key of the snapshot and the position with the script's (expected: identical but the sequence; best on a save that has Pokémon in the party and the PC). Then hold the speed-up key with the helper running and watch the frame rate.
2. **Pointing it at a server.** For development, a local server on the mock database (`soullink_mock`), never the live site with the owner's account. `pair` takes `--server`.
3. **The program on other machines.** Built and started here (the tray loop runs without error); not seen on screen by a person yet (the menu, the pairing dialog), not tried with Windows Defender or SmartScreen (expect the "unknown publisher" warning until it is signed), and 30 MB is big for what it does.
4. **Publishing the helper**, so the Download button has something to point to: build it (`python tools/helper/build.py`; every build is different bytes, so a different hash, even from unchanged code), attach **both** `SoulLinkHelperSetup.exe` (the installer) and the small `SoulLinkHelperSetup.exe.sha256` the build writes beside it to a GitHub release (a 22 MB file does not belong in the repository), and set `HELPER_URL` (the https address of the installer) where the site runs; `HELPER_VERSION` is optional text. The site reads the hash from the small file next to `HELPER_URL` (`tracker/helper_hash.py`: it fetches only that file, never the exe, remembers it 10 minutes, keeps the last good one if GitHub is unreachable), so there is no hash to copy by hand and none to go stale. A `HELPER_SHA256` set on the host is used instead if present; it comes from a different place than the release, so it also catches a tampered release (the file beside the exe cannot). Until `HELPER_URL` is set the screen says the helper is not published yet and points to the script. After signing the exe (below) run `python tools/helper/build.py --hash-only` to write the hash again, because signing changes the file. The owner's step: the release and the setting.
5. **Signing the helper**, so Windows stops saying "unknown publisher" (see below).
6. Phase 2 onward, as below.

### Signing the helper (how; the owner's step, it needs an identity and money or an open repository)

A signature says who published the file and that it has not been changed since; Windows SmartScreen and antivirus programs trust a signed file more, and the "unknown publisher" warning in the Download step's text goes. It is needed before anything that writes into the emulator ships (phase 0, item 3). It does not make the warning vanish on the first day by itself: SmartScreen also counts how many people have run the file, so a new signer can still see a warning for the first downloads. Three ways, checked 2026-12-11 (prices and rules change: read the vendor's page before paying):

1. **Azure Artifact Signing** (Microsoft's service, once called Trusted Signing). No token to buy or lose: Microsoft holds the key and signs on request (with `signtool` and Microsoft's plug-in, or a GitHub Action). Priced by the month on the Azure pricing page. Public-trust signing for an *individual* is open to people in the **United States or Canada** only (organizations: also the EU, UK, Australia, Japan and a few more); the Azure billing account must be of type *Individual* with the legal name and address on it matching the government ID, and identity validation is done in the Azure portal and takes 1 to 30 business days. Forum posts say individual onboarding was paused at times: check the portal first. Sources: <https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart>, <https://azure.microsoft.com/en-us/pricing/details/artifact-signing/>.
2. **A certificate from a certificate authority** (SSL.com, Sectigo, DigiCert and others). Since June 2023 the key must live on a hardware token or in a cloud signing service, never as a file on the disk, so the vendor ships a USB token (signing needs it plugged in and its PIN) or offers cloud signing (SSL.com's eSigner). Certificates last about 15 months at most, so it is renewed yearly. Cost is a few hundred dollars a year. OV (company or person checked) builds SmartScreen's trust slowly; EV costs more and starts with more trust.
3. **SignPath Foundation**, free, for open-source projects: the project needs an OSI-approved licence, a public repository, builds run automatically from it (a GitHub Action would build the exe), two-step sign-in for everyone with a role, and the publisher shown is "SignPath Foundation". The repository would have to be public with a licence: an owner decision.

Whichever is chosen, the steps are the same: build, sign, check, write the hash again, publish. With a certificate in the Windows store or on the token and `signtool` (from the Windows SDK): `signtool sign /fd SHA256 /td SHA256 /tr <the vendor's timestamp address> /a runtime\helper-build\dist\SoulLinkHelperSetup.exe`, then `signtool verify /pa /v` on it, then `python tools/helper/build.py --hash-only`, then attach the installer and the `.sha256` to the release. The timestamp (`/tr`) matters: without it the signature stops being valid when the certificate runs out. Azure's service signs with the same `signtool` through its plug-in (`/dlib` and `/dmdf` metadata file, from its quickstart). Two files should be signed: the installer, which is what SmartScreen judges when it is downloaded, and the program inside it (`dist\SoulLinkHelper\SoulLinkHelper.exe`), which antivirus programs look at once installed. The program must be signed *before* the installer is made, and `build.py` makes both in one go, so signing the installer alone is what the commands above do today; a `--sign` option (sign the program, make the installer, sign that, write the hash) is the next step once there is a certificate to call. The console and portable builds are for checking and are never published.

**Before it is deployed:** the server, the page's worker and the page ship together with this (the worker and the server both changed for the position trail already). The limit on guessing pairing codes is "per place", and `client_source` takes the place from the last address in `X-Forwarded-For`; if the host (Render) puts more than one proxy in front, that last address may be a shared one and the limit would count the whole site as one place. Check by logging the header once on a deploy that is not the live site, rather than from the host's documentation. Until the owner deploys, `pair` against thenuzlocketracker.com finds nothing; `check` and `compare` need no site.

**Changed from the plan above while building** (from review): the position stays at **two a second**, not four, because the page's playback (`SAMPLE_MS` 500, the 12-step trail over 4 s on the server) is tuned to it; the helper's own packages (`pystray`, Pillow, PyInstaller) are in `tools/helper/requirements.txt`, not the server's `requirements.txt` (which the Dockerfile installs); the helper is always tried first against a local server on the mock database.

## Direction change (owner, 2026-12-11): the browser emulator is to be the final solution

If a web-only emulator is possible, the owner wants it to be *the* way to play, and does not mind how far along the helper is. The spike ([RESEARCH_SPEEDUP_AND_LINKCABLE.md](RESEARCH_SPEEDUP_AND_LINKCABLE.md), section 3) says it is: the page reads the emulator's RAM directly, ~29x real time, no install, Mac and Linux too. So the helper (built, tested, unpublished) is **parked, not deleted**: it stays in `tools/helper/` as the fallback for anyone with their own DeSmuME, and nothing more is spent on publishing or signing it until the browser route's open questions are answered (a populated save to compare readings, the emulator in a Worker, the GPL question, whether to build the core ourselves or self-host Link Cable's published one). **Built the same day: the Play page** (`web/src/emulator/`; the owner's own core, `emulator/`, with Link Cable's published JIT patch kept as published and credited): the game in the DeSmuME-mode column with sound, keyboard, gamepad, touch, DeSmuME's speeds and saves kept in the browser, followed by the tracker with the same snapshots as the helper (checked byte for byte; the server calls this sender `emulator`). What is left is in TODO.md. The plan below is the helper plan.

## Decided by the owner (2026-12-10), and what it changes

- **No Lua script for the player.** Loading a script in DeSmuME every time and giving a folder permission is too technical and too annoying. So the target is **option D** (a helper that reads the game from outside), and the Lua path stays only as a fallback for an emulator or version the helper cannot read. **Option C (a helper that still needs the Lua) is dropped as a goal** (it is kept in the table to show what it would have bought).
- **The partner is to be seen in the game, ideally something you can meet, not only an overlay.** An overlay is the fallback if the game cannot be made to show another player safely. See "The partner in your own game" below, which is now a main track and no longer a side spike.
- **Windows only for the helper: yes. Signing the helper: yes** (before anything that writes into the emulator ships; reading alone can go out unsigned with a published hash). **Runs of more than two players: yes.**
- **The web app stays exactly the interface it is** ("I like our current UI setup with the web app a lot"): the helper is a quiet tray program and an uplink; every screen, every setting and every message stays in the site (see "The web app stays the interface").
- **A PWA** (below) was not known to the owner: it is optional polish and no longer a step on the way, because with no folder to allow there is nothing left for it to keep.

### What a PWA is, in plain words

A *progressive web app* is an ordinary website that Chrome or Edge will install like a program: it gets its own window with no address bar, an icon on the desktop or in the Start menu, and opens by double-click. It is still the same site (nothing is downloaded but a small file that says what to call it and which picture to use), it updates itself when the site does, and it cannot read your files or your game any better than the site can. Its one useful trick for this project was keeping the folder permission, which is gone once the Lua and the folder are. It is an hour or two of work (a manifest, two icons, an Install button) and can be done at any time for looks.

## The web app stays the interface

The helper replaces the Lua script and the folder; it does **not** replace or duplicate any screen. The site, the endpoints and the data it receives stay as they are, so nothing that exists has to be redrawn.

| Stays exactly as it is | Changes a little | Is new, and still in the site | The helper never does |
| --- | --- | --- | --- |
| Every screen (Party, PC, Pokémon, Items, Moves, Map, Trainers, Team Builder, Journal) and the look in [ART_DIRECTION.md](ART_DIRECTION.md) | The *Connect* row of the Run page and the guided screen (the helper path replaces the folder path) | A "how is each player connected" chip on the Run page (helper, script, or not connected) and its plain-words state | Show a window of its own beyond the tray icon and a status line |
| The uploads: `POST /api/snapshot`, `/api/position`, `/api/heartbeat`, with the same bodies and headers (the helper sends what the Lua sends: `lib/sync.ts`, `lib/position.ts`) | The Reconnect banner (it no longer has a folder to reconnect: it says "helper not running") | Settings, "Your helper": the pairing code, the list of paired computers with *revoke*, the switch "show my partners in my game" | Keep settings: it asks the site over its token and obeys (the switch above, the helper's version) |
| The partner's marker, `partnerFeed`, `PartnerMarker`, `partnerPlayback.ts`, the find buttons and the "is here" row | Settings ("Reconnect your game folder" goes) | A partner switcher in the top bar when a run has more than two players (below) | Decide who the partners are, or what a link is: the server does |
| Links, fallen pairs, rules, journal, the simulator (`tools/simulate_partner.py` keeps working as the stand-in for a helper) | | | Upload anything but the player's own game |

What this means for the work: the server gains only an authentication path (the device token) beside the cookie, and the page gains small pieces in places that already exist. Nothing in `web/src/preview/` that draws the game changes for the helper itself. The in-game partner (phases 3 and 4) is also switched on and off from Settings; the helper only follows.

## What any solution must do (the use-case)

1. Read each player's party, PC, flags and position from their running game, **without ever lagging it** (the owner's rule: nothing polls near every frame; the Lua reader uses `emu.registerafter`; an outside reader only reads, so the emulator, and its speed-up key, cannot notice it).
2. Send it to the site under the player's own account, without the player re-doing a step every visit.
3. Show the partner: party, PC, and live position on the map (built: `partnerFeed`, `PartnerMarker`).
4. Work for every supported DS game and hack (a per-game table of offsets, as `lua/soullink_reader.lua` and `tracker/platinum.py` have now).
5. Setup a new player finishes alone in minutes, with each step saying what to do and ticking itself.
6. Leave room for two later wants: the partner **seen in your own game**, and **more than two players** in a run.

## How it works today (the baseline)

Lua script in DeSmuME writes `snapshot.json` (1 a second) and `position.json` (2 a second) into a folder; the page's background worker (`web/src/worker/sync.worker.ts`) reads the folder through the browser's File System Access API and posts to `/api/snapshot`, `/api/position`, `/api/heartbeat`. Pain: five setup steps, the folder permission is asked again each visit, the browser tab must stay open, Chrome or Edge only.

## Every option

| # | Option | What the player does | Removes | In-game partner model | More than two players | Effort | Main risk |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | **Today**, with the guided screen finished | Download zip, run Lua in DeSmuME, choose folder (Chrome: "allow on every visit") | nothing new | Lua can write memory (see below) | server work only | done | permission nags; tab must stay open |
| B | **PWA**: the site installs as an app | A, plus "Install" once | the browser chrome; an installed window is expected to keep the folder permission (Chrome 122+; **verify**) | as A | as A | 1 to 2 days | does not remove the folder or the Lua |
| C | **Uplink helper**: a small tray program that watches the folder and uploads, Lua kept | Download one file, run it, enter a 6-letter code once | the browser, the folder permission, the open tab | as A | as A | 3 to 5 days | a second program to sign and update; still needs the Lua |
| D | **Memory helper**: a tray program that reads DeSmuME from outside, no Lua, no folder | Download one file, run it, enter the code once | the Lua, the folder, the browser | **yes** (can also write, or draw an overlay) | as A | 1 to 2 weeks | finding the game's memory in each emulator version; antivirus; signing |
| E | **Another emulator with a scripting API** (BizHawk: its Lua has memory read and write and `comm.http*` calls, so the script posts to the site itself; **verify** that it does for the NDS cores and how stable they are) | Install BizHawk instead of DeSmuME, load a script | the browser, the folder, any helper | **yes** (memory writes from Lua) | as A | spike of 2 to 3 days, then 1 week | players must change emulator; saves and settings move; Windows-centred |
| F | **Desktop shell** (Tauri or Electron) = the site plus option C or D inside one installer | One installer | PWA, helper and site as three things | as D | as A | option C or D, plus 3 to 5 days | size, updates, signing; a second way to ship the site |
| G | **The emulator in the browser** (DeSmuME or melonDS as WebAssembly, as Link Cable does) | Open the site, drop their own ROM | everything | **easiest** (the page owns the emulator: draws the partner on its own frame) | as A | weeks; a project of its own | ROM and save handling, speed control, licences (GPL source), performance |

**Given the owner's decisions:** A and E keep or replace a script the player has to load, B only polishes, C still needs the Lua, so **D is the path**; F and G are the long-term shapes of D (one installer) and of "no install at all".

Notes that decide things:

- **C and D share the same server half.** Both need a **device token**: the page shows a 6-letter code, the helper sends it once and gets a long-lived token tied to the player's account and run; every upload then carries the token instead of a browser cookie. Build that once (phase 1).
- **D shares the decoder with the server** (`tracker/platinum.py`), so a Python helper (PyInstaller) reuses it as it is and uploads the snapshot as the Lua does today (same wire format, so the server's snapshot code does not change). A Rust or Go rewrite is only for size and antivirus trouble, later.
- **The memory offsets** live in two places now (`lua/soullink_reader.lua`, `tools/direct_read_test.py`). Before D, make one table (a JSON file per game under `tools/data/`) that the Lua is generated from and the helper reads, so a new game (the add-game skill) is added once.
- **Outside readers** find the game by scanning the emulator process for the DS's main-memory image and checking the game code (`CPUE`), at every start; that is how the proof works, and it must be tried on each DeSmuME version players use (and melonDS, if wanted).

### The partner in your own game (a main track)

What is wanted, in steps of how much the game is changed. Every step needs the partner's position (built) and the helper (D); the first two need it to write to the emulator's memory, not only read (a second permission, and the thing antivirus programs dislike most: sign the helper before shipping this).

| Level | What the player sees | How | What must be proved first |
| --- | --- | --- | --- |
| 1. **Visible** | The partner's character stands where the partner is, in your game, walking about, in the partner's own model (`PLAYER_M` or `PLAYER_F`, from their gender, which we have) | A **decoy object**: one spare slot of the map's object table is written with the partner's tile and sprite 2 to 4 times a second (the layout is named in the decompilation, `pret/pokeplatinum`: its `MapObject` struct; **verify**). A static object does not move on its own, so nothing is written per frame. When the player changes map the table is rebuilt: the helper notices (the map number it already reads) and writes the decoy again, only when the partner is on the same map | (a) a free slot exists on every map; (b) the object is drawn and the game does not remove it; (c) **saving with the decoy on the map writes nothing of it to the save** (test on a copy of a save, compare the files); (d) the player cannot walk through it, or can, and either is acceptable; (e) no crash on map change, battle, menu, or with the speed-up key held |
| 2. **Meet them** | Walk up, face them and press A: a panel (a Windows pop-up of ours, not the game's text box) shows the partner's party, what they carry and lets you start a trade or a link | The helper reads your position, facing and the A button (the DS key state is in main memory; **verify** where) and sees that you are beside the decoy and facing it | the key state and facing are readable and reliable; the pop-up does not steal the emulator's focus |
| 3. **Meet them in the game's own words** | The game's own text box says a line, and offers a choice | Give the decoy a script the game already has whose text reads a string buffer, and fill the buffer (**verify** that such a script and buffer exist and that writing a buffer is safe); anything beyond that means running our own code in the game | the safest line of text that can be made from the game's own scripts; if there is none, level 3 is a **ROM patch**: the helper makes a patched **copy** of the player's ROM once (an `xdelta` file we ship), with a real NPC and a script that reads a mailbox the helper fills. That is weeks of work per game, gives total control (even a battle or a trade), and breaks "any game or hack unmodified", so it is the last resort |
| 0. **Overlay** (fallback) | A picture of the partner on top of the emulator window at the right spot | A click-through window; needs the camera and screen position and a tile-to-pixel map (Platinum's overworld is a 3D camera) | the mapping on three maps; frame time unchanged |

Order: prove level 1 on a copy of a save before anything else is built on it; do level 2 next (it is almost all on our side of the line and gives the "interactable" part without changing the game further); level 3 only if the owner wants the game's own text. If level 1 cannot be made safe, level 0 is what is left.

### More than two players (wanted: yes) — **dropped 2026-12-11: the owner says a run has up to 2 players**

*Kept below for reference only; nothing in it is planned, and `MAX_PLAYERS = 2` stays.*

The code is deeply two-player: `MAX_PLAYERS = 2` and the join checks in `tracker/accounts.py`; `Player.partner_key` (one other player) used by `links.py`, `runview.py` and the partner routes in `server.py`; a link is `{mine, theirs}`; the page's `Owner = "mine" | "theirs"` (`web/src/preview/data.ts`) runs through the store, the Party screen, the Linker, the Journal and the Team Builder. Changing all of that at once would redraw the UI the owner likes, so the plan keeps **the page two-sided and lets the player choose the other side**:

1. **One "other player" at a time.** In a run of three or more, the page shows *you* and *one chosen partner*, exactly as now; a **partner switcher** in the top bar (their avatars, one click) chooses which. Every screen, link and the map's partner marker follow the choice. A run of two has no switcher and looks as it does today.
2. **The server learns many players.** `members` is already a list. Raise `MAX_PLAYERS` (proposed **4**: the number of spare object slots and screens that stay readable), turn `partner_key` into `partners` (a list) plus a `chosen partner` that every request names (`?partner=`, as `?run=` already is), and keep `partner_key` as "the chosen one" so the routes that use it need little change. `/api/partner/position` and `/api/partner/state` take the choice; `/api/run` also lists *every* player with their status and, for the map, their position.
3. **The map shows everyone.** `partnerFeed` becomes one feed per player (a map keyed by player); the marker is drawn for each in a colour of their own, with the head icon (already per gender) and a ring colour; the panel row names each who is in the place. The switcher only decides whose party and links the other screens show.
4. **What a link means with three or more** is the owner's rule, with a proposed default: **a link is a group**, one Pokémon from each player in the run, caught in the same place; if one faints the group falls (the usual soul-link rule extended). The alternative is **pairwise links** (each pair of players has their own links, so a Pokémon may be in two). Groups are the true multi-player soul link but need the Party screen to show the others' Pokémon in a row; pairwise needs no new screen but is not what the rule means. **Proposed: build pairwise first (the UI stays as it is), group links as a second step once the owner has played a three-player run with it.** The links collection gets a `members` list in place of `mine`/`theirs` either way, with a migration (old links are a group of two).
5. **In the game:** each partner on your map is one decoy object (one slot each), so a run of four needs three spare slots on every map; the proof of free slots in phase 3 must check three, not one.
6. **Joining:** the invite link and code are unchanged; a run that is not full keeps showing its invite; "who has joined and whether their game is connected" (the TODO) is one row per player on the Run page.

Order inside phase 5: server (players list, chosen partner, tests with made-up players: three of them), then the switcher and the per-player feed, then pairwise links, then groups if wanted.

## Recommendation

1. **Build D, the memory helper, as the main thing**: no Lua, no folder, no browser tab: the player signs in, downloads one file, runs it, enters a 6-letter code once. It reuses what is proven (`tools/direct_read_test.py`) and the server's own decoder.
2. **Pairing and the uploads first** (the device token): it is the same for the helper and for anything later, and it is where the onboarding changes.
3. **Prove the partner in the game** (level 1, on a copy of a save) as soon as the helper reads reliably: it decides whether "players in the game" is a feature or a wish, and it needs the same helper.
4. **Keep the Lua as a fallback** only, behind "Another way", for emulators or versions the helper does not know.
5. **The PWA, E (BizHawk), F, G and more than two players** are later and independent. G and F are the long-term shapes.

## The plan

Each phase ends with a check the owner can do by eye; no step touches the live database (`publish_map.py`, `update_trainers.py --database soullink` stay the owner's), and nothing is pushed until the owner says.

### Phase 0: decisions (the owner): all answered, 2026-12-10

1. No Lua for the player: **no Lua**. The partner in the game, interactable, overlay only as the fallback: **yes**.
2. Windows only for the helper: **yes**; the Lua stays the fallback for the rest.
3. Code signing: **yes**, before anything that writes into the emulator ships (reading from outside is tolerated by most antivirus programs; writing is what they flag). Phases 1 and 2 may go out unsigned and read-only with a published hash.
4. More than two players: **yes** (proposed limit 4; links pairwise first, then groups: see above). **Reversed 2026-12-11: up to 2 players per run.**
5. Helper language: **Python and PyInstaller** first (it reuses the server's decoder).
6. The web app stays the interface, as it is: **yes** (section above).

### Phase 1: pairing and a helper that reads the game from outside (D, read-only). Server and reading built; see Status

Server (`tracker/`):
- A pairing table `pairings` (code, player, run, expires, token hash). `POST /api/helper/code` (the signed-in page asks for a 6-letter code, valid 10 minutes), `POST /api/helper/pair` (the helper sends the code, gets a long-lived token), `Authorization: Bearer` accepted by `/api/snapshot`, `/api/position` and `/api/heartbeat` in place of the cookie for that one player; tokens listed and revoked in Settings; the same size and rate limits as today; tests with made-up players, as the existing ones.
Helper (`tools/helper/`, new, Windows):
- Finds DeSmuME's process, scans it for the DS main-memory image and checks the game code, as `tools/direct_read_test.py` does (read-only, DeSmuME never knows), reads the same fields the Lua reads and uploads the same JSON (so the server's snapshot code does not change), position four times a second as `lib/position.ts` does now, with the age. Tray icon and a status line ("Found Platinum, save loaded", "Partner is on Route 203"); starts with Windows if asked; a version check against the site.
Onboarding: the *Connect* row becomes **Download the helper**, then the code, then "Waiting for the helper…"; no DeSmuME steps, no folder. The Lua kit moves under "Another way".
Check: helper running, no browser tab, no Lua: a second account sees the first's party and marker; kill the helper: the marker leaves in 10 seconds; DeSmuME's speed-up key and frame rate unchanged.

### Phase 2: make the helper dependable

- One offsets table per game (`tools/data/reader_<game>.json`), read by the helper and by the Lua generator (`tracker/kit.py`), so a new game (the add-game skill) is added once.
- The DeSmuME versions players actually use, tried one by one (the scan result is cached per version; an unknown one says "use the script instead" and shows the Lua path); melonDS as a spike (a second set of offsets in the same table).
- A soak test: helper and Lua on one game for an hour, compared (`direct_read_test.py --lua` does it); a game left running overnight; a save state loaded; a game reset.
- Auto-update of the helper; a published hash; a plain error for each failure (see the table below).

### Phase 3: the partner in the game, level 1 (visible)

A proof before a feature, on a **copy of a save**, with the owner's go or no-go at the end:
1. From the decompilation, the object table's layout and the player model's sprite numbers (`tools/data/object_event_sprites_platinum.json` already has `PLAYER_M` and `PLAYER_F`).
2. A script that writes one static object (a spare slot) at a chosen tile of the player's current map, 2 to 4 times a second, and removes it on map change; run it from the helper in a test mode.
3. The tests in the level 1 row above: a free slot on every map, the object stays and is drawn, a save with it on the map is byte-for-byte the same as without, no crash on map change, battle, menu, fast-forward.
4. If they pass: the helper draws the partner whenever they are on your map (the position and the gender are already on the page's feed), with a switch in Settings to turn it off; sign the helper (phase 0, item 3). If they do not: the overlay (level 0) is built instead.
Check: two real players, same map: each sees the other's character walk; save, quit, reload: the saves are clean.

### Phase 4: meet them (levels 2 and 3)

- Level 2: the helper reads your facing and the A button and shows a pop-up when you press A beside the partner (their party, what they carry, a button to start a trade or a link on the site); the pop-up must not take focus from the emulator.
- Level 3 is a research note first: can an existing script's text read a buffer we fill; if not, what a patched copy of the ROM would take for one game. The owner decides.

### Phase 5: several players

As in "More than two players" above: server (players list, chosen partner, three made-up players in the tests), the partner switcher and a feed per player, pairwise links, then group links if the owner wants them. Check: a three-player mock run (`tools/seed_mock_run.py` gets a third player) shows two partner markers moving (`tools/simulate_partner.py` gets `--player`), the switcher changes whose party the Party screen shows, and a two-player run looks as it does today.

### Any time, independent

- **PWA polish** (manifest, two icons, an Install button): an hour or two.
- **Spikes:** E (BizHawk: `comm.httpPost` in the NDS cores, memory writes from its Lua) and G (a WebAssembly emulator); each a short note in `docs/`.

## Onboarding for each way (the words the screen says)

The one screen has three rows and the middle one changes by method. Each state names what is wrong in plain words (as the owner asked for before), and the method is chosen for the player, with "Another way" for the rest.

| Method | The *Connect* row says | Ticks when | If it fails it says |
| --- | --- | --- | --- |
| Fallback only: Lua and folder (A, B) | "1 Download the kit. 2 Choose its folder. 3 In DeSmuME: Tools, Lua Scripting, open `soullink_reader.lua`, Run." One picture each. | the first snapshot arrives | "The folder isn't allowed: choose it again" / "DeSmuME isn't running the script" / "No save loaded" |
| **The way (D, memory helper)** | "Download the helper and run it. Your code is **ABC-123**. Open DeSmuME and load your game." then "Waiting for the helper…" | the helper pairs, reports the game found and a save loaded | "The helper isn't running" / "Code expired: get a new one" / "I can't find DeSmuME: is it open?" / "Wrong game: this is Diamond" / "This DeSmuME is not one I know: use the script" |
| E (BizHawk) | "Open BizHawk, load your game, load this script." | the first post arrives | as D |
| G (in the browser) | "Drop your game file here." | the game starts and a save is loaded | "That isn't a Platinum file" |
| Any | the third row: "Waiting for NAME" until their game connects, then "NAME is connected", and a copy-the-invite link while they have not joined | | |

Also: the Run page shows, for each player, *how* they are connected (script, helper, browser) and whether their game is being read, so one player can tell the other what to fix.

## Skills and docs to update as each phase lands

- `add-game` reference 02 (the live reader): the offsets table and the helper; 09 (web app): the install and pairing; 10 (verify and ship): the helper checks.
- [SETUP_FLOW.md](SETUP_FLOW.md): mark the options that are built; [docs/CLAUDE_SETUP.md](CLAUDE_SETUP.md) if tools or hooks change.
- `tools/browser_check/` scenarios: the guided screen with each method's states, using made-up players (`tools/simulate_partner.py` already moves one).
