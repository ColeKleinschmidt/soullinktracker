# Setting up: the easiest path for a new player, and the partner on the map

Written as a proof of concept. What was **checked** and what is only **reasoned** is marked.

## Where setup hurts today

From an invite link to seeing your Pokémon takes: sign in (done well now), download the zip, extract it, choose the folder in the browser, open DeSmuME, open Lua Scripting, browse to the script, run it, and then **reconnect the folder every visit**. Two programs (DeSmuME's Lua window and the browser) have to agree through a file on disk. That file hand-off is the fragile part: it is why there is a folder prompt, a Reconnect banner, and a README with seven steps.

## Options, best first

| # | Option | Player does | Verdict |
| --- | --- | --- | --- |
| 1 | **One small Windows helper** (no Lua, no folder) that reads DeSmuME's memory from outside and sends it to the site | Sign in, download one file, run it once. It finds DeSmuME and the game by itself and stays in the tray. | **Best next step.** `tools/direct_read_test.py` already proves the reading (read-only, DeSmuME never knows it exists, so the speed-up button cannot be affected). It needs only a pairing step and an uploader. Costs: Windows only; an unsigned program triggers SmartScreen ("More info, Run anyway") until it is code-signed; it must find DeSmuME's RAM again after each restart (the test already does). |
| 2 | **Keep Lua, remove the reconnects** | Same as today, but Chrome asks once ("Allow on every visit", Chrome 122+), the Reconnect banner is the first thing on the page, and a guided screen shows each step ticking itself off. | Cheap, mostly done (banner text, button). Still two programs and a folder. |
| 3 | **Play inside the browser** (DeSmuME compiled to WebAssembly, as Link Cable does) | Open the site, drop their own ROM. Nothing to install; the tracker reads the emulator's memory in the same page. | The real "no setup" answer, and it makes the partner marker live and exact. A second large project (emulator hosting, ROM handling, saves, speed control). Link Cable's patched DeSmuME source is published under GPL (see [RESEARCH_SPEEDUP_AND_LINKCABLE.md](RESEARCH_SPEEDUP_AND_LINKCABLE.md)). |
| 4 | Make the page installable (PWA) | Install the site as an app | Helps the permission stay, does not remove a step. Fold into option 2. |

**Recommendation:** do option 2 now (finish the guided screen), build option 1 next, keep option 3 as the long-term idea.

## The flow to build (from an invite to "you're ready")

One screen, three rows, each ticking itself off by watching what the site already receives:

1. **Join**: the invite link opens, Discord signs you in (one click, no approval screen if you've approved before), "Join *Run name*? Yes." *(built)*
2. **Connect your game** (a single big button; the row shows a picture of what to do):
   - With the helper: **Download the helper**, run it. The site shows "Looking for DeSmuME…", then "Found Platinum, save loaded". Pairing: the download is named for the run (or the page shows a 6-letter code the helper asks for once), so no typing in most cases.
   - Without it (today): **Choose the folder**, then the 3 DeSmuME steps as a picture each; "Waiting for the script…" ticks when the first snapshot arrives.
3. **You're ready**: your Pokémon appear, and so does a green "Partner connected" (or "Waiting for *name*") with a nudge to send them the invite link if they haven't joined.

Rules for it (match the owner's taste): one button per step, pictures over words, nothing to remember next time (the site, or the helper, reconnects by itself), and each row says what is wrong in plain words when it isn't ticking ("DeSmuME isn't running", "No save loaded", "Wrong game: this is Diamond").

## The partner on the map (built, and checked against a running game)

The partner is drawn on the map as the game's own head icon of the player they are (Lucas or Dawn, by the gender in their snapshot) in a pulsing pink ring, that **glides** between the samples a second the server has; hovering says where ("Name is at Route 203"). Inside a building or cave it sits on the area's own marker.

**Where the position comes from.** Two things, both read from DeSmuME's memory by the Lua reader:

1. The save's `Location` (map, warp, x, z, facing) at save + 0x1280. The map number is current; x and z are only written when the game leaves the field (a battle, a menu). Sent inside the snapshot, once a second. Kept as the fallback.
2. **The live position, every step**: the player's own map object, found through pointers from the same fixed address the reader already uses: the save pointer at `0x02101D2C` then `+0x1C` the FieldSystem, `+0x3C` the PlayerAvatar, `+0x30` the player's MapObject (x at `+0x64`, z at `+0x6C`, facing at `+0x28`); the map number is the first number of the Location the FieldSystem points to (`+0x1C`). Found with `tools/find_player_position.py` and the decompilation's struct layouts. **Watched for 75 s and 1,475 reads, through walking, running, doors and interior maps, the chain never broke and the objects never moved.** Interior maps give small, room-local numbers; the pack says which maps are outdoors (`pack.maps`) so the website puts those on the area's marker instead.

**How it travels (lightweight on purpose).**

| Step | What | Size and rate |
| --- | --- | --- |
| Reader (Lua) | Reads about 8 numbers twice a second inside its frame callback (a clock comparison on every other frame). Writes `position.json` only when the position changed, or every 4 s when it has not (so "still playing" is known). | 37 bytes, at most 2 a second |
| Worker (browser) | Looks at `position.json`'s modified time every 0.2 s on a loop of its own (`pollPosition`, `lib/position.ts`; the snapshot's loop stays at 0.5 s), and forwards each new position to `POST /api/position` in the order they were written, one request at a time (`PositionQueue`, at most six waiting), with `X-Position-Age`: how many seconds ago the reader wrote the file (from the file's own time, so a late look or a slow request moves nothing). Looking is a file's name and time, in the browser, nothing the emulator is aware of. The snapshot (150 KB) is untouched. | one small request per change |
| Server | Keeps it **in memory only** (`PositionTrail` in `TrackerService`): the last twelve steps of the last four seconds, each at the time the game wrote it (the time of the request less its age), the same position again only renewing it. Never in the database: the saved document is one per player per run, replaced in place, so nothing accumulates, and a position would otherwise rewrite that whole document each time. A position not renewed for 10 s is gone; a closed game leaves no marker. | no database writes |
| Partner's page | `GET /api/partner/position` four times a second, only while the map is shown and the tab visible (`usePartnerPosition`); a few dozen bytes: the position, its `age`, and `recent`, the last few steps `[age, map, x, z, facing]`, so a late answer loses none. The steps are kept outside React (`partnerFeed` in `mapPack.ts`) with the time each was written and the time it was heard, so a step redraws the marker and nothing else. The marker plays them back in a straight line from each to the next at the times they were written (`partnerPlayback.ts`), averaged over the last three and drawn behind by a delay it measures for itself (the worst time the next step took to arrive, with some to spare: about 1.1 s on a quick connection, up to 2.8 s on a slow one; it moves toward that slowly, so the marker slows a little and never jumps); moved by `transform`, so no layout. A jump of more than 24 tiles (a door, a warp) snaps. Reduced motion snaps. | four small requests a second |

**Delay:** about 1 to 2 seconds behind the partner. In the game: nothing measurable, and the speed-up button is not involved. Checked: the reader writes a new position every 0.5 s while moving and recognised every door (maps 48 and 198 in the test run).

**Owner steps to see it on the site:** both players need the newest `soullink_reader.lua`, and the pack needs `maps` and `origin` (`tools/update_trainers.py <ROM> --database soullink`).

**A made-up partner for the preview** (2026-12-10): `tools/simulate_partner.py` walks the mock partner along a tour of places and rooms (`--tour "Route 204; Oreburgh City:Pokémon Center 1F"`, `--list` names them), sending a position twice a second to `tools/preview_server.py`, which keeps it in memory for 10 s like the real server does and answers the page's `GET /preview-api/partner/position` poll (the page asks `apiBase()`, so the live site's `/api/partner/position` is unchanged) and puts it in the run's own reply, which is what makes the page poll at all. It shows the glide, a door into a room and out, the panel changing place, the "is here" row and the find buttons with no second player, and checks that the map number follows the ground (the panel goes by it). It does **not** test the Lua reader, DeSmuME, the page that forwards the position, sign-in, or `TrackerService.location()` (a game that is not being read leaves no marker). `parse_position` in `tracker/service.py` is the one check of a position both the real `/api/position` and the simulator use.

**Not yet:** the speed-up button with the new script (hold the key and compare), and a try with two real players on the site (a second Discord account, a second browser profile and a second DeSmuME with its own folder is enough: no virtual machine). Other regions: the offsets from the save pointer onward are struct layouts, so they should hold, but the base pointer address is US-specific like the rest of the reader.

## Not done, and why

- The helper itself (option 1): **started** (2026-12-10): pairing and token uploads on the server, and a read-only helper in `tools/helper/` (`python -m tools.helper`), tested against a made-up emulator. Still to do: check it on a real game (`check`, `compare`), the tray icon, a double-clickable program, signing. See the Status in [HELPER_AND_INSTALL_PLAN.md](HELPER_AND_INSTALL_PLAN.md).
- The guided screen (step 2 above): a design, not built.
- Hold the speed-up key with the new reader and compare, and try it with two real players.
