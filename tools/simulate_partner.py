#!/usr/bin/env python3
"""Plays a made-up partner in the design preview: walks them along a tour of places, in and out of buildings, so the partner's marker glides over the map.

    .venv/Scripts/python -X utf8 tools/simulate_partner.py                       the default tour (Jubilife City, its Pokémon Center, Route 218)
    .venv/Scripts/python -X utf8 tools/simulate_partner.py --tour "Route 204; Oreburgh City:Pokémon Center 1F; Route 207" --speed 8 --loop
    .venv/Scripts/python -X utf8 tools/simulate_partner.py --list                the places and rooms a tour can name
    .venv/Scripts/python -X utf8 tools/simulate_partner.py --jitter 600          each position sent up to 0.6 s late, in a queue, saying how late (a bad connection)
    .venv/Scripts/python -X utf8 tools/simulate_partner.py --stop                clears the partner's position (also done when this ends)

Start tools/preview_server.py and the preview first (vite on :5180). The page asks for the partner's position twice a second (`usePartnerPosition`) and the run
about every five, so a partner who starts walking is noticed within five seconds, and the marker, the "Find" button, the "is here" row of the place's panel and a
room's own map all follow them.

What this is for: seeing the partner's side of the map without a second player: the glide, a door into a room and out again, the panel changing place, the find
buttons, with nothing to install and no second account. What it does not test: the Lua reader that writes the position, DeSmuME, the page that forwards it, sign-in,
or `TrackerService.location()` and its status rules (a game that is not being read leaves no marker), which only a real second player or a second browser profile and a
second emulator can. The position goes to the preview server's memory only (never a database) and is gone about ten seconds after this stops, like a real one.

A tour is places separated by semicolons: "Route 204" is the place's marker on the overworld, "Oreburgh City:Pokémon Center 1F" is a room of that place, reached through
the doors of its building (and left by the same doors). Names are matched without capitals or marks. The partner walks as a player does, along the longer way and then the other (one turn),
through walls and water: it is a marker to look at, not a game. A tile is `x, z` in the game's own numbers (the pack's tile plus its `origin` outdoors; the room's own tile inside), a map is the
game's map number, and the map follows the ground under the partner (each place has its own), which is what the panel's "is here" row goes by.
"""

from __future__ import annotations

import argparse
import bisect
import difflib
import json
import random
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, replace
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

GAME = "platinum"
DATABASE = "soullink_mock"
SERVER = "http://127.0.0.1:8790"
NORTH, SOUTH, WEST, EAST = 0, 1, 2, 3
# Where a tour goes when none is given: out in Jubilife, into its Pokémon Center and out, then west onto Route 218.
DEFAULT_TOUR = "Jubilife City; Jubilife City:Pokémon Center 1F; Jubilife City; Route 218"


def squash(text: str) -> str:
    """A name without capitals, marks or anything but letters and digits (Pokémon Center 1F is "pokemoncenter1f")."""
    plain = unicodedata.normalize("NFKD", text.replace("’", "'")).encode("ascii", "ignore").decode()
    return "".join(ch for ch in plain.lower() if ch.isalnum())


class UnknownPlace(ValueError):
    """A name in a tour that no place or room has; the message says what it could have been."""


@dataclass(frozen=True)
class Step:
    """One position the partner is in, how long they stay in it (seconds), and what to say when they get there (or nothing)."""
    map: int
    x: int
    z: int
    facing: int
    seconds: float
    note: str = ""

    def position(self) -> dict:
        return {"map": self.map, "x": self.x, "z": self.z, "facing": self.facing}


def walk(start: tuple[int, int], end: tuple[int, int]) -> list[tuple[int, int]]:
    """The tiles from `start` (left out) to `end`, a step at a time as a player walks them in the game: all the way along the longer way, then the other, one turn at
    most. (A staircase of single steps would look steadier on paper but is not how anyone walks, and sampled twice a second its steps come out long and short in turn,
    which a marker cannot play back evenly.)"""
    (x, y), (x1, y1) = start, end
    across, down = x1 - x, y1 - y
    step_x, step_y = (across > 0) - (across < 0), (down > 0) - (down < 0)
    tiles: list[tuple[int, int]] = []
    for along in ("x", "y") if abs(across) >= abs(down) else ("y", "x"):
        for _ in range(abs(across) if along == "x" else abs(down)):
            x, y = (x + step_x, y) if along == "x" else (x, y + step_y)
            tiles.append((x, y))
    return tiles


