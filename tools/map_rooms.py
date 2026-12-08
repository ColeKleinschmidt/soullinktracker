"""The rooms of a Pokémon DS game's map: the caves, towers and buildings that are not on the overworld.

Every map of the game that is not on the overworld has a map matrix of its own (a few squares of 32 tiles), which the map pack builder
draws with the same renderer as the overworld. This module is everything about those maps except the drawing:

  * `Warps`: the doors of each map, read from its event file, and where each leads. A door names the map it opens into and which of that
    map's doors you arrive at, so the tile you step out on is known too (`arrival`).
  * `room_names`: the label of each room ("1F", "B1F", "Mart", "Pokémon Center 2F"), from the names the game's own source gives its maps
    (tools/data/map_header_names_<game>.txt, fetched by tools/fetch_map_header_names.py).
  * `group_buildings` and `building_name`: which rooms make one building (a Pokémon Center's floors, a cave, a gym's rooms) and what it is called.
  * `Interiors`: a room's matrix, how far its ground is drawn up its picture, and its record in the map pack.

The one shape a door has, everywhere in the pack (a room's doors, a place's entrances), is a row `[x, y, map, ax, ay]`: the tile it stands
on, the map it opens into and the tile you arrive at there (both only when that map is a room; a door out to the overworld is `[x, y, map]`).
Tiles of a room are drawn tiles (see `Interiors.point`), so a page can put a pin on the picture at the number it is given.
"""

from __future__ import annotations

import re
import struct
import unicodedata
from pathlib import Path
from typing import Callable, NamedTuple

DATA = Path(__file__).parent / "data"
SQUARE = 32  # tiles along each side of one square of a matrix

# How the words of the game's map names read in a label. Anything else is written with a capital letter first.
WORDS = {"POKECENTER": "Pokémon Center", "POKEMON": "Pokémon", "TV": "TV", "HQ": "HQ", "DP": "DP", "AND": "and", "TO": "to", "OF": "of",
         "THE": "the", "POKETCH": "Pokétch", "CO": "Co.", "TG": "T.G.", "DEADEND": "Dead End", "WIFI": "Wi-Fi", "MAIDS": "Maid's", "ROTOMS": "Rotom's"}
# Words that name whose room or house it is: the game's names leave the apostrophe out (GRANDMA_WILMA_HOUSE), so a label reads "Grandma Wilma's House".
OWNERS = {"AARON", "BERTHA", "FLINT", "LUCIAN", "CHAMPION", "LEADER", "WILMA", "ELDRITCH", "MAN", "PLAYER", "RIVAL", "COUNTERPART", "GIRATINA"}
OWNED = {"ROOM", "HOUSE"}
# Whole labels that read badly word by word (a stage while a contest is on, the corridor of the multi battles).
PHRASES = {"STAGE NO CONTEST": "Stage (No Contest)", "STAGE ONGOING CONTEST": "Stage (Contest Under Way)", "CORRIDOR MULTI": "Multi Battle Corridor"}
FLOOR = re.compile(r"^B?\d+F$")
# A floor at the end of a label ("Pokémon Center 1F"): left off the name of the building the floors make.
FLOOR_TAIL = re.compile(r"\s+B?\d+F$")
# Tiles in a block of the grid of ground heights a room carries (`Interiors.rise_grid`).
RISE_BLOCK = 4
# Words that stay in a label even where every room of a place has them ("Room 1", "Room 2", not "1", "2").
KEPT = {"ROOM", "ROOMS", "HOUSE", "AREA", "GATE"}
# Names the game gives maps it never uses, or that it never finished.
LEFTOVER = ("UNUSED_", "UNKNOWN_")


class Warp(NamedTuple):
    """A door of a map: the tile it stands on, the map it opens into, and the number of that map's door that you arrive at."""
    x: int
    z: int
    to: int
    anchor: int


class Warps:
    """The doors of every map of the game, read from its event files."""

    def __init__(self, events: list[bytes], headers: list[tuple], map_count: int) -> None:
        self._events, self._headers, self._count = events, headers, map_count
        self._cache: dict[int, list[Warp]] = {}

    def of(self, index: int) -> list[Warp]:
        """Every door of map `index`, in the game's order (a door's number is its place in this list)."""
        if index not in self._cache:
            blob = self._events[self._headers[index][9]]
            at = 0
            for size in (20, 32):  # signs and people come first
                at += 4 + struct.unpack_from("<I", blob, at)[0] * size
            count = struct.unpack_from("<I", blob, at)[0]
            self._cache[index] = [Warp(*struct.unpack_from("<HHHH", blob, at + 4 + 12 * i)) for i in range(count)]
        return self._cache[index]

    def exits(self, index: int) -> list[Warp]:
        """The doors of map `index` that lead to a map of the game."""
        return [warp for warp in self.of(index) if warp.to < self._count]

    def arrival(self, warp: Warp) -> tuple[int, int] | None:
        """The tile of the map `warp` opens into where you stand after it: that map's door the warp names."""
        there = self.of(warp.to)
        return (there[warp.anchor].x, there[warp.anchor].z) if warp.anchor < len(there) else None


