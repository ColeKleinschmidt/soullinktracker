# The Nuzlocke Tracker

A Nintendo DS Pokémon Nuzlocke tracker with a soul link mode for two players: a Lua reader in DeSmuME, a FastAPI server (`tracker/`), and a React + Vite + Tailwind 4 site (`web/`). Hosted at thenuzlocketracker.com (Render + MongoDB Atlas). Only Platinum (game code `CPUE`) works so far, but the app is one hub for all DS games and hacks: never write "Platinum only" into the interface, see `docs/ADDING_A_GAME.md`.

## Before working on...

- **The website's look:** read `docs/ART_DIRECTION.md` (the direction), then `.claude/skills/add-game/reference/11-ui-conventions.md` (the owner's individual decisions). Record new owner decisions in that file and in `TODO.md`.
- **The game player (the game running in the page, the final way to play):** `emulator/README.md` (the core, how it is built, its licence) and `web/src/emulator/` (the panel, the worker, the reader; `docs/RESEARCH_SPEEDUP_AND_LINKCABLE.md` section 3 has the findings behind it).
- **Playing together in the game (seeing, meeting, trading, battling; a run has up to 2 players):** the `add-multiplayer` skill (how every piece is built, the owner's decisions, how to do it for another game); `tools/two_player/` runs the real site locally with a second player, Jeff, to try it (`node tools/two_player/rig.mjs up`, README there); `docs/MULTIPLAYER_PLAN.md` has the history (battling only if asked).
- **A new game or hack:** the `add-game` and `add-rom-hack` skills.
- **How a player's game reaches the site (the helper that replaces the Lua script):** `docs/HELPER_AND_INSTALL_PLAN.md` (read its Status first) and `tools/helper/`.
- **Finding data in a ROM or its RAM:** the `find-rom-data` skill.
- **What a map square is, or the ground (trees, rock, snow, sea) looks wrong:** the `map-terrain` skill and `docs/terrain-report.md` (every square, with its reason).
- **Map and trainer data:** `docs/MAP_EDITOR.md`; the live site can show an older map than the preview (see "When the site's map looks different").

## Rules

- **Live database writes belong to the owner.** Claude works on the mock database (`soullink_mock`) and hands the owner the live command (`update_trainers.py ... --database soullink`, `publish_map.py --with-edits`, `drop_run_index.py`). A hook asks before any of them.
- **Always push finished work, without asking** (the owner, 2026-12-13: "stop asking yes push it, just always push it"): commit, push the branch, fast-forward `main`, push `main`, return to the branch (on this machine git needs `-c http.sslBackend=schannel` to push). A push to `main` deploys the site on Render. Never push anything with a secret in it, and never write to the live database (below).
- **Commits carry no name or email of the owner** (the owner, 2026-12-27: "remove my name too"): this repository's git config has `user.name` "Soul Link Tracker" and `user.email` "noreply@thesoullinktracker.com"; check `git config user.email` before a commit, never use the global one, and never write the owner's name, GitHub login, email or computer's paths into a file, a commit message or a pull request (the repository's own address is the one place the login is).
- **The tracker must not cause lag in the game** it sits beside: nothing polls near every frame; the Lua reader only uses `emu.registerafter` and never drives the frame loop.
- **No routine test or browser runs after a change** unless asked (a browser check of a reported problem is fine).

## Running things (Windows)

- Python: `.venv/Scripts/python -X utf8 ...` (the bare `python` is not the project's).
- Web: `cd web && npx tsc --noEmit -p .` to type-check; `npx vite --port 5180` and `tools/preview_server.py` for the preview (`tools/simulate_partner.py` moves a made-up partner in it); Python tests: `.venv/Scripts/python -X utf8 -m unittest tests.test_tracker tests.test_simulate_partner tests.test_helper tests.test_rooms`; web tests: `cd web && npx vitest run --pool=vmThreads`.
- A screen recording the owner sends (a glitch that moves, jitters or flickers): `node tools/video_frames.mjs <file | --latest> [--fps --from --to --crop --scale --single]` turns it into contact sheets of frames with their times, for the Read tool (nothing to install; the header of the file says how).
- Files use CRLF; keep each file's line endings when patching.
