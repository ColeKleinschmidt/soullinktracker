"""The helper's command line.

    python -m tools.helper                                                                the tray program (what double-clicking SoulLinkHelper.exe does)
    python -m tools.helper pair --server https://thesoullinktracker.com --code ABC234    pair once, with the code the site shows
    python -m tools.helper run                                                            read the game and send it (leave it running)
    python -m tools.helper check                                                          read the game once and show what it sees (sends nothing)
    python -m tools.helper compare --lua lua/snapshot.json                                compare with what the Lua script wrote, key by key
    python -m tools.helper forget                                                         remove what this helper saved

Windows only. It looks at DeSmuME's memory, never changes it, and never needs the Lua script or a folder.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from . import __version__, config
from .app import Helper
from .memory import Emulator, lower_own_priority
from .reader import Reader
from .uplink import PositionSender, Sync, Unpaired, Uplink, UplinkError, pair


def open_reader() -> Reader | None:
    emulator = Emulator()
    name = emulator.name
    if not name:
        print("DeSmuME is not running.")
        return None
    print(f"Found {name}; reading it, never changing it.")
    reader = Reader(emulator)
    started = time.perf_counter()
    if not reader.attach(force=True):
        print(f"No game found in it ({time.perf_counter() - started:.1f}s search). Is a supported game loaded?")
        return None
    print(f"Found the game's memory in {time.perf_counter() - started:.2f}s ({len(reader.candidates)} place(s)).")
    return reader


def command_pair(args) -> int:
    try:
        result = pair(args.server, args.code, args.name)
    except (UplinkError, ValueError) as error:
        print(f"Could not pair: {error}")
        return 1
    path = config.save({"server": args.server.rstrip("/"), "token": result["token"], "player": result["player"], "run": result["run"]})
    print(f"Paired as {result['player']} in the run \"{result['run']}\". Saved in {path}. Now run: python -m tools.helper run")
    return 0


def command_run(args) -> int:
    settings = config.load()
    if not settings:
        print("This helper is not paired yet. Get a code on the site, then: python -m tools.helper pair --server <site> --code <code>")
        return 1
    server = args.server or settings["server"]
    uplink = Uplink(server, settings["token"])
    try:
        who = uplink.me()
    except Unpaired:
        print("The site no longer knows this helper (removed in Settings, or you left the run). Pair it again.")
        return 2
    except UplinkError as error:
        print(f"Starting anyway; the site says: {error}")
        who = {}
    if who:
        print(f"Helper {__version__} for {who['player']} in \"{who['run']}\"" + (f", with {who['partner']}." if who.get("partner") else "."))
    lower_own_priority()
    reader = Reader(Emulator())
    positions = PositionSender(uplink)
    positions.start()
    helper = Helper(reader, Sync(uplink), positions)
    try:
        helper.run(say=lambda line: print(time.strftime("%H:%M:%S"), line, flush=True))
    except KeyboardInterrupt:
        print("Stopped.")
    except Unpaired:
        print("The site no longer knows this helper. Pair it again.")
        return 2
    finally:
        positions.stop()
    return 0


def command_check(_args) -> int:
    reader = open_reader()
    if not reader:
        return 1
    reading = reader.snapshot()
    print(f"State: {reading.state} (game {reading.game_code})")
    if reading.text and reading.state == "ok":
        from tracker import platinum

        state = platinum.parse_snapshot(reading.text)
        party = [slot for slot in state.slots if slot.area == "party"]
        print(f"Trainer {state.trainer.name!r} ({state.trainer.trainer_id}): {len(party)} in the party, {len(state.slots) - len(party)} in the PC, "
              f"{len(state.unreadable)} unreadable.")
        print("Bag: " + (f"{len(state.bag)} kinds of item, {sum(state.bag.values())} in all." if state.bag is not None else "not readable (no bag in the reading, or its bytes are not a bag)."))
    print("Position:", reader.position() or "not available (no save loaded, or between maps)")
    return 0


def command_compare(args) -> int:
    """Waits for the Lua script to write snapshot.json, reads the game at once, and compares every key."""
    reader = open_reader()
    if not reader:
        return 1
    lua_file = Path(args.lua)
    position_file = lua_file.with_name("position.json")
    seen, snapshots, positions = None, [], []
    deadline = time.monotonic() + args.samples * 6 + 10
    while len(snapshots) < args.samples and time.monotonic() < deadline:
        try:
            modified = lua_file.stat().st_mtime
            if modified == seen or time.time() - modified > 5:
                time.sleep(0.02)
                continue
            lua = json.loads(lua_file.read_text())
        except (OSError, ValueError):
            time.sleep(0.02)
            continue
        seen = modified
        reading = reader.snapshot()
        if reading.text is None or lua.get("state") != "ok" or reading.state != "ok":
            snapshots.append(None)
            continue
        mine = json.loads(reading.text)
        snapshots.append(sorted(key for key in set(lua) | set(mine) if key != "sequence" and lua.get(key) != mine.get(key)))
        try:
            theirs = json.loads(position_file.read_text())
            now = reader.position()
            positions.append(None if now is None else json.loads(now) == theirs)
        except (OSError, ValueError):
            pass
    usable = [one for one in snapshots if one is not None]
    print(f"Snapshots compared: {len(usable)} of {len(snapshots)}; identical in every key: {sum(not one for one in usable)}")
    counts: dict[str, int] = {}
    for one in usable:
        for key in one:
            counts[key] = counts.get(key, 0) + 1
    for key, count in sorted(counts.items()):
        print(f"  '{key}' differed in {count}")
    known = [one for one in positions if one is not None]
    if known:
        print(f"Positions compared: {len(known)}; same as the script's file: {sum(known)} (a difference of one step is normal: the file is up to half a second old)")
    return 0 if usable and all(not one for one in usable) else 1


def command_forget(_args) -> int:
    print("Removed." if config.forget() else "Nothing was saved.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m tools.helper", description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command")
    pairing = commands.add_parser("pair", help="pair this helper with your account using the code the site shows")
    pairing.add_argument("--server", default=config.DEFAULT_SERVER, help="the site's address")
    pairing.add_argument("--code", required=True)
    pairing.add_argument("--name", default="This computer", help="what the site calls this helper in Settings")
    pairing.set_defaults(handler=command_pair)
    running = commands.add_parser("run", help="read the game and send it to the site")
    running.add_argument("--server", help="use this address instead of the saved one")
    running.set_defaults(handler=command_run)
    commands.add_parser("check", help="read the game once and show what it sees").set_defaults(handler=command_check)
    comparing = commands.add_parser("compare", help="compare with what the Lua script wrote")
    comparing.add_argument("--lua", required=True, type=Path, help="the snapshot.json the Lua script writes")
    comparing.add_argument("--samples", type=int, default=10)
    comparing.set_defaults(handler=command_compare)
    commands.add_parser("forget", help="remove what this helper saved").set_defaults(handler=command_forget)
    args = parser.parse_args()
    if args.command is None:
        # Double-clicked (or run with nothing after it): the tray program.
        from .tray import start_tray

        return start_tray()
    return args.handler(args)


if __name__ == "__main__":
    sys.exit(main())