def tidy_place(name: str) -> str:
    """A place's name as it is written for a person: the game's text (and the data built from it) has some names in capitals before an 's ("ROTOM's Room"),
    which read as shouting; a word of capitals (not an abbreviation: those have dots or no 's) before 's is written with a capital first."""
    return re.sub(r"\b([A-Z])([A-Z]{2,})(?='s\b)", lambda found: found.group(1) + found.group(2).lower(), name)


def load_names(game: str) -> list[str]:
    """What the game's source calls each map (JUBILIFE_CITY_MART...), by map number; empty if the game has no such list."""
    file = DATA / f"map_header_names_{game}.txt"
    return file.read_text(encoding="utf-8").split() if file.exists() else []


def is_leftover(const: str) -> bool:
    """Whether the game's own name for a map says it was left over, unused or unfinished."""
    return const.startswith(LEFTOVER)


def _words(text: str) -> list[str]:
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9]+", " ", plain).upper().split()


def _read(words: list[str]) -> str:
    if (phrase := PHRASES.get(" ".join(words))) is not None:
        return phrase
    out = []
    for at, word in enumerate(words):
        text = word if FLOOR.match(word) else WORDS.get(word, word.capitalize())
        if word in OWNERS and at + 1 < len(words) and words[at + 1] in OWNED:
            text += "'s"
        out.append(text)
    return " ".join(out)


def room_names(consts: dict[int, str], place: str) -> dict[int, str]:
    """A label for each room of one place, from the game's names for them (`consts`, by map number).

    What every one of them starts with is the place (JUBILIFE_TV_ before 1F, 2F, 3F), so it is left off; a room that is the whole place has
    the place's name. Two rooms that would read the same are told apart by a number."""
    split = {index: _words(const.removeprefix(LEFTOVER[0]).removeprefix(LEFTOVER[1])) for index, const in consts.items()}
    place_words = _words(place)
    # The words shared by all the rooms (the ones the game finished), and by the place's own name, are what to cut.
    finished = [words for index, words in split.items() if not is_leftover(consts[index])] or list(split.values())
    shared = list(finished[0]) if len(finished) > 1 else []
    for words in finished:
        keep = 0
        while keep < min(len(shared), len(words)) and shared[keep] == words[keep] and shared[keep] not in KEPT:
            keep += 1
        shared = shared[:keep]
    names: dict[int, str] = {}
    for index, words in split.items():
        cut = max(len(shared), next((n for n in range(min(len(place_words), len(words)), 0, -1) if words[:n] == place_words[:n]), 0))
        label = _read(words[cut:])
        # A name that is only a number says nothing ("Great Marsh 3"): it is a room of the place.
        names[index] = f"Room {label}" if label.isdigit() else label or place
    seen: dict[str, int] = {}
    for index in sorted(names):
        seen[names[index]] = seen.get(names[index], 0) + 1
        if seen[names[index]] > 1:
            names[index] = f"{names[index]} {seen[names[index]]}"
    return names


def group_buildings(headers: list[tuple], warps: Warps, rooms: set[int]) -> dict[int, int]:
    """Which building each room is in: rooms of one place that doors join (a Pokémon Center's floors, a cave's, a gym's) are one. A building is
    named by its lowest map number. A house that stands in a place with a cave (Iron Island) is a building of its own: no door joins it to the cave."""
    parent = {index: index for index in rooms}

    def find(index: int) -> int:
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    for index in rooms:
        for warp in warps.exits(index):
            if warp.to in rooms and headers[warp.to][10] == headers[index][10]:
                low, high = sorted((find(index), find(warp.to)))
                parent[high] = low
    return {index: find(index) for index in rooms}


def building_name(labels: list[str], place: str) -> str:
    """What a building is called, from the labels of its rooms: the words they all start with ("Pokémon Center" for Pokémon Center 1F, 2F and B1F),
    or the label of a single room without its floor ("South House" for South House 1F); "<place> Entrance" for a cave of plain floors; "<place> Gym"
    for a gym."""
    words = [label.split() for label in labels]
    shared = words[0] if words else []
    for other in words[1:]:
        keep = 0
        while keep < min(len(shared), len(other)) and shared[keep] == other[keep]:
            keep += 1
        shared = shared[:keep]
    name = " ".join(shared) if len(words) > 1 else FLOOR_TAIL.sub("", labels[0]) if labels else ""
    name = FLOOR_TAIL.sub("", name)
    if name == "Gym":
        return f"{place} Gym"
    # A cave of plain floors (1F, B1F) has no name of its own: what you enter is the place's entrance.
    return name or f"{place} Entrance"