def facing_of(before: tuple[int, int], after: tuple[int, int]) -> int:
    """The way a step from one tile to the next faces (y grows to the south, as the game's z does)."""
    if after[0] != before[0]:
        return EAST if after[0] > before[0] else WEST
    return SOUTH if after[1] > before[1] else NORTH


class Course:
    """A map pack read the way the tour needs it: places by name, the map number of the ground under a tile, rooms and the doors between them."""

    def __init__(self, pack: dict) -> None:
        self.pack = pack
        self.origin = tuple(pack.get("origin") or (0, 0))
        self.square = pack["square"]
        self.areas = {one["id"]: one for one in pack["areas"]}
        self.rooms = {one["id"]: one for one in pack.get("submaps", [])}
        # Each place's first overworld map (the game gives a place several), and every map number that is outdoors.
        self.overworld: dict[int, int] = {}
        self.outside: set[int] = set()
        for number, entry in enumerate(pack.get("maps") or []):
            if entry and entry[1] == 1:
                self.overworld.setdefault(entry[0], number)
                self.outside.add(number)
        self.ground = {tuple(square): one["id"] for one in pack["areas"] for square in one.get("squares", [])}

    # --- names ---------------------------------------------------------------------

    def place(self, name: str) -> dict:
        want = squash(name)
        found = [one for one in self.areas.values() if one.get("at") and squash(one["name"]) == want]
        found = found or [one for one in self.areas.values() if one.get("at") and squash(one["name"]).startswith(want)]
        if len(found) == 1:
            return found[0]
        if found:
            raise UnknownPlace(f"'{name}' could be {', '.join(sorted(one['name'] for one in found))}: say which.")
        close = difflib.get_close_matches(name, [one["name"] for one in self.areas.values() if one.get("at")], n=5, cutoff=0.5)
        raise UnknownPlace(f"No place called '{name}'" + (f"; did you mean {', '.join(close)}?" if close else "."))

    def room(self, area: dict, name: str) -> dict:
        want = squash(name)
        rooms = [one for one in self.rooms.values() if one["area"] == area["id"] and one.get("name")]
        found = [one for one in rooms if squash(one["name"]) == want] or [one for one in rooms if squash(one["name"]).startswith(want)]
        if not found:
            names = sorted({one["name"] for one in rooms})
            raise UnknownPlace(f"{area['name']} has no room called '{name}'" + (f": it has {', '.join(names)}." if names else " (no rooms)."))
        return min(found, key=lambda one: one["id"])

    # --- the ground ----------------------------------------------------------------

    def map_at(self, tile: tuple[int, int], last: int) -> int:
        """The overworld map number of the place the tile is in; where it is in none (sea, filler), the last one the partner was in."""
        area = self.ground.get((tile[0] // self.square, tile[1] // self.square))
        return self.overworld.get(area, last) if area is not None else last

    def game_tile(self, tile: tuple[int, int]) -> tuple[int, int]:
        return tile[0] + self.origin[0], tile[1] + self.origin[1]

    # --- rooms ---------------------------------------------------------------------

    def way_in(self, area: dict, room: dict) -> list[tuple[int, tuple[int, int], tuple[int, int]]]:
        """The doors from outdoors to the room, fewest first: a list of (room entered, the door's tile in the place before it, the tile arrived on).
        The first one's door is the building's on the overworld. Empty if no building of the place leads there."""
        best: list[tuple[int, tuple[int, int], tuple[int, int]]] = []
        for building in self.pack.get("buildings", []):
            if building["area"] != area["id"]:
                continue
            for door in building["doors"]:
                if door[2] not in self.rooms or len(door) < 5:
                    continue
                queue = [[(door[2], (door[0], door[1]), (door[3], door[4]))]]
                seen = {door[2]}
                while queue:
                    route = queue.pop(0)
                    here = route[-1][0]
                    if here == room["id"]:
                        if not best or len(route) < len(best):
                            best = route
                        break
                    for onward in self.rooms[here]["doors"]:
                        if len(onward) >= 5 and onward[2] in self.rooms and onward[2] not in seen:
                            seen.add(onward[2])
                            queue.append(route + [(onward[2], (onward[0], onward[1]), (onward[3], onward[4]))])
        return best

    def centre(self, room: dict) -> tuple[int, int]:
        box = room.get("box")
        return ((box[0] + box[2]) // 2, (box[1] + box[3]) // 2) if box else (room["w"] * self.square // 2, room["h"] * self.square // 2)


def tour(course: Course, stops: list[str], speed: float = 5.0, hold: float = 4.0) -> list[Step]:
    """The whole tour as steps: the partner appears at the first place, then walks to each next one and stays `hold` seconds; `speed` is tiles a second."""
    each = 1 / speed
    steps: list[Step] = []
    here: tuple[int, int] | None = None  # the partner's tile outdoors
    last_map = 0

    def outdoors(tile: tuple[int, int], facing: int, seconds: float, note: str = "") -> None:
        nonlocal last_map
        last_map = course.map_at(tile, last_map)
        game = course.game_tile(tile)
        steps.append(Step(last_map, game[0], game[1], facing, seconds, note))

    def go_outdoors(target: tuple[int, int], note: str) -> None:
        nonlocal here
        if here is None:
            here = target
            outdoors(target, SOUTH, hold, note)
            return
        path = walk(here, target)
        for index, tile in enumerate(path):
            outdoors(tile, facing_of(here if index == 0 else path[index - 1], tile), each, note if index == 0 else "")
        if path:
            steps[-1] = replace(steps[-1], seconds=hold)
        else:
            outdoors(target, SOUTH, hold, note)
        here = target

    for stop in stops:
        place_name, _, room_name = (part.strip() for part in stop.partition(":"))
        area = course.place(place_name)
        if not room_name:
            go_outdoors(tuple(area["at"]), f"Walking to {area['name']}")
            continue
        room = course.room(area, room_name)
        route = course.way_in(area, room)
        if not route:
            raise UnknownPlace(f"No door of {area['name']} leads to {room['name']}.")
        go_outdoors(route[0][1], f"Walking to {area['name']}'s door to {room['name']}")
        # In: from each room's arrival tile to the door onward, through to the room asked for, and to the middle of it.
        inside: tuple[int, int] = route[0][2]
        steps.append(Step(route[0][0], inside[0], inside[1], NORTH, each, f"Going in: {course.rooms[route[0][0]].get('name', 'a room')}"))
        for index, (room_id, _, arrival) in enumerate(route):
            if index:
                steps.append(Step(room_id, arrival[0], arrival[1], NORTH, each, f"Going on: {course.rooms[room_id].get('name', 'a room')}"))
            target = course.centre(room) if index == len(route) - 1 else route[index + 1][1]
            at = arrival
            for tile in walk(at, target):
                steps.append(Step(room_id, tile[0], tile[1], facing_of(at, tile), each))
                at = tile
        steps[-1] = replace(steps[-1], seconds=hold)
        # Out again, the way they came: to the door that leads back, and onto the tile the door they came through stands on.
        at = course.centre(room)
        for index in range(len(route) - 1, -1, -1):
            room_id = route[index][0]
            back = route[index - 1][0] if index else None
            door = next((d for d in course.rooms[room_id]["doors"] if (d[2] == back if back is not None else d[2] in course.outside)), None)
            leave = (door[0], door[1]) if door else route[index][2]
            for tile in walk(at, leave):
                steps.append(Step(room_id, tile[0], tile[1], facing_of(at, tile), each))
                at = tile
            if back is not None:
                at = route[index][1]
                steps.append(Step(back, at[0], at[1], SOUTH, each))
        here = route[0][1]
        outdoors(here, SOUTH, each, f"Back outside {area['name']}")
    return steps


def timeline(steps: list[Step]) -> tuple[list[float], float]:
    """When each step begins (seconds from the start of the tour), and how long the whole tour takes."""
    starts, at = [], 0.0
    for step in steps:
        starts.append(at)
        at += step.seconds
    return starts, at


def at_time(steps: list[Step], starts: list[float], seconds: float) -> int:
    """The index of the step the partner is in `seconds` after the start."""
    return max(0, min(len(steps) - 1, bisect.bisect_right(starts, seconds) - 1))


# --- talking to the preview server ----------------------------------------------------------------------

def send(server: str, body: dict) -> None:
    request = urllib.request.Request(f"{server}/preview-api/simulate/partner", data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "X-Soul-Link": "1"})
    urllib.request.urlopen(request, timeout=5).read()


def only_this_computer(server: str) -> str:
    """The preview server's address, refused unless it is on this computer: this is a way to move a made-up partner in a design preview, nothing more."""
    host = urllib.parse.urlsplit(server).hostname
    if host not in ("127.0.0.1", "localhost", "::1"):
        raise SystemExit(f"{server} is not on this computer. The simulator only talks to tools/preview_server.py running here.")
    return server.rstrip("/")


def load_pack(database: str) -> dict:
    from tracker.config import setting
    from tracker.storage import MongoStore

    store = MongoStore(setting("MONGODB_URI"), database)
    found = (store.client[database]["map_packs"].find_one({"game": GAME}, sort=[("published", -1)]) or {}).get("pack")
    store.close()
    if not found:
        raise SystemExit(f"'{database}' has no map pack for {GAME}.")
    return found


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--tour", default=DEFAULT_TOUR, help='places separated by ";", a room as "Place:Room" (default: %(default)s)')
    parser.add_argument("--speed", type=float, default=5.0, help="tiles a second (the game walks 4, a bicycle goes 8; default %(default)s)")
    parser.add_argument("--hold", type=float, default=4.0, help="seconds to stay at each stop (default %(default)s)")
    parser.add_argument("--rate", type=float, default=2.0, help="positions sent a second, as the reader does (default %(default)s)")
    parser.add_argument("--jitter", type=float, default=0, metavar="MS", help="send each position up to this many milliseconds late (and say how late), the way a slow or bunched "
                        "connection does, to see the marker cope (default: not at all)")
    parser.add_argument("--loop", action="store_true", help="start the tour again when it ends, until Ctrl+C")
    parser.add_argument("--list", action="store_true", help="print the places and rooms a tour can name, and stop")
    parser.add_argument("--stop", action="store_true", help="clear the simulated partner's position, and stop")
    parser.add_argument("--server", default=SERVER, help="the preview server (only on this computer; default %(default)s)")
    parser.add_argument("--database", default=DATABASE, help="the database whose newest map pack is walked (default %(default)s)")
    args = parser.parse_args()
    server = only_this_computer(args.server)
    if args.stop:
        send(server, {"stop": True})
        print("The simulated partner has gone.")
        return
    course = Course(load_pack(args.database))
    if args.list:
        for one in sorted((a for a in course.areas.values() if a.get("at")), key=lambda a: a["name"]):
            rooms = sorted({r["name"] for r in course.rooms.values() if r["area"] == one["id"] and r.get("name")})
            print(f"{one['name']}" + (f"    rooms: {', '.join(rooms)}" if rooms else ""))
        return
    try:
        steps = tour(course, [stop for stop in args.tour.split(";") if stop.strip()], args.speed, args.hold)
    except UnknownPlace as error:
        raise SystemExit(str(error))
    starts, total = timeline(steps)
    print(f"{len(steps)} steps, {total:.0f} seconds a round. Ctrl+C to stop.")
    try:
        while True:
            began, shown = time.monotonic(), -1
            due = began
            while (elapsed := due - began) < total:
                index = at_time(steps, starts, elapsed)
                # Every step passed since the last sample that has something to say says it (a sample can skip a short one).
                for passed in range(shown + 1, index + 1):
                    if steps[passed].note:
                        print(steps[passed].note)
                shown = index
                # The position is the one at the moment it is due; a late send says how long after that it goes (everything it waited for: a delay of its own, and the sends
                # before it), as the page that forwards the game's file does with the file's own time.
                try:
                    if args.jitter:
                        time.sleep(random.uniform(0, args.jitter / 1000))
                    send(server, {**steps[index].position(), **({"age": round(time.monotonic() - due, 3)} if args.jitter else {})})
                except urllib.error.HTTPError as error:
                    raise SystemExit(f"The preview server at {server} refused the position ({error.code}). Is it the newest tools/preview_server.py?")
                except (urllib.error.URLError, TimeoutError) as error:
                    raise SystemExit(f"Can't reach the preview server at {server}: {error}. Start it with tools/preview_server.py.")
                due += 1 / args.rate
                time.sleep(max(0.0, due - time.monotonic()))
            if not args.loop:
                break
    except KeyboardInterrupt:
        pass
    finally:
        try:
            send(server, {"stop": True})
        except (urllib.error.URLError, TimeoutError):
            pass
    print("Done: the simulated partner has gone.")


if __name__ == "__main__":
    main()
