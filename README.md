# Soul Link Tracker

A soul link tracker for **Pokémon Platinum (US English)** running in DeSmuME.

This is the start of the hosted website, **run on your own computer for now**.
You sign in with Discord and create or join a two-player run. Each player sees
their own party and PC. It does not yet have a partner view, links or soul link
rules.

```
DeSmuME + lua/platinum_reader.lua -> runtime/snapshot.json
  -> your browser -> server (FastAPI) <-> MongoDB
```

The Lua script only reads memory. It never changes the game or your save.

## Setup

You need Python 3.9 or newer and desktop **Chrome or Edge**.

1. Install once, from the repository folder:

   ```
   py -m venv .venv
   .venv\Scripts\python -m pip install -r tracker/requirements.txt
   ```

2. Put your connection string in a `.env` file in the repository folder. Git
   ignores this file. Use a database user that only has `readWrite` on the
   `soullink` database. To use another database name, also set `MONGODB_DB`.

   ```
   MONGODB_URI=mongodb+srv://USER:PASSWORD@your-cluster.mongodb.net/
   ```

3. Create an application in the
   [Discord Developer Portal](https://discord.com/developers/applications). Under
   **OAuth2**, add the redirect
   `http://127.0.0.1:8777/auth/discord/callback`, then add the app's keys to
   `.env`. No bot is needed.

   ```
   DISCORD_CLIENT_ID=your_client_id
   DISCORD_CLIENT_SECRET=your_client_secret
   ```

4. Start the server with `.venv\Scripts\python -m tracker`. Your browser opens
   <http://127.0.0.1:8777/>. If that is not Chrome or Edge, open the address in
   one of them. Add `--memory` to try it without a database.
5. Sign in, then create a run, or join your partner's with their invite code.
6. Start DeSmuME, load your Platinum save, then choose
   **Tools > Lua Scripting > New Lua Script Window** and run
   `lua/platinum_reader.lua`. If DeSmuME says `lua51.dll` is missing, extract
   [DeSmuME's lua.7z](https://github.com/TASEmulators/desmume/blob/master/desmume/src/frontend/windows/lua/lua.7z)
   and copy `lua51.dll` and `lua5.1.dll` for your build (`x64` or `win32`) next
   to the DeSmuME program.
7. On the dashboard, click **Choose game folder** and pick the repository's
   `runtime` folder. Keep the tab open while you play.

The script writes about every 3 seconds of real time, whatever the game speed.
The browser uploads only when the game data changes. Sprites are loaded from
[PokeAPI's sprite repository](https://github.com/PokeAPI/sprites).

**It is not ready to be hosted.** The server only listens on your own computer.
Do not expose it to a network or deploy it yet.

## Accounts and runs

- Only the Discord ID, name and picture are read. Discord's access token is not
  stored. Sign-ins last 30 days. Only a hash of each session token is saved.
- A run holds two players, and each player is in one run at a time.
- The invite code is shown until the run is full. When someone leaves, the code
  changes. If you are the only player, leaving deletes the run.
- Each player can only read and upload their own game. The server works out whose
  it is from the sign-in session.
- Tracked Pokémon belong to your place in a run, so a new run starts empty. Data
  tracked before sign-in existed is left in the database but no longer shown.
- To test both players on one computer, use two Discord accounts in separate
  browser profiles.

## Checking it against your game

- [ ] The status shows your trainer name and ID.
- [ ] Species, nickname, level and HP match every party member.
- [ ] "Met" areas and levels match each summary screen.
- [ ] Gender, nature, ability, held item and moves match.
- [ ] IVs and EVs look right. The game hides these, so compare them with a save
      editor such as PKHeX. EVs should also rise after battles.
- [ ] Reordering the party updates the order.
- [ ] Depositing, withdrawing and moving between boxes updates correctly,
      with no duplicates.
- [ ] Boxed levels match the game.
- [ ] It still works after saving, resetting and changing areas.
- [ ] The game does not stutter noticeably. If it does, raise
      `SECONDS_BETWEEN_SNAPSHOTS` in the Lua script.
- [ ] Updates keep arriving during a long session with the tab hidden.
- [ ] After restarting the server, and again after restarting the browser, your
      Pokémon are still shown and updates resume.

## How it behaves

- HP and level may not change until a battle ends, since the game keeps a
  separate copy during battle.
- A Pokémon that was seen before but is no longer in the party or PC is listed
  under **Not found** once it has been gone for 10 seconds while the game is
  running. This can mean released, traded or lost to a reset. It is not counted
  as a death.
- Each player's save file in a run is one document in the `saves` collection.
  Delete it to start fresh, then restart the server.
- If the database cannot be reached, the page says so and keeps retrying with
  the newest data. Changes in between are not recorded.
- The Day Care is not read, so Pokémon left there show as Not found.
- If a slot cannot be decoded, the dashboard says why, keeps that Pokémon's last
  known details and records the slot's raw bytes in `runtime/unreadable.jsonl`.
- Names using characters outside the English set show as `�`.

## Development

```
.venv\Scripts\python -m unittest discover -s tests
node --test tests/sync.test.js
node --test browser_test/stats.test.js
```

To preview with demo data, run `.venv\Scripts\python tools/fake_snapshot.py
--watch`, start the server with `--memory` in a second terminal, sign in, create
a run, then choose the `runtime/demo` folder. [browser_test/](browser_test/README.md) is a separate page
that measures background file reading.

`py tools/build_data.py` rebuilds `tracker/data/gen4.json` from
[PokeAPI](https://github.com/PokeAPI/pokeapi). Memory layout and encryption were
checked against [pokeplatinum](https://github.com/pret/pokeplatinum) and
[PKHeX](https://github.com/kwsch/PKHeX). The base pointer comes from
[Bulbapedia](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_data_structure_(Generation_IV))
and community Lua scripts.

## Older prototype

`team_export.lua`, `game_selector.lua`, `launch_tracker.py`, `soul_link.py` and
`requirements.txt` are the earlier prototype. The new tracker does not use them.