class Interiors:
    """The maps that are not on the overworld: each one's matrix (the squares its picture is drawn from), where its ground is drawn, and
    its record in the pack.

    `matrix_grid(matrix)` gives the width and height of a matrix in squares, which header each square uses and which land file each draws;
    `ground_rise(file, x, y)` how many tiles up the picture the ground at a tile of a land file is drawn (the picture is tilted, so what
    stands higher is drawn higher); `headers` are the game's map headers (field 2 the matrix, 8 the encounter table, 10 the place)."""

    def __init__(self, headers: list[tuple], warps: Warps, matrix_grid: Callable[[int], tuple], ground_rise: Callable[[int, int, int], int]) -> None:
        self.headers, self.warps = headers, warps
        self._matrix_grid, self._ground_rise = matrix_grid, ground_rise
        self._grids: dict[int, tuple] = {}

    def grid(self, matrix: int, first_map: int) -> tuple:
        """(width, height, the header each square uses, the land file of each square) of a matrix. A matrix with no headers of its own uses the
        header of the first map that has it."""
        if matrix not in self._grids:
            w, h, header_of_square, lands = self._matrix_grid(matrix)
            self._grids[matrix] = (w, h, header_of_square if any(header_of_square) else [first_map] * (w * h), lands)
        return self._grids[matrix]

    def rise(self, index: int, x: int, z: int) -> int:
        """How many tiles up the picture of map `index` the ground at its tile (x, z) is drawn."""
        matrix = self.headers[index][2]
        w, h, _, lands = self.grid(matrix, index)
        if not (0 <= x < w * SQUARE and 0 <= z < h * SQUARE):
            return 0
        file = lands[(z // SQUARE) * w + x // SQUARE]
        return self._ground_rise(file, x % SQUARE, z % SQUARE) if file != 0xFFFF else 0

    def point(self, index: int, x: int, z: int) -> list[int]:
        """The tile (x, z) of map `index` as the picture draws it: moved up by how high the ground there is."""
        return [x, max(z - self.rise(index, x, z), 0)]

    def rise_grid(self, index: int) -> int | list[int] | None:
        """How high the ground of map `index` is drawn, so something that stands at a tile (a player) can be drawn on the ground and not above it: one
        number where it is the same everywhere, else one for each block of RISE_BLOCK by RISE_BLOCK tiles, in rows; None where the ground is level
        with the picture."""
        w, h, _, _ = self.grid(self.headers[index][2], index)
        middle = RISE_BLOCK // 2
        values = [self.rise(index, column * RISE_BLOCK + middle, row * RISE_BLOCK + middle)
                  for row in range(h * SQUARE // RISE_BLOCK) for column in range(w * SQUARE // RISE_BLOCK)]
        if not any(values):
            return None
        return values[0] if len(set(values)) == 1 else values

    def doors(self, index: int) -> list[list[int]]:
        """The doors of map `index` that are in its picture, as `[x, y, map, ax, ay]` (see the top of this file)."""
        w, h, _, _ = self.grid(self.headers[index][2], index)
        rows = []
        for warp in self.warps.exits(index):
            if 0 <= warp.x < w * SQUARE and 0 <= warp.z < h * SQUARE:
                rows.append([*self.point(index, warp.x, warp.z), warp.to, *(self.arrival(warp) or [])])
        return rows

    def arrival(self, warp: Warp) -> list[int] | None:
        """Where a door puts you in the room it opens into, as drawn there; None if it opens onto the overworld or has no landing."""
        if self.headers[warp.to][2] == 0:
            return None
        landing = self.warps.arrival(warp)
        return self.point(warp.to, *landing) if landing else None

    def room(self, index: int, name: str | None) -> dict:
        """The pack's record of map `index`: its number, the place it belongs to, its label (if the game's names are known), the matrix whose
        picture it is on (`sub_<matrix>.png`, w by h squares), its doors and (if its ground is not level) its grid of ground heights."""
        matrix = self.headers[index][2]
        w, h, _, _ = self.grid(matrix, index)
        record = {"id": index, "area": self.headers[index][10], "matrix": matrix, "w": w, "h": h, "doors": self.doors(index)}
        if name:
            record["name"] = name
        if rise := self.rise_grid(index):
            record["rise"] = rise
        return record
