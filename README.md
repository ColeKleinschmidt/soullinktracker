# The Nuzlocke Tracker

A Nuzlocke tracker, with a Soul Link mode for two players, for Nintendo DS Pokémon games running in DeSmuME or in the browser. Pokémon Platinum (US English) is supported today; more games and ROM hacks are planned.

It is a website that can be [hosted](#hosting) or run on your own computer.
You sign in with Discord and create or join a two-player run. Each player sees
their own party and PC, and their partner's, and can link Pokémon in pairs. It
does not yet enforce soul link rules.

```
DeSmuME + soullink_reader.lua -> snapshot.json in the tracker folder
  -> your browser (React) -> server (FastAPI) <-> MongoDB
```

The Lua script only reads memory. It never changes the game or your save.

## Running the server

You need Python 3.9 or newer, [Node.js](https://nodejs.org/) 22.12 or newer, and
desktop **Chrome or Edge**.

1. Install once, from the repository folder:

   ```
   py -m venv .venv
   .venv\Scripts\python -m pip install -r tracker/requirements.txt
   cd web
   npm install
   npm run build
   cd ..
   ```

   Run `npm run build` again whenever the web app changes.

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

## Playing

1. Sign in, then create a run and send your partner its invite link, or open the link your partner sent you.
2. Click **Download tracker folder** and extract the zip. It holds the Lua script
   and instructions; players do not need this repository.
3. Drag the extracted folder onto the page, or click **Choose folder**.
4. In DeSmuME, load your Platinum save, choose
   **Tools > Lua Scripting > New Lua Script Window** and run
   `soullink_reader.lua` from that folder. If DeSmuME says `lua51.dll` is missing,
   extract
   [DeSmuME's lua.7z](https://github.com/TASEmulators/desmume/blob/master/desmume/src/frontend/windows/lua/lua.7z)
   and copy `lua51.dll` and `lua5.1.dll` for your build (`x64` or `win32`) next
   to the DeSmuME program.
5. Keep the tab open while you play. A checklist shows what is still needed.

On later visits the page reconnects by itself if the browser still allows it.
Otherwise click **Reconnect**. Choosing **Allow on every visit**, if your browser
offers it, avoids that click.

The script writes about every second of real time, whatever the game speed (it re-reads the PC only when your party changes or every third write, so this stays light).
The browser uploads only when the game data changes. Sprites are loaded from
[PokeAPI's sprite repository](https://github.com/PokeAPI/sprites).
Party Pokémon, open details and linked pairs in both parties are animated, using
the Black and White animations. PC cards animate while pointed at. Nothing moves
if your device is set to reduce motion. Held items show as small icons; TMs share
one icon and HMs another.

## Links

- A link pairs one of your Pokémon with one of your partner's. It follows each
  Pokémon when it moves, evolves, levels up or is renamed.
- A link is suggested when you each have exactly one unlinked Pokémon met in the
  same area. Nothing is linked until someone clicks **Link**. Eggs and hatched
  eggs are never suggested.
- Any two unlinked Pokémon can be linked by hand, from the **Links** view or from
  a Pokémon's details.
- Either partner can link or unlink. A Pokémon can only be in one link.
- A link with a Pokémon that isn't in the save being played is kept and shown as
  such. Links are also kept if a partner leaves and comes back, unless those
  Pokémon are linked to someone else in the meantime. Deleting a run deletes its
  links.

## Hosting

Run locally, the server only listens on your own computer. The
[Dockerfile](Dockerfile) builds the React app and starts the server with
`--hosted`, which serves the public site. These steps are for
[Render](https://render.com/) and MongoDB Atlas.

1. In Render, create a **Web Service** from this repository. Pick the branch to
   deploy and set the language to **Docker**. There is no build or start command
   to enter.
2. Add these environment variables in Render. Never commit their values.

   | Name | Value |
   |---|---|
   | `MONGODB_URI` | Connection string for a user with only `readWrite` on `soullink` |
   | `DISCORD_CLIENT_ID` | From the Discord application |
   | `DISCORD_CLIENT_SECRET` | From the Discord application |
   | `PUBLIC_URL` | The address players use, such as `https://thenuzlocketracker.com` |
   | `ALIAS_HOSTS` | Optional: the site's other or older host names, separated by commas (`thesoullinktracker.com`). A request to one of them is sent on (308) to the same path at `PUBLIC_URL`, and nothing else is served there |

   Anyone with a Discord account can sign in. `MONGODB_DB` is optional. Render
   sets `PORT` itself.
3. Set the health check path to `/healthz`.
4. In Atlas **Network Access**, allow the outbound IP addresses Render lists for
   the service.
5. In the Discord application, add the redirect
   `PUBLIC_URL` followed by `/auth/discord/callback`.
6. Add the domain under the service's custom domains and create the DNS records
   Render shows.

The site answers only to the host name in `PUBLIC_URL`; other names, including
the `onrender.com` one, get "Invalid host header". To try it before the domain
is ready, set `PUBLIC_URL` to the `onrender.com` address and add its redirect in
Discord. Run a single instance, since the server keeps live state in memory. On
Render's free plan the service sleeps after 15 minutes without traffic, so the
next visit is slow.

## Accounts and runs

- Only the Discord ID, name and picture are read. Discord's access token is not
  stored. Sign-ins last 30 days. Only a hash of each session token is saved.
- A run holds two players, and each player can be in up to three runs at once
  (`MAX_RUNS` in `tracker/accounts.py`). Every request says which run it is about
  (`?run=`, or the key an upload sends), and the server only honours a run the
  player is in; changing or removing a run must name it.
- A run's invite is a link (`/?join=CODE`) that asks the player before joining; the
  code works too. It is shown until the run is full. When someone leaves, the code
  changes. If you are the only player, leaving deletes the run.
- The database used to refuse a second run with a unique index on `runs.members`.
  The site drops it when it starts if its login may; otherwise run
  `tools/drop_run_index.py` once with the tools login.
- Each player can only upload their own game. Partners in a run can see each
  other's trainer name and ID and everything shown about their Pokémon, including
  IVs and EVs. Access ends as soon as either leaves. The server works out whose
  game is whose from the sign-in session.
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
  known details. Run locally, it also records the slot's raw bytes in
  `runtime/unreadable.jsonl`.
- Names using characters outside the English set show as `�`.

## Development

```
.venv\Scripts\python -m unittest discover -s tests
cd web
npm test
```

The web app is React and TypeScript, built with Vite and styled with Tailwind, in
[web/](web/). The server serves the build in `web/dist`. While working on it,
`npm run dev` rebuilds on every change; reload the page to see it.

To preview with demo data, run `.venv\Scripts\python tools/fake_snapshot.py
--watch`, start the server with `--memory` in a second terminal, sign in, create
a run, then connect the `runtime/demo` folder.

`py tools/build_data.py` rebuilds `tracker/data/gen4.json` from
[PokeAPI](https://github.com/PokeAPI/pokeapi). Memory layout and encryption were
checked against [pokeplatinum](https://github.com/pret/pokeplatinum) and
[PKHeX](https://github.com/kwsch/PKHeX). The base pointer comes from
[Bulbapedia](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_data_structure_(Generation_IV))
and community Lua scripts.

## Licence

The Nuzlocke Tracker is free software under the GNU General Public License, version 2 or (at your option) any later version: see [LICENSE](LICENSE). [NOTICE](NOTICE)
lists what the licence does not cover (Pokémon and the games' artwork, and text taken from Bulbapedia) and the work of others that is used here (DeSmuME, the
WebAssembly port, Link Cable's JIT patch, PokeAPI).
