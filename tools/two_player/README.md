# tools/two_player

The real site on your computer with two players, so that playing together (the partner in your game, following Pokémon, meeting, looking at a party, trading) can be tried and checked. You are Ash. **Jeff**, a second player, is a headless browser that plays his own game, walks about near you and answers trades. Everything is in memory and throwaway: nothing touches the live site or its database.

Needs: Chrome, Node 22, the project's Python (`.venv`) with `mongomock` on `PYTHONPATH` (see below), `web/dist` built (`cd web && npm run build`) and your own game file. No game file or save is in the repository.

## Run it

```
export SOULLINK_ROM="<your game file>.nds"
export SOULLINK_TWO_DIR="<an absolute folder for the logs, Jeff's browser and his game>"   # default: soullink-two-player in the temp folder

# 1. Once: make Jeff's game from a saved state of yours standing outdoors (the player's Saves dialog, Export)
node --experimental-strip-types tools/two_player/make_states.mjs <your .slstate> "$SOULLINK_TWO_DIR"

# 2. Start everything (also the way to restart it: the server keeps old code and Jeff's page the old build, so restart after any change)
export SOULLINK_JEFF_STATE="$SOULLINK_TWO_DIR/jeff.slstate"
node tools/two_player/rig.mjs up        # server, Jeff's browser with his game, the wanderer, the trader
node tools/two_player/rig.mjs status
node tools/two_player/rig.mjs down      # stops only what `up` started, by the process ids it wrote down
```

`up` prints the address of the owner's sign-in: open `http://127.0.0.1:8803/e2e/login/1` in your own browser (127.0.0.1, not localhost: the page's Origin is checked), pick your game file, then Saves → import your state → Load (the first time only: the browser keeps the game file and the game's place, so after a page reload or a restart of the server just open the same address again and press **Continue**; it is the same address, so the games kept for it are the same). Jeff is player 2 (`/e2e/login/2` signs a browser in as him).

## The pieces

| File | What it does |
|---|---|
| `rig.mjs` | `up`, `down`, `status` for everything below |
| `server.py` | The real server on 127.0.0.1:8803 serving `web/dist`: in-memory store, made-up Discord, Ash and Jeff already in one run; writes `config.json` (tokens, players' keys, process id) |
| `jeff.mjs` | Jeff's browser (port 9801): `start`, `stop`, `eval <js>`, `key <code> [ms]`, `shot <file>`, `dialogs` |
| `wander.mjs` | Moves Jeff with real key presses, near you, never into a building (`WANDER_VISITS=1` or `visit` lets him go into one); `spots/platinum.json` says where (the town's maps, the doors he keeps out of, the ledge) |
| `trader.mjs` | When you offer a trade, Jeff opens the meet menu, chooses his first Pokémon, offers it, agrees and presses A through the scene |
| `owner_trade.mjs` | You, played by a script: a headless browser as Ash finds Jeff, offers the second Pokémon, agrees, goes through the scene and the evolution, saves a picture of every step (needs `SOULLINK_OWNER_STATE`, from `make_states.mjs`) |
| `battle_check.mjs` | A battle between two real pages, both played by scripts: Ash (a headless browser as player 1) challenges Jeff through the partner's menu, Jeff's menu opens by itself and he accepts, both press A through the game's own battle. `full` plays one out (and tries to load a state in the middle, which must be refused) and checks both games are back on the field; `abort` closes Jeff's page mid-battle and checks Ash's game is put back; `turn` and `turnhost` have the guest (Jeff) or the host (Ash) go round the menus and never choose, and check the turn clock calls the battle off for both after that player's 60 s (code `turn:<battler>`, each page in its own words) and both games are put back; `idle` presses nothing after the start and checks the server calls the battle off for both (after 150 s, 165 s measured, on a ping) and both games are put back; `party` is a diagnosis (Ash opens the party menu in the battle and leaves it with B); `notice` and `noticetrade` check the notice's tab: Jeff's game is busy (its own Start menu is open), Ash challenges him or offers a trade, and Jeff's game draws the tab (pictures `notice-*` and `nt-*`: busy, then free with the key named, then the menu opened on it) instead of opening the menu, once the Start menu is closed, and not over it (a pixel test asserts the tab present and absent); `notice` ends with Jeff declining. It stops Jeff's roaming and trading scripts first; run `rig.mjs up` before, and again between runs (the server keeps what a battle left). Needs `SOULLINK_OWNER_STATE`. Pictures are in the test folder |
| `owner_sound.mjs` | Nobody can listen to the page here, so this records what the speakers are given while the owner opens Jeff's party (a tap on the audio output, the worklet's own health messages, the picture's brightness) and says PASS or FAIL: no silence over 50 ms, no dropped sound, no block short of sound; and how long the picture is black (about 1.2 s). Needs `SOULLINK_OWNER_STATE`; `rig.mjs up` first |
| `make_states.mjs` | Makes `jeff.slstate` (his own trainer, a Kadabra and a boxed Starly with identities nothing of yours shares) and `owner.slstate` (a second party Pokémon) from one state of yours |
| `lib.mjs` | Shared: the test folder, Chrome, a small DevTools client (keys, clicks, files, screenshots) |

## Things to know

- A second player needs a game with its **own** trainer and Pokémon: a copy of yours makes every trade fail ("your game could not take the trade"). `make_states.mjs` does this.
- A person of the town can walk up and speak to Jeff (in Jubilife, the Pokétch campaign woman): the game's message box swallows every click until A is pressed. The trader presses A after a click that opened no menu.
- After a trade run, restart (`rig.mjs up`): the server keeps the trade, and `owner_trade.mjs` signs in as your seat.
- No console windows: the pieces are started detached (otherwise they end with the command that started them) and the server runs under `pythonw`, the project's windowless Python (a detached `python.exe` makes itself a visible console window that stays on your screen).
- Always an absolute folder for browser profiles; every browser here runs `--mute-audio`.
- Jeff's browser is a second game running: it slows what you measure. Stop it (`rig.mjs down`) when timing frames.
- Over a network address (not 127.0.0.1 or https) the page cannot fingerprint the game, so every in-game feature is off; the browser console says so.
- A new game needs its own `spots/<game>.json` (`WANDER_SPOT=<file>`) and its own reader table for `make_states.mjs` (`GAME=<name>` reads `tools/data/reader_<name>.json`): find the doors with the headless lab (`tools/lab/README.md`). The Jubilife numbers in `spots/platinum.json` were found that way.
- The server needs `mongomock` (a stand-in for the database; not a project package): `pip install mongomock --target <a folder>` and set `PYTHONPATH` to that folder. Without it the site has no run pages and shows "Not Found". `SOULLINK_PACK=<map pack file>` gives the site's own map pages data too; the Play page does not need it.
