#!/usr/bin/env python3
"""Build a map pack from a Platinum game file, once for each version of a game.

    .venv/Scripts/python tools/build_map_pack.py "D:/Roms/game.nds" --publish

A pack holds what the website's map needs: the overworld drawn from the game's
own models, each area's name and place, and its wild encounter tables. Everyone playing
that version shares it, so players never need to give the site their game file.
The game file is only read; it is never copied or uploaded.

Nothing here depends on a game's region: the name list is found by what is in it
and the map table by its shape.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import io
import json
import math
import re
import struct
import sys
from collections import Counter, deque
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import numpy as np  # noqa: E402
import map_people  # noqa: E402
import map_rooms  # noqa: E402
from nds_models import Canvas, Model, Textures  # noqa: E402
from nds_rom import Rom, archive  # noqa: E402
from PIL import Image  # noqa: E402

from tracker import pk4  # noqa: E402
from tracker.game_data import GameData  # noqa: E402

PACK_FORMAT = 2
# Squares whose picture a build changed on purpose, so an older edit over them is not brought across.
SKIP_EDITS: set[str] = set()
# Squares the layout file gave a ground (rock, forest, snow) in place of bare water: an edit made over the water is not
# brought across, but one made over the ground itself is (the older pack had the same picture there).
PLAN_SQUARES: set[str] = set()
# Of those, the ones whose edit is kept anyway: what the editor painted over the old picture (the pixels that differ from it) is painted again
# on the new one. For an edit that is a thing the owner made (a pond), not a fix of the old picture.
PLAN_KEEP: set[str] = set()
# The routes whose marker the build puts in the square where they bend: a marker the editor moved on one of them is not carried over.
BENT_ROUTES: set[str] = set()
GAME = "platinum"
# Bump when the pictures are drawn differently, so a new pack replaces the old.
LOOK = 19
# Doors of one place closer than this many tiles are one entrance: a doorway is a few tiles wide (a cave mouth is three to five
# door events side by side), and two real doorways are never this close (Mt. Coronet's two on Route 207 are 8 tiles apart).
ENTRANCE_MERGE = 6
# How far (in tiles) the marker of a part of a place stands from its parent's: Spear Pillar from Mt. Coronet, the Great Marsh from Pastoria.
PART_RING = 16
SQUARE = 32  # tiles along each side of one square of the overworld

# Terrain kinds, used only to find the middle of each area's open ground.
SEA, GROUND, TREE = 0, 1, 7
# Pixels for each game tile in the detailed pictures, and how much they're tilted.
DETAIL = 8
TILT = 0.45
OVERVIEW_SHRINK = 2

# How often each slot is picked, in percent, in Generation 4.
LAND_ODDS = (20, 20, 10, 10, 10, 10, 5, 5, 4, 4, 1, 1)
WATER_ODDS = (60, 30, 5, 4, 1)
ROD_ODDS = {"oldRod": (60, 30, 5, 4, 1), "goodRod": (40, 40, 15, 4, 1), "superRod": (40, 40, 15, 4, 1)}
# Where each part of a 424-byte encounter table starts, counted in 4-byte words.
WATER_PARTS = {"surf": 51, "oldRod": 73, "goodRod": 84, "superRod": 95}


def text_bank(blob: bytes) -> list[str]:
    """A message file: an encrypted table of offsets, then encrypted strings."""
    count, seed = struct.unpack_from("<HH", blob, 0)
    lines = []
    for i in range(count):
        key = (seed * 0x2FD * (i + 1)) & 0xFFFF
        key |= key << 16
        offset, length = (value ^ key for value in struct.unpack_from("<II", blob, 4 + 8 * i))
        char_key = (0x91BD3 * (i + 1)) & 0xFFFF
        characters = []
        for j in range(length):
            characters.append(struct.unpack_from("<H", blob, offset + 2 * j)[0] ^ char_key)
            char_key = (char_key + 0x493D) & 0xFFFF
        if characters and characters[0] == 0xF100:
            # Compressed: letters packed 9 bits at a time into the low 15 bits of each word.
            packed, held, characters = 0, 0, characters[1:]
            letters = []
            for word in characters:
                packed |= (word & 0x7FFF) << held
                held += 15
                while held >= 9:
                    code = packed & 0x1FF
                    packed >>= 9
                    held -= 9
                    if code == 0x1FF:
                        held = 0
                        break
                    letters.append(code)
            characters = letters
        lines.append(pk4.decode_string(struct.pack(f"<{len(characters)}H", *characters)))
    return lines


def location_names(banks: list[bytes]) -> list[str]:
    """The list of place names, found by what's in it. Their order is the number
    a Pokémon records for where it was met."""
    for blob in banks:
        if len(blob) > 4 and 100 < struct.unpack_from("<H", blob)[0] < 260:
            lines = text_bank(blob)
            if {"Twinleaf Town", "Route 201", "Mystery Zone"} <= set(lines):
                return [map_rooms.tidy_place(line) for line in lines]
    raise SystemExit("Could not find the list of place names. Only Platinum is supported so far, "
                     "and non-English versions have not been tested.")


def map_headers(program: bytes, count: int, matrices: int, encounters: int, events: int, names: int) -> list[tuple]:
    """The table describing every map, found by the shape of its 24-byte rows."""
    def fits(start: int, step: int) -> bool:
        for i in range(0, count, step):
            row = struct.unpack_from("<BBHHHHHHHHBB", program, start + 24 * i)
            matrix, wild, event, label = row[2], row[8], row[9], row[10]
            if matrix >= matrices or (wild != 0xFFFF and wild >= encounters) or event >= events or label >= names:
                return False
        return True

    for start in range(0, len(program) - 24 * count, 4):
        if fits(start, 53) and fits(start, 7) and fits(start, 1):
            rows = [struct.unpack_from("<BBHHHHHHHHBBBBH", program, start + 24 * i) for i in range(count)]
            if len({row[10] for row in rows}) > 80 and len({row[8] for row in rows}) > 100:
                return rows
    raise SystemExit("Could not find the table of maps in this game.")


def matrix_grid(blob: bytes) -> tuple[int, int, list[int], list[int]]:
    """A grid of squares: which map each belongs to, and which terrain it uses."""
    width, height, has_headers, has_heights, name_length = blob[:5]
    at = 5 + name_length
    cells = width * height
    headers = list(struct.unpack_from(f"<{cells}H", blob, at)) if has_headers else [0] * cells
    at += 2 * cells if has_headers else 0
    at += cells if has_heights else 0
    return width, height, headers, list(struct.unpack_from(f"<{cells}H", blob, at))


def tile_kind(value: int) -> int:
    return TREE if value & 0x8000 else GROUND


def rows(slots: list[tuple[int, int, int, int]]) -> list[list[int]]:
    """(species, lowest, highest, odds) slots, one row for each species."""
    merged: dict[int, list[int]] = {}
    for species, low, high, odds in slots:
        if species:
            row = merged.setdefault(species, [species, low, high, 0])
            row[1], row[2], row[3] = min(row[1], low), max(row[2], high), row[3] + odds
    return sorted(merged.values(), key=lambda row: -row[3])


def encounter_table(blob: bytes) -> dict:
    words = struct.unpack("<106I", blob)
    found: dict = {}
    if words[0]:
        base = [(words[2 + 2 * i], words[1 + 2 * i] & 0xFF) for i in range(12)]

        def swapped(places: tuple[int, ...], species: tuple[int, ...]) -> list[tuple[int, int, int, int]]:
            changed = list(base)
            for place, one in zip(places, species):
                changed[place] = (one or changed[place][0], changed[place][1])
            return [(s, level, level, LAND_ODDS[i]) for i, (s, level) in enumerate(changed)]

        def only(places: tuple[int, ...], species: tuple[int, ...]) -> list[list[int]]:
            """The species a special event puts in those places."""
            return rows([(s, base[p][1], base[p][1], LAND_ODDS[p]) for p, s in zip(places, species)])

        found["grass"] = {
            "rate": words[0],
            "morning": rows(swapped((), ())),
            "day": rows(swapped((2, 3), words[27:29])),
            "night": rows(swapped((2, 3), words[29:31])),
            "swarm": only((0, 1), words[25:27]),
            "radar": only((4, 5, 10, 11), words[31:35]),
        }
    for method, at in WATER_PARTS.items():
        if words[at]:
            odds = WATER_ODDS if method == "surf" else ROD_ODDS[method]
            slots = [(words[at + 2 + 2 * i], words[at + 1 + 2 * i] >> 8 & 0xFF, words[at + 1 + 2 * i] & 0xFF, odds[i])
                     for i in range(5)]
            found[method] = {"rate": words[at], "rows": rows(slots)}
    return found


# The game's water is a four-colour diagonal weave, eight pixels across.
WAVES = ["..abbbcc", "c..aabbc", "ccc.acbb", "bbcc.acb", "bbcc..ab", "abbcc..a", "acbbccc.", ".acbbbcc"]
WATER_COLORS = {".": (98, 164, 255), "a": (74, 148, 246), "b": (32, 106, 213), "c": (41, 115, 230)}


def sea_under(rows: np.ndarray, columns: np.ndarray) -> np.ndarray:
    """The sea's own colours at those pixels, for water that is drawn over it."""
    weave = np.array([[ord(c) for c in row] for row in WAVES], np.uint8)[rows % 8, columns % 8]
    out = np.empty((len(rows), 3), np.float32)
    for mark, color in WATER_COLORS.items():
        out[weave == ord(mark)] = color
    return out


def ocean(x0: int, y0: int, width: int, height: int) -> np.ndarray:
    """Open water drawn like the game's own, the same wherever it's cut from the picture."""
    ys, xs = np.mgrid[y0:y0 + height, x0:x0 + width]
    weave = np.array([[ord(c) for c in row] for row in WAVES], np.uint8)[ys % 8, xs % 8]
    out = np.empty((height, width, 3), np.uint8)
    for mark, color in WATER_COLORS.items():
        out[weave == ord(mark)] = color
    return out


def tidy_filler(world: Image.Image, nameless: list[tuple[int, int]], side: int) -> None:
    """The game fills the space around its map with plain squares. Water ones become
    the same waves as the sea around them, and plain rock gets some grain."""
    for x, y in nameless:
        box = (x * side, y * side, (x + 1) * side, (y + 1) * side)
        square = np.asarray(world.crop(box).convert("RGB"))
        mean = square.reshape(-1, 3).mean(0)
        flat = square.std() < 26
        if mean[2] > mean[0] + 50 and (square.std() < 70 or mean[1] > 200):
            world.paste(Image.fromarray(ocean(x * side, y * side, side, side)), box[:2])
        elif flat:
            rng = np.random.default_rng(x * 1000 + y)
            grain = rng.integers(-9, 10, (side // 4, side // 4, 1)).repeat(4, 0).repeat(4, 1)
            pebbles = (rng.random((side // 4, side // 4, 1)) > 0.965).repeat(4, 0).repeat(4, 1) * -26
            fixed = np.clip(square.astype(int) + grain + pebbles, 0, 255).astype(np.uint8)
            world.paste(Image.fromarray(fixed), box[:2])


def sky(x0: int, y0: int, width: int, height: int) -> np.ndarray:
    """Open sky with soft clouds, for places that float above the ground."""
    ys, xs = np.mgrid[y0:y0 + height, x0:x0 + width]

    def lattice(ix: np.ndarray, iy: np.ndarray, seed: int) -> np.ndarray:
        h = ix.astype(np.uint32) * np.uint32(374761393) + iy.astype(np.uint32) * np.uint32(668265263) + np.uint32(seed * 2147483647 % 2**32)
        h = (h ^ (h >> np.uint32(13))) * np.uint32(1274126177)
        h ^= h >> np.uint32(16)
        return (h % np.uint32(65536)) / 65535.0

    def noise(cell: int, seed: int) -> np.ndarray:
        """Smooth value noise: random heights on a grid, blended between."""
        fx, fy = xs / cell, ys / cell
        ix, iy = np.floor(fx).astype(np.int64), np.floor(fy).astype(np.int64)
        tx, ty = fx - ix, fy - iy
        tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
        top = lattice(ix, iy, seed) * (1 - tx) + lattice(ix + 1, iy, seed) * tx
        bottom = lattice(ix, iy + 1, seed) * (1 - tx) + lattice(ix + 1, iy + 1, seed) * tx
        return top * (1 - ty) + bottom * ty

    cloud = np.clip((noise(96, 5) * 0.65 + noise(40, 6) * 0.35 - 0.5) * 3.5, 0, 1)
    sky_blue = np.array([104, 160, 226])
    white = np.array([240, 246, 253])
    return (sky_blue + (white - sky_blue) * cloud[..., None]).astype(np.uint8)


def rock_face(x0: int, y0: int, width: int, height: int, base: tuple) -> np.ndarray:
    """Mountain rock: patchy and grainy, the same wherever it's cut from the picture."""
    ys, xs = np.mgrid[y0:y0 + height, x0:x0 + width]

    def noise(cell: int, seed: int) -> np.ndarray:
        h = ((xs // cell).astype(np.uint32) * np.uint32(374761393) + (ys // cell).astype(np.uint32) * np.uint32(668265263)
             + np.uint32(seed * 2147483647 % 2**32))
        h = (h ^ (h >> np.uint32(13))) * np.uint32(1274126177)
        h ^= h >> np.uint32(16)
        return (h % np.uint32(65536)) / 65535.0

    shade = (noise(48, 1) - 0.5) * 22 + (noise(12, 2) - 0.5) * 16 + (noise(4, 3) - 0.5) * 8
    shade -= (noise(4, 4) > 0.965) * 30
    return np.clip(np.array(base)[None, None, :] + shade[..., None], 0, 255).astype(np.uint8)


# The kinds of ground a region of the layout file's "terrain" can give a square that has no map of its own.
#   sea         nothing drawn: the open water
#   forest      the game's own forest filler square, its trees the kind its neighbours' are (`trees`, found from the named squares round the
#               region unless the region says) and their textures the nearest neighbour's that has them: Route 210's trees beside Route 210,
#               snowy pines beside Route 217, the Battle Frontier's ferns beside the Battle Frontier
#   rock        the game's own rock filler square, drawn with `skin`'s textures (Stark Mountain's make it dark, Route 217's make it snow)
#   snow        the game's own flat snowy ground (filler 178: the ground Route 216 and 217 have, in the same colours), drawn with `skin`'s textures
#   own         the filler square the game itself has there, drawn with `skin`'s textures
TERRAIN_KINDS = ("sea", "forest", "rock", "snow", "own")


def terrain_regions(layout: dict, cols: int, lines: int) -> dict[tuple[int, int], dict]:
    """Every square the layout file's terrain regions name: {(x, y): {"kind", "skin", "region", "why"}}. A region lists squares as
    [x, y] or as a block [x0, y0, x1, y1] (both ends included). A square in two regions is an error."""
    plan: dict[tuple[int, int], dict] = {}
    for region in layout.get("terrain", {}).get("regions", []):
        if region["kind"] not in TERRAIN_KINDS:
            raise SystemExit(f"Terrain region '{region['name']}' has an unknown kind '{region['kind']}'.")
        for entry in region["squares"]:
            cells = [tuple(entry)] if len(entry) == 2 else [(x, y) for y in range(entry[1], entry[3] + 1) for x in range(entry[0], entry[2] + 1)]
            for pos in cells:
                if not (0 <= pos[0] < cols and 0 <= pos[1] < lines):
                    raise SystemExit(f"Terrain region '{region['name']}' names a square outside the map: {pos}.")
                if pos in plan:
                    raise SystemExit(f"Square {pos} is in two terrain regions: '{plan[pos]['region']}' and '{region['name']}'.")
                plan[pos] = {"kind": region["kind"], "skin": region.get("skin"), "region": region["name"], "why": region["why"],
                             "trees": region.get("trees")}
    return plan


# --- the game's land meshes ---------------------------------------------------------------------------------------------
# A land file is a mesh (ground, cliffs, trees) drawn with the area's map textures, and a list of placed objects. Each file is read
# once (`land_model`) and given the fix every picture of it needs: the cave mouths lit (`light_cave_mouths`).
_LAND: dict[int, Model] = {}
#: The name of a continuous row of trees ("conttree_b", "conttree2_t", "conttree3_2"): the first part says which kind of tree it is.
TREE_ROW = re.compile(r"^(conttree\d*)(_|$)")
#: Materials that are not ground, so a height is not read from them.
NOT_GROUND = ("conttree", "tree", "tshadow", "shadow")


def land_model(land: list[bytes], file: int) -> Model:
    """A land file's mesh, read once."""
    found = _LAND.get(file)
    if found is None:
        blob = land[file]
        sizes = struct.unpack_from("<4I", blob)
        found = _LAND[file] = Model(blob, 16 + sizes[0] + sizes[1])
        light_cave_mouths(found)
        hide_placeholder_floor(found)
    return found


def hide_placeholder_floor(model: Model) -> None:
    """A land file whose every polygon is untextured and lies flat on the ground (the Distortion World's three squares, the Battle Tower's
    hall) is a floor of many colours that the game does not show: drawn, it fills the room with a multicoloured chequerboard (and, before
    untextured polygons were given their material's colour, with white). Its polygons are left out. Untextured polygons in a file that
    also has textured ground (the black void under a cave's floor, a building's grey) are real and stay."""
    if model.parts and all(model.materials[index]["texture"] == "" and float(np.ptp(points[..., 1])) < 1 for index, points, _c, _t in model.parts):
        for material in model.materials:
            material["alpha"] = 0


def light_cave_mouths(model: Model) -> None:
    """A cave mouth is a few faces textured "dhole". In some squares (Routes 203 and 207, Route 211 east, Iron Island, Victory Road) the faces
    that make its dark inside carry a vertex colour of 0, which draws a solid black shape with a hard edge round the mouth; in others (Eterna's
    way into Mt. Coronet) the same faces are lit and the mouth is a small dark opening in the cliff. Light them all, the owner's
    "cave entrances have a strange black border"."""
    for index, _points, _coords, tints in model.parts:
        if model.materials[index]["texture"] == "dhole":
            np.maximum(tints, 1.0, out=tints)


def rows_off_lattice(models: dict[int, Model]) -> dict[int, int]:
    """Which land files have rows of continuous trees that start a tile off the lattice nearly all the game's rows stand on, and how many
    quads. A row is a few big quads whose texture repeats every 32 units (two tiles), so its trees stand where the quad's x minus its
    texture coordinate is a multiple of 32, and its depth is a fixed phase; a few of the game's own squares (Routes 202, 203, 204, 212, 215,
    218, the two moon islands, the Pokémon League and others) start a row on an odd tile. This only reports them: moving the rows alone is
    not safe, because the game places single trees and shadows to match its own rows, and the rows then leave gaps and shadows with no tree."""
    votes: dict[tuple, Counter] = {}
    found = []
    for file, model in models.items():
        for index, points, coords, _tints in model.parts:
            name = model.materials[index]["texture"]
            if not TREE_ROW.match(name):
                continue
            for i in range(0, len(points) - 1, 2):
                pair = points[i:i + 2]
                shape = (name, round(float(np.ptp(pair[..., 1])), 1), round(float(np.ptp(pair[..., 2])), 1))
                phases = (round(float((points[i, 0, 0] - coords[i, 0, 0]) % 32), 1), round(float(pair[..., 2].max() % 32), 1))
                for axis in (0, 1):
                    votes.setdefault((shape, axis), Counter())[phases[axis]] += 1
                found.append((file, shape, phases))
    off: Counter = Counter()
    for file, shape, phases in found:
        for axis in (0, 1):
            if abs((phases[axis] - votes[(shape, axis)].most_common(1)[0][0]) % 32 - 16) < 0.7:
                off[file] += 1
    return dict(off)


def tree_kind(name: str) -> str | None:
    """The kind of tree a material draws ("conttree2" for "conttree2_b"), or None."""
    found = TREE_ROW.match(name)
    return found.group(1) if found else None


def tree_counts(model: Model) -> Counter:
    """How many quads of each kind of tree a land mesh has."""
    counts: Counter = Counter()
    for index, points, _coords, _tints in model.parts:
        kind = tree_kind(model.materials[index]["texture"])
        if kind:
            counts[kind] += len(points) // 2
    return counts


def with_trees(model: Model, mapping: dict) -> Model:
    """The same mesh with its trees drawn from other textures: {"conttree_b": ["conttree2_b", "conttree2_b"], "conttree_t": null}, each the
    texture and palette to use, or null to leave the part out."""
    out = copy.copy(model)
    out.materials = copy.deepcopy(model.materials)
    for material in out.materials:
        if material["texture"] in mapping:
            target = mapping[material["texture"]]
            if target is None:
                material["alpha"] = 0
            else:
                material["texture"], material["palette"] = target
    return out


def ground_heights(model: Model) -> np.ndarray:
    """The height of the ground (world units) at the middle of each of a square's 32 by 32 tiles: the highest ground surface there."""
    middles = (np.arange(SQUARE) - SQUARE // 2 + 0.5) * 16.0
    heights = np.full((SQUARE, SQUARE), -np.inf)
    for index, points, _coords, _tints in model.parts:
        if model.materials[index]["texture"].startswith(NOT_GROUND):
            continue
        for tri in points:
            x, y, z = tri[:, 0], tri[:, 1], tri[:, 2]
            area = (x[1] - x[0]) * (z[2] - z[0]) - (x[2] - x[0]) * (z[1] - z[0])
            if abs(area) < 1e-6:
                continue
            i0, i1 = max(int(np.searchsorted(middles, x.min())) - 1, 0), min(int(np.searchsorted(middles, x.max())) + 1, SQUARE)
            j0, j1 = max(int(np.searchsorted(middles, z.min())) - 1, 0), min(int(np.searchsorted(middles, z.max())) + 1, SQUARE)
            if i0 >= i1 or j0 >= j1:
                continue
            px, pz = np.meshgrid(middles[i0:i1], middles[j0:j1])
            w1 = ((px - x[0]) * (z[2] - z[0]) - (x[2] - x[0]) * (pz - z[0])) / area
            w2 = ((x[1] - x[0]) * (pz - z[0]) - (px - x[0]) * (z[1] - z[0])) / area
            w0 = 1 - w1 - w2
            inside = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6)
            if inside.any():
                here = heights[j0:j1, i0:i1]
                heights[j0:j1, i0:i1] = np.where(inside, np.maximum(here, w0 * y[0] + w1 * y[1] + w2 * y[2]), here)
    known = np.isfinite(heights)
    heights[~known] = float(np.median(heights[known])) if known.any() else 0.0
    return heights


def write_terrain_report(layout: dict, plan: dict, shown: dict, rock: set, filler_of, cols: int, lines: int) -> None:
    """docs/terrain-report.md: every square of the map, what the game itself has there, what it is drawn as now, and why."""
    names = layout["terrain"].get("fillerNames", {})
    regions: dict[str, dict] = {}
    for pos, spec in plan.items():
        regions.setdefault(spec["region"], {"kind": spec["kind"], "skins": set(), "why": spec["why"], "count": 0, "trees": set()})
        regions[spec["region"]]["count"] += 1
        if spec["skin"]:
            regions[spec["region"]]["skins"].add(spec["skin"])
        if spec.get("trees"):
            regions[spec["region"]]["trees"].add(spec["trees"])
    out = ["# What every square of the map is", "",
           "Written by `tools/build_map_pack.py` from `terrain` in `tools/data/layout_<game>.json` (and what it reads from the game). Squares that have a map "
           "of their own are drawn as the game draws them. Every other square is given a ground by a region of the layout file, with the reason for it; "
           "change a region there (or paint the square in the map editor) and rebuild.", "", "## Regions", "",
           "| Region | Ground | Squares | Why |", "|---|---|---|---|"]
    for name, info in sorted(regions.items(), key=lambda item: (item[1]["kind"], item[0])):
        skins = ", ".join(sorted(info["skins"])) or "-"
        trees = f"; trees {', '.join(sorted(info['trees']))}" if info["trees"] else ""
        out.append(f"| {name} | {info['kind']} ({skins}{trees}) | {info['count']} | {info['why']} |")
    out += ["", "## Every square", "", "Row, then column: x runs 0 to %d, y runs 0 to %d." % (cols - 1, lines - 1), "",
            "| Square | The game has | Drawn as | Region |", "|---|---|---|---|"]
    for y in range(lines):
        for x in range(cols):
            pos = (x, y)
            if pos in shown:
                out.append(f"| {x}, {y} | {shown[pos]} | the game's own map | - |")
            elif pos in rock:
                out.append(f"| {x}, {y} | nothing (the empty middle of Mt. Coronet) | mountain rock copied from the rock beside it | Mt. Coronet's middle |")
            elif pos in plan:
                spec = plan[pos]
                file = filler_of(pos)
                had = "nothing" if file is None else names.get(str(file), f"land file {file}")
                drawn = spec["kind"] + (f" ({spec['skin']}{', ' + spec['trees'] if spec.get('trees') else ''})" if spec["skin"] else "")
                out.append(f"| {x}, {y} | {had} | {drawn} | {spec['region']} |")
    (ROOT / "docs" / "terrain-report.md").write_text("\n".join(out) + "\n", encoding="utf-8")


def render_world(rom: Rom, headers: list[tuple], grid: tuple, left: int, top: int, cols: int, lines: int,
                 rock: set, backdrop=None, plan: dict | None = None, tree_variants: dict | None = None, quiet: bool = False,
                 game_alpha: bool = True) -> Image.Image:
    """The overworld seen from the south and above, from the game's own models. `plan` says what to draw on squares that have no
    map of their own: {(x, y): (land file, building texture set, map texture set, tree kind)}, or None to draw nothing (open sea).
    The tree kind (or None for the file's own) picks the textures its trees are drawn from, from `tree_variants`. `game_alpha` False keeps the
    overworld's approved look for water, glass and smoke (see `Textures._decode`); a room (`backdrop` given) is drawn over its own floor, not the sea."""
    grid_w, _, grid_maps, grid_land = grid
    land = archive(rom.file("fielddata/land_data/land_data.narc"))
    area_data = archive(rom.file("fielddata/areadata/area_data.narc"))
    map_textures = archive(rom.file("fielddata/areadata/area_map_tex/map_tex_set.narc"))
    building_textures = archive(rom.file("fielddata/areadata/area_build_model/areabm_texset.narc"))
    buildings = archive(rom.file("fielddata/build_model/build_model.narc"))
    side = SQUARE * DETAIL
    canvas = Canvas(cols * side, lines * side, game_alpha)
    canvas.water_under = sea_under if backdrop is None else None
    # Anywhere the game draws nothing is open sea.
    canvas.color[..., :3] = (backdrop or ocean)(0, 0, cols * side, lines * side)
    textures: dict = {}
    models: dict = {}
    drawn_as: dict = {}
    per_unit = DETAIL / 16
    needed: set[int] = set()
    for gy in range(top, top + lines):
        for gx in range(left, left + cols):
            planned = plan.get((gx - left, gy - top), False) if plan else False
            file = planned[0] if planned else grid_land[gy * grid_w + gx] if planned is False else None
            if file is not None and file != 0xFFFF and file < len(land):
                land_model(land, file)
                needed.add(file)
    odd = rows_off_lattice({file: _LAND[file] for file in needed})
    if odd and not quiet:
        print(f"  {sum(odd.values())} rows of trees start a tile off the game's own lattice, in {len(odd)} land files (left as the game has them)")
    for gy in range(top, top + lines):
        for gx in range(left, left + cols):
            index = gy * grid_w + gx
            planned = plan.get((gx - left, gy - top), False) if plan else False
            if planned is None:
                continue
            trees = None
            if planned:
                file, building_set, map_set, trees = planned
            else:
                file = grid_land[index]
                if file == 0xFFFF or file >= len(land):
                    continue
                building_set, map_set = struct.unpack_from("<2H", area_data[headers[grid_maps[index]][0]])
            blob = land[file]
            sizes = struct.unpack_from("<4I", blob)
            origin = ((gx - left) * side + side / 2, (gy - top) * side + side / 2)
            mesh = land_model(land, file)
            if trees and (tree_variants or {}).get(trees):
                if (file, trees) not in drawn_as:
                    drawn_as[(file, trees)] = with_trees(mesh, tree_variants[trees])
                mesh = drawn_as[(file, trees)]
            canvas.draw(mesh, textures.setdefault(("map", map_set), Textures(map_textures[map_set])),
                        np.eye(4), per_unit, origin, TILT)
            for i in range(sizes[1] // 48):
                at = 16 + sizes[0] + 48 * i
                number, x, y, z = struct.unpack_from("<I3i", blob, at)
                _, turn, _, wide, tall, deep = struct.unpack_from("<6i", blob, at + 16)
                if number >= len(buildings):
                    continue
                if number not in models:
                    try:
                        models[number] = Model(buildings[number])
                    except (ValueError, KeyError, struct.error, IndexError):
                        models[number] = None
                if models[number] is None:
                    continue
                angle = (turn & 0xFFFF) / 65536 * 2 * math.pi
                place = np.eye(4)
                place[:3, :3] = np.array([[math.cos(angle), 0, math.sin(angle)], [0, 1, 0],
                                          [-math.sin(angle), 0, math.cos(angle)]]) @ np.diag([wide / 4096, tall / 4096, deep / 4096])
                place[:3, 3] = [x / 4096, y / 4096, z / 4096]
                canvas.draw(models[number], textures.setdefault(("build", building_set), Textures(building_textures[building_set])),
                            place, per_unit, origin, TILT)
        if not quiet:
            print(f"  drawn row {gy - top + 1} of {lines}", flush=True)
    filled = canvas.fill_shadow_holes()
    if filled and not quiet:
        print(f"  {filled} pixels of bridge shadows that fell on nothing now fall on the ground beside them")
    return Image.fromarray(canvas.color)


def png(image: Image.Image) -> bytes:
    out = io.BytesIO()
    # 256 colors is plenty for pixel art and keeps each picture small.
    image.convert("RGB").quantize(colors=256, dither=Image.Dither.NONE).save(out, "PNG", optimize=True)
    return out.getvalue()


def png_with_alpha(image: Image.Image) -> bytes:
    """A picture that keeps its see-through pixels (a person's sprite on the map); `png` above flattens them."""
    out = io.BytesIO()
    image.convert("RGBA").save(out, "PNG", optimize=True)
    return out.getvalue()


def box_all(mask: np.ndarray, radius: int) -> np.ndarray:
    """Pixels whose whole square neighbourhood (radius pixels each way) is set."""
    size = 2 * radius + 1
    total = np.pad(mask, radius).astype(np.int32).cumsum(0).cumsum(1)
    total = np.pad(total, ((1, 0), (1, 0)))
    count = total[size:, size:] - total[:-size, size:] - total[size:, :-size] + total[:-size, :-size]
    return count == size * size


def box_any(mask: np.ndarray, radius: int) -> np.ndarray:
    return ~box_all(~mask, radius)


# Key trainers are the ones the story won't go past until you've beaten them: the gym leaders,
# the Elite Four, the champion and Team Galactic's commanders and boss. They are found by class.
# Numbers from 850 up are the rematches and post-game battles, which block nothing.
KEY_CLASSES = {"Leader", "Elite Four", "Champion", "Commander", "Galactic Boss"}
FIRST_REMATCH = 850
# Where the game starts these battles from a script rather than from a person on the map.
# Team Galactic's battles are scripted, so the game doesn't say where they happen. Cyrus's first one is a
# rematch-range number (913) but is part of the story, so it counts as a key battle too.
SCRIPTED_PLACES = {295: "Valley Windworks", 406: "T.G. Eterna Bldg", 405: "Lake Verity", 408: "Valor Cavern",
                   913: "Celestic Ruins", 407: "Spear Pillar", 528: "Spear Pillar", 403: "Galactic HQ",
                   409: "Galactic HQ", 404: "Distortion World"}
EXTRA_KEY_IDS = {913}
# Fought together: the second joins the first's battle, which is a double battle.
DOUBLE_BATTLES = {407: 528}
# The rival's fights that stop the story, by where they happen. Each has three versions, one for each
# starter he may have (Turtwig's line, Chimchar's, Piplup's, in that order); the game picks the one that
# beats the player's starter. The trainer numbers and places come from the game's scripts: the three
# numbers are the ones a "start a trainer battle" command (e5 00 <number>) names in that place's script file,
# and Route 201's (the first fight, with one Pokémon) is scripted differently but is the same kind of fight.
# Fights after the story (the Fight Area, the Survival Area) block nothing and are not listed.
RIVAL_FIGHTS = {"Route 201": (850, 851, 852), "Route 203": (247, 248, 249), "Route 209": (470, 471, 472),
                "Pastoria City": (473, 474, 475), "Canalave City": (476, 477, 478), "Pokémon League": (479, 480, 481)}
RIVAL_PLACES = {number: place for place, numbers in RIVAL_FIGHTS.items() for number in numbers}
RIVAL_NAME = "Barry"  # the game lets the player rename him; this is the default
RIVAL_CLASS = 63  # his trainer class number, which only he uses
KEY_PLACE_IDS: set[int] = set(SCRIPTED_PLACES) | set(RIVAL_PLACES)
# What the game calls a place, and the longer name the Trainers screen shows for it.
PLACE_LABELS = {"T.G. Eterna Bldg": "Team Galactic Eterna Building"}
# The maps that are shops, by their number in the game's list of maps (pokeplatinum: generated/map_headers.txt): the name the game gives the
# place, whether it sells the common stock, and which special stocks it sells (numbers in the order of SPECIAL_SHOPS in build_dex.py).
# The shop's marker goes on the door of the building it is in; a number whose place has another name in a hack is left out.
SHOP_MAPS = {
    4: ("Jubilife City", True, [0]), 46: ("Oreburgh City", True, [1]), 427: ("Floaroma Town", True, [2]), 66: ("Eterna City", True, [3]),
    81: ("Eterna City", False, [4]), 87: ("Hearthome City", True, [5]), 434: ("Solaceon Town", True, [6]), 121: ("Pastoria City", True, [7]),
    137: ("Veilstone Store", False, [8, 9]), 138: ("Veilstone Store", False, [10, 11]), 139: ("Veilstone Store", False, [12, 13]),
    566: ("Veilstone Store", False, [19]), 446: ("Celestic Town", True, [14]), 166: ("Snowpoint City", True, [15]),
    34: ("Canalave City", True, [16]), 153: ("Sunyshore City", True, [17]),
    # The League lobby (map 175, the building that leads to the Elite Four) has the mart. Map 173, the other League building, has a
    # copy of its side rooms (483 and 496 are identical) but no clerk of its own, and gave the League two markers.
    175: ("Pokémon League", True, [18]),
    419: ("Sandgem Town", True, []), 191: ("Fight Area", True, []), 451: ("Survival Area", True, []),
    # The shops that sell for something other than money (the stocks after the department store's in dex.shops.special, see build_dex.prize_shops): the
    # Game Corner's prize exchange (coins) in Veilstone City, and the exchange service corner of the Battle Frontier (Battle Points), two counters. The
    # last is the place whose door of the building the marker stands on (the Frontier has one from the Fight Area and one from the Survival Area).
    144: ("Veilstone City", False, [20], "Veilstone City"), 559: ("Battle Frontier", False, [21, 22], "Fight Area"),
    # The prizes are also on the Game Corner's own door (the owner: "there is no shop icon for the game corner"): the exchange is the house beside it, but
    # the Game Corner is where a player thinks of them. This marker belongs to the Game Corner (its panel lists the shop).
    136: ("Game Corner", False, [20], "Veilstone City"),
}
FIRST_PRIZE_SHOP = 20  # the first of those stocks in dex.shops.special (the twenty before it are Poké Marts' and the department store's)
# Places inside a building, a cave or another world have no marker of their own on the overworld:
# each is marked beside the place that holds it (the name of that place, then a nudge in pixels).
EXTRA_MARKERS = {"Oreburgh Gym": ("Oreburgh City", 14, -10), "Eterna Gym": ("Eterna City", 14, -10),
                 "Hearthome Gym": ("Hearthome City", 14, -10), "Veilstone Gym": ("Veilstone City", 14, -10),
                 "Pastoria Gym": ("Pastoria City", 14, -10), "Canalave Gym": ("Canalave City", 14, -10),
                 "Snowpoint Gym": ("Snowpoint City", 14, -10), "Sunyshore Gym": ("Sunyshore City", 14, -10),
                 "Celestic Ruins": ("Celestic Town", 14, -10), "Distortion World": ("Spear Pillar", 14, 12)}
# Of those, the ones that are a building of their own with a door on the overworld: the marker stands on that door (not beside the town) and opens
# that building's rooms, which belong to it and not to the town. The text is in the game's own name for one of the building's rooms.
MARKER_BUILDINGS = {"Oreburgh Gym": "_GYM", "Eterna Gym": "_GYM", "Hearthome Gym": "_GYM", "Veilstone Gym": "_GYM", "Pastoria Gym": "_GYM",
                    "Canalave Gym": "_GYM", "Snowpoint Gym": "_GYM", "Sunyshore Gym": "_GYM", "Celestic Ruins": "_CAVE"}
KEY_PLACES = {"Roark": "Oreburgh Gym", "Gardenia": "Eterna Gym", "Fantina": "Hearthome Gym",
              "Maylene": "Veilstone Gym", "Wake": "Pastoria Gym", "Byron": "Canalave Gym",
              "Candice": "Snowpoint Gym", "Volkner": "Sunyshore Gym", "Aaron": "Pokémon League",
              "Bertha": "Pokémon League", "Flint": "Pokémon League", "Lucian": "Pokémon League",
              "Cynthia": "Pokémon League"}


ITEM_BALL = 87  # the picture of an item lying on the ground, among a zone's people
FIRST_ITEM_SCRIPT = 7000
FIRST_LOCAL_SCRIPT = 10000  # a zone's own scripts are numbered from here
HIDDEN_ITEM_EVENT = 2  # the kind of the event that marks a hidden item
FIRST_HIDDEN_SCRIPT = 8000
# Hand-overs the game's scripts still hold but nobody can get in Platinum (found by reading the scripts' own text against the
# walkthroughs): {(place name number, item): why}. Eterna City is place 9.
NEVER_GIVEN = {
    (9, 252): "Up-Grade: Professor Oak's visit, left over from Diamond and Pearl (his house in Eterna City is not in Platinum)",
    (9, 331): "TM04: a copy of the Condominiums woman whose speech still says Recycle (Eterna City has no TM04)",
}
# What the move tutors that teach one move (or three) say they want, by the place they stand in. (The Shard tutors' moves are in
# tools/data/move_tutors_platinum.json.) From the decompilation's scripts: Grandma Wilma checks a Dragon type with full friendship; the house on
# Route 228 a fully evolved starter with full friendship, and teaches the one of the three that is its element.
TUTOR_NOTES = {
    "Route 210": ("Teaches Draco Meteor to a Dragon-type Pokémon at max friendship.", ["Draco Meteor"]),
    "Route 228": ("Teaches Blast Burn, Hydro Cannon or Frenzy Plant to a fully evolved starter at max friendship.", ["Blast Burn", "Hydro Cannon", "Frenzy Plant"]),
}
TEST_MENU_GIVES = 15  # a script that gives this many items is a test menu (the busiest real one, Hearthome's shard trader, gives 11)
FIRST_HIDDEN_FLAG = 730  # the event flag the game sets when hidden item number 0 is picked up; the flags run on in the order of the table (pokeplatinum: HIDDEN_ITEM_FLAGS_START)
# A person's hand-over sets two variables, `SetVar 0x8004 <item>` and `SetVar 0x8005 <count>`, then puts the item in the bag by calling a common script.
SET_ITEM = bytes.fromhex("28000480")
SET_COUNT = bytes.fromhex("28000580")
# The common scripts that put the item in the bag: AddItemQuantity (number 2044) and AddItemQuantityNoLineFeed (2016). The same two variables also carry an
# accessory, a trap, a sphere or a backdrop to the common scripts that give those (a Contest Hall's accessory 49 was shown as the item Calcium), so a hand-over
# that calls any other common script is not an item.
ADD_ITEM_CALLS = (bytes.fromhex("1400fc07"), bytes.fromhex("1400e007"))
GIVER_DEPTH = 10  # how many jumps back to look for the person, sign or trigger tile that starts a hand-over script
# A hand-over: SetVar 0x8004 <item>, then within 160 bytes (and no other SetVar 0x8004) SetVar 0x8005 <count> and the four bytes after it. Groups: item, what lies
# between, count, the four bytes after. tools/find_gift.py uses the same pattern, so what it lists is what the builder reads.
GIVE = re.compile(re.escape(SET_ITEM) + b"(..)((?:(?!" + re.escape(SET_ITEM) + b").){0,160}?)" + re.escape(SET_COUNT) + b"(..)(....)", re.S)


def puts_item_in_bag(found: re.Match) -> bool:
    """Whether a match of GIVE is an item handed over: the two variables side by side with anything but another common script after them, or set apart
    with the call that puts the item in the bag (ADD_ITEM_CALLS) right after them."""
    return not ((found.group(2) or found.group(4)[:2] == b"\x14\x00") and found.group(4) not in ADD_ITEM_CALLS)


def gift_notes() -> dict[str, str]:
    """tools/data/gift_notes.json: how to get each gift and egg Pokémon, by \"area:species\" (tools/fetch_gift_notes.py; empty if not made)."""
    file = Path(__file__).parent / "data" / "gift_notes.json"
    return json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}


def item_notes() -> dict[str, str]:
    """tools/data/item_notes.json: the notes for items, taken from Bulbapedia by tools/fetch_item_notes.py (empty if not made)."""
    file = Path(__file__).parent / "data" / "item_notes.json"
    return json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}


def item_ways() -> dict:
    """tools/data/item_ways.json: how to get the items the game's own data says nothing about, from Bulbapedia, written by tools/fetch_item_ways.py (`ways`:
    where the game gives it out; `unavailable`: why nobody can get it, as a sentence). Empty if not made."""
    file = Path(__file__).parent / "data" / "item_ways.json"
    return json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}


def item_sources() -> dict:
    """tools/data/item_sources_<game>.json: what the game's scripts cannot say about where items come from. `gifts`: hand-overs whose script cannot be read
    (an area, an item and how many; no spot). `noSource`: items nobody can get in this game, by name, with why (from Bulbapedia's list of unobtainable
    items and the pages of the event items). Empty if the game has none."""
    file = Path(__file__).parent / "data" / f"item_sources_{GAME}.json"
    return json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}


def script_table(blob: bytes) -> list[int]:
    """Where each script of a script file begins: a table of offsets (each counted from its own place in the table) that ends at 0xFD13."""
    found, at = [], 0
    while at + 4 <= len(blob) and struct.unpack_from("<H", blob, at)[0] != 0xFD13:
        found.append(at + 4 + struct.unpack_from("<I", blob, at)[0])
        at += 4
    return found


def script_starters(zone: bytes) -> tuple[dict[int, tuple[int, int]], dict[int, tuple[int, int]]]:
    """Where each script of a zone is started from, by the script's number, in the map's own tiles: the people who run them, and (second) the trigger
    tiles (the middle of them) and signs, or other background events but a hidden item, that do. A person is the more natural giver, so they are
    looked at first."""
    by_person: dict[int, tuple[int, int]] = {}
    by_place: dict[int, tuple[int, int]] = {}
    signs = struct.unpack_from("<I", zone, 0)[0]
    at = 4 + signs * 20
    people = struct.unpack_from("<I", zone, at)[0]
    for k in range(people):
        person = struct.unpack_from("<16H", zone, at + 4 + 32 * k)
        by_person.setdefault(person[5], (person[12], person[13]))
    at += 4 + people * 32
    at += 4 + struct.unpack_from("<I", zone, at)[0] * 12  # the doors
    triggers = struct.unpack_from("<I", zone, at)[0] if at + 4 <= len(zone) else 0
    for k in range(triggers):
        if at + 4 + 16 * (k + 1) > len(zone):
            break
        # script, x, z, width, height, ...: the tiles it covers
        trigger = struct.unpack_from("<8H", zone, at + 4 + 16 * k)
        by_place.setdefault(trigger[0], (trigger[1] + trigger[3] // 2, trigger[2] + trigger[4] // 2))
    for k in range(signs):
        script, kind, bx, bz = struct.unpack_from("<HHii", zone, 4 + 20 * k)
        if kind != HIDDEN_ITEM_EVENT:
            by_place.setdefault(script, (bx, bz))
    return by_person, by_place


def jumps_into(blob: bytes, starts: set[int]) -> dict[int, set[int]]:
    """For each script of a file (by where it starts), the places in the file that jump or call into it: a GoTo or Call (command 0x16 or 0x1a, then a
    32-bit distance counted from the end of it) or one of the conditional ones (0x1c or 0x1d, a condition byte, then the distance)."""
    found: dict[int, set[int]] = {}
    for at in range(2, len(blob) - 4):
        for back, commands in ((2, (0x16, 0x1a)), (3, (0x1c, 0x1d))):
            if at >= back and struct.unpack_from("<H", blob, at - back)[0] in commands:
                target = at + 4 + struct.unpack_from("<i", blob, at)[0]
                if target in starts:
                    found.setdefault(target, set()).add(at)
    return found


def starter_of(blob: bytes, every: list[int], starts: list[int], runs: tuple[dict, dict], owner: int | None, jumps: dict) -> tuple[int, int] | None:
    """Where the script that begins at `owner` is run from, in the map's own tiles. A person, sign or trigger tile names the script it runs by its
    number (its place in the file, from 1; a few from 10000). A script nobody names is one that another script jumps or calls into, so those are looked
    at next, GIVER_DEPTH steps back at most. `jumps` keeps what was found about the file. None for a script that starts when a map loads or a cutscene
    plays, which no tile names."""
    if owner is None:
        return None
    frontier, looked = [owner], {owner}
    for _ in range(GIVER_DEPTH):
        for start in frontier:
            for known in runs:  # people first, then trigger tiles and signs
                for n, s in enumerate(every):
                    if s == start:
                        for number in (n + 1, FIRST_LOCAL_SCRIPT + n):
                            if number in known:
                                return known[number]
        if "into" not in jumps:
            jumps["into"] = jumps_into(blob, set(starts))
        ahead = []
        for start in frontier:
            for at in jumps["into"].get(start, ()):
                caller = max((s for s in starts if s <= at), default=None)
                if caller is not None and caller not in looked:
                    looked.add(caller)
                    ahead.append(caller)
        if not ahead:
            break
        frontier = ahead
    return None


def read_items(rom: Rom, headers: list[tuple], events: list[bytes], outside: set[int], left: int, top: int,
               width: int, height: int, square_area: dict[tuple[int, int], int] | None = None) -> tuple[list[list], dict[str, str]]:
    """The items lying in the world: [area, x, y, item, count], with x and y null inside a cave or building.

    `square_area` says which area owns each square of the overworld ({(column, line): area number}): an item that several
    zones list at one spot (Jubilife City and Route 202 both list the hidden Stardust; nine items in all) belongs to the area
    that owns the square under it, and only that area keeps it.

    An item on the ground is a person-shaped object whose script is 7000 plus a number. That number picks
    one of the short scripts in one script file, each of which gives an item and how many.
    """
    banks = archive(rom.file("msgdata/pl_msg.narc"))
    item_names = next((lines for lines in (text_bank(blob) for blob in banks if len(blob) > 4 and 400 < struct.unpack_from("<H", blob)[0] < 600)
                       if len(lines) > 213 and lines[1] == "Master Ball"), [])
    scripts = archive(rom.file("fielddata/script/scr_seq.narc"))

    table = script_table

    def gives(blob: bytes, start: int) -> tuple[int, int] | None:
        # SetVar 0x8008 <item>; SetVar 0x8009 <count>
        first, setting, second, other = struct.unpack_from("<HHHH", blob, start)[0], struct.unpack_from("<H", blob, start + 2)[0], struct.unpack_from("<H", blob, start + 6)[0], struct.unpack_from("<H", blob, start + 8)[0]
        if (first, setting, second, other) == (0x28, 0x8008, 0x28, 0x8009):
            return struct.unpack_from("<H", blob, start + 4)[0], struct.unpack_from("<H", blob, start + 10)[0]
        return None

    # The file of item scripts is the one whose first entries all give an item.
    file = next((blob for blob in scripts if len(blob) > 40 and (starts := table(blob)) and len(starts) > 100
                 and all(gives(blob, s) for s in starts[:5])), None)
    if file is None:
        return [], {}
    starts = table(file)
    found: list[list] = []
    seen: set[tuple] = set()

    def inside(entry: list, index: int, rx: int | None, rz: int | None) -> list:
        """An item in a cave or building also says which map it is in and where, as the last of its row: [map, x, y], in tiles of that
        map's own matrix. (The row is [area, x, y, item, count, how, flag, rise, [map, x, y]]; flag and rise are filled in as null.)"""
        if entry[1] is None and index not in outside and rx is not None:
            entry += [None] * (7 - len(entry))
            entry += [None, [index, rx, rz]]
        return entry
    for index, row in enumerate(headers):
        blob = events[row[9]]
        at = 4 + struct.unpack_from("<I", blob, 0)[0] * 20
        for k in range(struct.unpack_from("<I", blob, at)[0]):
            person = struct.unpack_from("<16H", blob, at + 4 + 32 * k)
            number = person[5] - FIRST_ITEM_SCRIPT
            if person[1] != ITEM_BALL or not 0 <= number < len(starts) or not (given := gives(file, starts[number])):
                continue
            x, y = person[12] - left * SQUARE, person[13] - top * SQUARE
            out = index in outside and 0 <= x < width and 0 <= y < height
            # The seventh number is the item's own hide flag: the game sets it when the ball is picked up (event flags 1014-1339).
            entry = [row[10], x if out else None, y if out else None, given[0], given[1], 0, person[4]]
            spot = (row[10], x, y, given[0]) if out else (row[10], index, x, y, given[0])
            if spot not in seen:
                seen.add(spot)
                found.append(inside(entry, index, person[12], person[13]))
    # Berry patches: soft soil is a person with picture 100, whose 8th number picks its row in a table of
    # berries built into one of the game's overlays (a berry, then a count, four bytes each).
    patches = berry_patches(rom)
    if patches:
        for index, row in enumerate(headers):
            blob = events[row[9]]
            at = 4 + struct.unpack_from("<I", blob, 0)[0] * 20
            for k in range(struct.unpack_from("<I", blob, at)[0]):
                person = struct.unpack_from("<16H", blob, at + 4 + 32 * k)
                if person[1] != SOFT_SOIL or person[7] >= len(patches):
                    continue
                x, y = person[12] - left * SQUARE, person[13] - top * SQUARE
                out = index in outside and 0 <= x < width and 0 <= y < height
                found.append(inside([row[10], x if out else None, y if out else None, patches[person[7]], 1, 0], index, person[12], person[13]))
    # Hidden items: an event of type 2 with a script from 8000. The script number picks the entry in a
    # table inside the game's main program that says which item it is.
    hidden = hidden_item_table(rom.program())
    for index, row in enumerate(headers):
        blob = events[row[9]]
        for k in range(struct.unpack_from("<I", blob, 0)[0]):
            script, kind, bx, bz = struct.unpack_from("<HHii", blob, 4 + 20 * k)
            if kind != HIDDEN_ITEM_EVENT or script - FIRST_HIDDEN_SCRIPT not in hidden:
                continue
            item, count = hidden[script - FIRST_HIDDEN_SCRIPT]
            x, y = bx - left * SQUARE, bz - top * SQUARE
            out = index in outside and 0 <= x < width and 0 <= y < height
            spot = (row[10], x, y, item) if out else (row[10], index, x, y, item)
            if spot not in seen:
                seen.add(spot)
                # The seventh number is the item's own flag, set when it is picked up (the table's order is the flags' order).
                found.append(inside([row[10], x if out else None, y if out else None, item, count, 1, FIRST_HIDDEN_FLAG + script - FIRST_HIDDEN_SCRIPT], index, bx, bz))

    # Items people hand over: their script sets item and count in two variables, then calls the common give-item routine (`SetVar 0x8004 <item>`,
    # `SetVar 0x8005 <count>`, then AddItemQuantity). Usually the two sit side by side; a script that talks in between (the Old Rod's) is found by
    # the call that ends it. The script belongs to the zone's script file, so the area is known, and the spot is where the script is run from: a
    # person, a sign or a trigger tile of the zone (a script that another script jumps to is followed back to the one that starts it).
    done: set[tuple] = set()
    for index, row in enumerate(headers):
        number = row[3]
        if number >= len(scripts) or scripts[number] is file:
            continue
        blob = scripts[number]
        every = table(blob)
        starts = sorted(set(every))
        runs = script_starters(events[row[9]])
        jumps: dict = {}
        # One script that gives out many different items is the developers' test menu, not a person's gift: Eterna City's
        # script 10000 gives the Explorer Kit, then Master Ball, Full Restore, fossils, stones and more. Only its first give is real.
        gives = list(GIVE.finditer(blob))
        owners = [max((s for s in starts if s <= m.start()), default=None) for m in gives]
        crowded = {owner for owner in owners if owners.count(owner) >= TEST_MENU_GIVES}
        first_give: dict[int, int] = {}
        for found_at in gives:
            item, count = struct.unpack("<HH", found_at.group(1) + found_at.group(3))
            if not puts_item_in_bag(found_at):
                continue
            if not (1 <= item <= 467 and 1 <= count <= 99) or (row[10], item) in done or (row[10], item) in NEVER_GIVEN:
                continue
            owner = max((s for s in starts if s <= found_at.start()), default=None)
            if owner in crowded and first_give.setdefault(owner, found_at.start()) != found_at.start():
                continue
            done.add((row[10], item))
            where = starter_of(blob, every, starts, runs, owner, jumps)
            x, y = (where[0] - left * SQUARE, where[1] - top * SQUARE) if where else (None, None)
            out = where is not None and index in outside and 0 <= x < width and 0 <= y < height
            found.append(inside([row[10], x if out else None, y if out else None, item, count, 2], index, *(where or (None, None))))

    # Gifts no script of the game hands over in a way that can be read (the Pal Pad comes from a script every Pokémon Center's basement shares), from
    # tools/data/item_sources_platinum.json: an area and no spot.
    if extra := item_sources().get("gifts"):
        area_of = {name: number for number, name in enumerate(location_names(banks))}
        item_of = {name: number for number, name in enumerate(item_names)}
        for one in extra:
            if one["area"] in area_of and one["item"] in item_of and (area_of[one["area"]], item_of[one["item"]]) not in done:
                done.add((area_of[one["area"]], item_of[one["item"]]))
                found.append([area_of[one["area"]], None, None, item_of[one["item"]], one.get("count", 1), 2])

    # The game's unused item numbers are named "???" (Eterna City has a script that mentions one). Not a real item.
    found = [e for e in found if not (0 < e[3] < len(item_names) and set(item_names[e[3]]) <= {"?"})]
    # One spot listed by more than one zone: the area that owns the square there keeps it.
    if square_area:
        spots: dict[tuple, list[list]] = {}
        for e in found:
            if e[1] is not None:
                spots.setdefault((e[1], e[2], e[3], e[5]), []).append(e)
        drop: set[int] = set()
        for (x, y, _, _), entries in spots.items():
            if len({e[0] for e in entries}) > 1:
                owner = square_area.get((x // SQUARE, y // SQUARE))
                keep = next((e for e in entries if e[0] == owner), entries[0])
                drop |= {id(e) for e in entries if e is not keep}
        found = [e for e in found if id(e) not in drop]
    names = {str(n): item_names[n] for n in sorted({e[3] for e in found}) if n and n < len(item_names)}
    return found, names


FIRST_TM_ITEM = 328  # the item number of TM01; the 92 TMs run on, and the 8 HMs follow
FIRST_HM_ITEM = 420


def machine_moves(program: bytes, move_count: int) -> list[int]:
    """The move each TM and then each HM teaches, in order (92 TMs, 8 HMs): a table of 100 different move
    numbers in the main program, found as the last 100 of a run of numbers that are all moves."""
    values = np.frombuffer(program[:len(program) // 2 * 2], "<u2")
    good = (values >= 1) & (values <= move_count)
    found = []
    start = 0
    for at in range(len(values) + 1):
        if at < len(values) and good[at]:
            continue
        if at - start >= 100:
            window = values[at - 100:at]
            if len(set(window.tolist())) >= 98:
                found.append([int(move) for move in window])
        start = at + 1
    return found[0] if len(found) == 1 else []


def hidden_item_table(program: bytes) -> dict[int, tuple[int, int]]:
    """The hidden items by script number: {number: (item, count)}.

    Each entry is eight bytes: item, count, how close you must be, two bytes of padding and the number
    (which is also the item's own flag). The table is the one place in the program where a long run of
    these has numbers counting up from 0.
    """
    def entry(at: int) -> tuple[int, int, int, int] | None:
        item, count, reach, pad, number = struct.unpack_from("<HBBHH", program, at)
        return (item, count, reach, number) if 1 <= item <= 467 and 1 <= count <= 9 and reach <= 2 and pad == 0 else None

    for at in range(0, len(program) - 8 * 64, 4):
        first = [entry(at + 8 * i) for i in range(6)]
        if all(one and one[3] == i for i, one in enumerate(first)):
            table: dict[int, tuple[int, int]] = {}
            i = 0
            while at + 8 * i + 8 <= len(program) and (one := entry(at + 8 * i)):
                table.setdefault(one[3], (one[0], one[1]))
                i += 1
            return table if len(table) > 200 else {}
    return {}


SOFT_SOIL = 100
BERRY_TABLE_OVERLAY = 57
BERRY_TABLE_AT = 0x220
BERRY_PATCHES = 118


def berry_patches(rom: Rom) -> list[int]:
    """The berry each soft soil patch starts with, by patch number (empty when the table isn't where it should be)."""
    table_at, table_size = struct.unpack_from("<II", rom.data, 0x50)
    for k in range(table_size // 32):
        entry = struct.unpack_from("<8I", rom.data, table_at + 32 * k)
        if entry[0] != BERRY_TABLE_OVERLAY or entry[7] >> 24:
            continue
        start, end = rom._files[entry[6]]
        blob = rom.data[start:end]
        rows = [struct.unpack_from("<H", blob, BERRY_TABLE_AT + 4 * i)[0] for i in range(BERRY_PATCHES)
                if BERRY_TABLE_AT + 4 * i + 2 <= len(blob)]
        return rows if len(rows) == BERRY_PATCHES and all(149 <= berry <= 212 for berry in rows) else []
    return []



def class_genders(program: bytes, count: int) -> list[int] | None:
    """Whether each trainer class is male (0), female (1) or neither (2): a table of one byte per class in the main program,
    found by how it starts (Player, Player, Youngster, Lass, Camper, Picnicker, Bug Catcher, Aroma Lady...)."""
    start = bytes([0, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 1, 1, 2, 0])
    at = program.find(start)
    return list(program[at:at + count]) if at >= 0 and program.find(start, at + 1) < 0 else None


def trainer_personality(trainer: int, trclass: int, species: int, level: int, difficulty: int, female: bool) -> int:
    """The personality value of a trainer's Pokémon in Generation 4. Nothing about it is random: the game seeds its
    random number generator with the Pokémon's difficulty byte, level and species and the trainer's number, steps it once for
    each number of the trainer's class, and shifts the result up a byte, with 120 (a female class) or 136 below it.
    Its nature is that value modulo 25, and an even value always gives the Pokémon its first ability."""
    rnd = seed = (difficulty + level + species + trainer) & 0xFFFFFFFF
    for _ in range(trclass):
        seed = (seed * 0x41C64E6D + 0x6073) & 0xFFFFFFFF
        rnd = seed >> 16
    return ((rnd << 8) + (120 if female else 136)) & 0xFFFFFFFF


def read_trainers(rom: Rom, headers: list[tuple], events: list[bytes], place: list[str], name_id: dict) -> dict:
    """Every trainer that stands somewhere in the game, with the Pokémon they carry."""
    trdata = archive(rom.file("poketool/trainer/trdata.narc"))
    trpoke = archive(rom.file("poketool/trainer/trpoke.narc"))
    banks = archive(rom.file("msgdata/pl_msg.narc"))
    classes = next((lines for lines in (text_bank(blob) for blob in banks if len(blob) > 4 and struct.unpack_from("<H", blob)[0] < 300)
                    if "Lass" in lines and "Youngster" in lines), [])
    names = next((lines for lines in (text_bank(blob) for blob in banks
                                      if len(blob) > 4 and struct.unpack_from("<H", blob)[0] == len(trdata))
                  if "Roark" in lines), [])
    if not classes or not names:
        return {"classes": [], "classIds": [], "places": [], "list": [], "milestones": [], "review": {}, "names": {"moves": {}, "items": {}, "abilities": {}}}

    # A trainer on the map is a person whose script is 3000 plus their number.
    where: dict[int, str] = {}
    seen_at: dict[int, set] = {}
    for index, row in enumerate(headers):
        if place[index] == "Mystery Zone":
            continue
        blob = events[row[9]]
        at = 4 + struct.unpack_from("<I", blob, 0)[0] * 20
        count = struct.unpack_from("<I", blob, at)[0]
        for k in range(count):
            person = struct.unpack_from("<16H", blob, at + 4 + 32 * k)
            if person[3] == 1 and 3000 <= person[5] < 3000 + len(trdata):
                where.setdefault(person[5] - 3000, name_id[row[10]])
                seen_at.setdefault(person[5] - 3000, set()).add(name_id[row[10]])

    # Key trainers start some battles from scripts, so they may not stand anywhere on the map.
    key_ids = [number for number in range(min(FIRST_REMATCH, len(trdata)))
               if names[number].strip() and (classes[trdata[number][1]] in KEY_CLASSES or number in EXTRA_KEY_IDS)]
    # Only one version of each of the rival's fights is a milestone; the others are its variants.
    key_ids = sorted(set(key_ids) | EXTRA_KEY_IDS | {numbers[0] for numbers in RIVAL_FIGHTS.values()})
    guessed: set[int] = set()
    for number in key_ids:
        if number not in where and names[number] not in KEY_PLACES and number not in SCRIPTED_PLACES and number not in RIVAL_PLACES:
            guessed.add(number)
        where.setdefault(number, KEY_PLACES.get(names[number], "Team Galactic"))
        if names[number] in KEY_PLACES:
            where[number] = KEY_PLACES[names[number]]
    where.update(SCRIPTED_PLACES)
    where.update(RIVAL_PLACES)

    places = sorted({where[number] for number in where})

    # What each Pokémon knows and holds. A trainer's moves are listed in their data, or else are the last
    # four the Pokémon learns by its level; its ability comes from the slot the trainer's data names.
    game_data = GameData()._data
    item_names = next((lines for lines in (text_bank(blob) for blob in banks if len(blob) > 4 and 400 < struct.unpack_from("<H", blob)[0] < 600)
                       if len(lines) > 213 and lines[1] == "Master Ball"), [])
    personal = archive(rom.file("poketool/personal/pl_personal.narc"))
    learnsets = archive(rom.file("poketool/personal/wotbl.narc"))

    def learned_moves(species: int, level: int) -> list[int]:
        known: list[int] = []
        data = learnsets[species] if species < len(learnsets) else b""
        for at in range(0, len(data) - 1, 2):
            value = struct.unpack_from("<H", data, at)[0]
            if value == 0xFFFF:
                break
            move, learned_at = value & 0x1FF, value >> 9
            if learned_at <= level and move not in known:
                known.append(move)
                if len(known) > 4:
                    known.pop(0)
        return known + [0] * (4 - len(known))

    genders = class_genders(rom.program(), len(classes))
    used_classes: dict[int, int] = {}
    rows = []
    used_moves: set[int] = set()
    used_items: set[int] = set()
    used_abilities: set[int] = set()
    for number in sorted(where):
        data, party = trdata[number], trpoke[number]
        count = data[3]
        if not count or not names[number].strip():
            continue
        size = len(party) // count
        mons = []
        for i in range(count):
            base = i * size
            species = struct.unpack_from("<H", party, base + 4)[0] & 0x3FF
            level = struct.unpack_from("<H", party, base + 2)[0]
            at, item, moves = base + 6, 0, None
            if data[0] & 2:
                item = struct.unpack_from("<H", party, at)[0]
                at += 2
            if data[0] & 1:
                moves = list(struct.unpack_from("<4H", party, at))
            moves = moves if moves is not None else learned_moves(species, level)
            slot = party[base + 1] >> 4
            # Its nature comes from the personality value, which the game works out from the trainer, never at random.
            pid = trainer_personality(number, data[1], species, level, party[base], bool(genders and data[1] < len(genders) and genders[data[1]] == 1)) if genders else None
            if species < len(personal):
                # A hack may name the ability slot; otherwise it follows the personality value (always the first, since it is even).
                first, second = personal[species][22], personal[species][23]
                ability = personal[species][21 + slot] if slot in (1, 2) else (second if pid is not None and pid & 1 and second else first)
            else:
                ability = 0
            mons.append([species, level, moves, item, ability] + ([pid % 25] if pid is not None else []))
            used_moves.update(move for move in moves if move)
            if item:
                used_items.add(item)
            if ability:
                used_abilities.add(ability)
        cls = used_classes.setdefault(data[1], len(used_classes))
        rows.append([number, cls, RIVAL_NAME if number in RIVAL_PLACES else names[number], places.index(where[number]), mons])
    # A double battle is one fight: both trainers' Pokémon go on the first one's sheet.
    pairs: dict[str, list[int]] = {}
    for first, second in DOUBLE_BATTLES.items():
        one = next((r for r in rows if r[0] == first), None)
        other = next((r for r in rows if r[0] == second), None)
        if one and other:
            pairs[str(first)] = [other[1], len(one[4])]
            one[2] = f"{one[2]} & {other[2]}"
            one[4] = one[4] + other[4]
            rows.remove(other)
    class_names = [""] * len(used_classes)
    for original, index in used_classes.items():
        # "Pokémon Breeder" is stored with two special letters (PK, MN) the text reader doesn't know.
        class_names[index] = "Rival" if original == RIVAL_CLASS else classes[original].replace("\ufffd\ufffd ", "Pokémon ", 1)
    # In the order the story gets to them: the Pokémon they carry get stronger as it goes.
    top = {row[0]: max(mon[1] for mon in row[4]) for row in rows}
    milestones = sorted((number for number in key_ids if number in top and number not in DOUBLE_BATTLES.values()), key=lambda number: (top[number], number))

    # Places that need a second look. A trainer is flagged if the game puts them in more than one
    # place, if their place had to be guessed, or if their Pokémon are far stronger or weaker than
    # everyone else's there.
    review: dict[str, str] = {}
    for number in guessed - set(SCRIPTED_PLACES):
        review[str(number)] = "No spot on the map: the place is a guess."
    for number, spots in seen_at.items():
        if len(spots) > 1 and number in top and number not in SCRIPTED_PLACES:
            review[str(number)] = "The game puts them in several places: " + ", ".join(sorted(spots)) + "."
    by_place: dict[str, list[int]] = {}
    for row in rows:
        by_place.setdefault(places[row[3]], []).append(top[row[0]])
    for row in rows:
        levels = sorted(by_place[places[row[3]]])
        median = levels[len(levels) // 2]
        if str(row[0]) not in review and len(levels) >= 3 and abs(top[row[0]] - median) >= 20 and row[0] not in KEY_PLACE_IDS:
            review[str(row[0])] = f"Level {top[row[0]]} is far from the {median} typical of {places[row[3]]}."
    return {"classes": class_names, "classIds": list(used_classes),
            # The story's people play an intro when the battle opens (nds_sprites.class_animation): the game's number for the class, then how to play its sheet.
            "anims": {str(number): info for number, (_, info) in trainer_animations(rom).items() if number in used_classes},
            "places": [PLACE_LABELS.get(p, p) for p in places], "list": rows,
            "milestones": milestones, "review": review, "pairs": pairs,
            # A fight with three versions: the milestone's number, then all three (by Barry's starter: Turtwig's line, Chimchar's, Piplup's).
            "variants": {str(numbers[0]): list(numbers) for numbers in RIVAL_FIGHTS.values()},
            # For each place above: the name of the map marker that shows it.
            "spots": {PLACE_LABELS.get(p, p): p for p in places if p in PLACE_LABELS or p in EXTRA_MARKERS},
            # The names of the moves, items and abilities the Pokémon above use, by number.
            "names": {
                # Each move as [name, type, category, power or None].
                "moves": {str(n): [game_data["moves"][str(n)], game_data["move_info"][str(n)][0], game_data["move_info"][str(n)][1],
                                   game_data["move_info"][str(n)][3]]
                          for n in sorted(used_moves) if str(n) in game_data["moves"] and str(n) in game_data["move_info"]},
                "items": {str(n): item_names[n] for n in sorted(used_items) if n < len(item_names)},
                "abilities": {str(n): game_data["abilities"][str(n)] for n in sorted(used_abilities) if str(n) in game_data["abilities"]},
            }}


def make_tileset(world: Image.Image, have: list, side: int, tile: int, columns: int = 128) -> tuple[bytes, dict]:
    """Every game tile that appears at least twice in the picture of the world, most common first, as
    one sheet. It is the palette the map editor paints with. A tile seen once belongs to one spot and
    can still be copied from the map."""
    pixels = np.asarray(world.convert("RGB"))
    chunks = []
    for x, y in have:
        square = pixels[y * side:(y + 1) * side, x * side:(x + 1) * side]
        if square.shape[:2] == (side, side):
            chunks.append(square.reshape(side // tile, tile, side // tile, tile, 3).transpose(0, 2, 1, 3, 4).reshape(-1, tile * tile * 3))
    every = np.ascontiguousarray(np.concatenate(chunks))
    keys = every.view(np.dtype((np.void, every.shape[1]))).ravel()
    _, first, counts = np.unique(keys, return_index=True, return_counts=True)
    keep = np.nonzero(counts >= 2)[0]
    order = keep[np.lexsort((first[keep], -counts[keep]))]
    chosen = every[first[order]]
    rows = -(-len(chosen) // columns)
    sheet = np.zeros((rows * columns, tile, tile, 3), np.uint8)
    sheet[:len(chosen)] = chosen.reshape(-1, tile, tile, 3)
    sheet = sheet.reshape(rows, columns, tile, tile, 3).transpose(0, 2, 1, 3, 4).reshape(rows * tile, columns * tile, 3)
    out = io.BytesIO()
    Image.fromarray(sheet).save(out, "PNG", optimize=True)
    return out.getvalue(), {"tile": tile, "columns": columns, "count": int(len(chosen))}


def trainer_animations(rom: Rom) -> dict[int, tuple]:
    """The intro of every trainer class that has one, by the class's number: (the PNG of the sheet of its cells, how to play it). See nds_sprites.class_animation.
    `v` in how to play it names the sheet's contents: pictures are kept by browsers for good, so a changed sheet must have another address."""
    from nds_sprites import class_animation

    files = archive(rom.file("poketool/trgra/trfgra.narc"))
    found = {}
    for number in range(len(files) // 5):
        one = class_animation(files, number)
        if one is not None:
            sheet, info = one
            out = io.BytesIO()
            Image.fromarray(sheet).save(out, "PNG", optimize=True)
            info["v"] = hashlib.sha1(out.getvalue()).hexdigest()[:8]
            found[number] = (out.getvalue(), info)
    return found


def trainer_animation_pictures(rom: Rom) -> dict[str, bytes]:
    """The sheet of cells of every trainer class that has an intro (`trainers/<class>-anim.png`), for the pack's pictures."""
    return {f"trainers/{number}-anim.png": data for number, (data, _) in trainer_animations(rom).items()}


def trainer_pictures(rom: Rom) -> dict[str, bytes]:
    """A battle sprite and a head icon for every trainer class, as PNGs with see-through backgrounds, and the sheet of each intro."""
    from nds_sprites import class_sprite, head_icon

    files = archive(rom.file("poketool/trgra/trfgra.narc"))
    pictures: dict[str, bytes] = {}
    pictures.update(trainer_animation_pictures(rom))
    for number in range(len(files) // 5):
        sprite = class_sprite(files, number)
        if sprite is None:
            continue
        for name, image in ((f"trainers/{number}.png", sprite), (f"trainers/{number}-icon.png", head_icon(sprite))):
            out = io.BytesIO()
            Image.fromarray(image).save(out, "PNG", optimize=True)
            pictures[name] = out.getvalue()
    return pictures


def main_piece(points: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """The biggest group of ground tiles that join up, allowing for gaps of a tile or two."""
    left = set(points)
    best: list[tuple[int, int]] = []
    while left:
        start = left.pop()
        piece, queue = [start], deque([start])
        while queue:
            x, y = queue.popleft()
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    near = (x + dx, y + dy)
                    if near in left:
                        left.discard(near)
                        piece.append(near)
                        queue.append(near)
        if len(piece) > len(best):
            best = piece
    return best


def is_bent_route(name: str, squares: list) -> bool:
    """A route whose squares bend (an L, a curve: three or more, fewer than the box round them)."""
    if not re.match(r"^(Sea )?Route \d+$", name) or len(squares) < 3:
        return False
    xs, ys = [q[0] for q in squares], [q[1] for q in squares]
    return len(squares) < (max(xs) - min(xs) + 1) * (max(ys) - min(ys) + 1)


def bend_square(squares: list) -> tuple[int, int] | None:
    """The square where a bent route turns: one with a neighbour to the side and one above or below (the corner of an L). A route that
    turns twice (an S) has two; the one nearest the middle of the route is taken. None if no square of it is a corner."""
    cells = {tuple(q) for q in squares}
    corners = [(x, y) for x, y in cells
               if ((x - 1, y) in cells or (x + 1, y) in cells) and ((x, y - 1) in cells or (x, y + 1) in cells)]
    if not corners:
        return None
    middle = (sum(x for x, _ in cells) / len(cells), sum(y for _, y in cells) / len(cells))
    return min(corners, key=lambda cell: (math.dist(cell, middle), cell))


def build(path: str, draw: bool = True, vanilla: str | None = None) -> tuple[dict, dict[str, bytes]]:
    rom = Rom(path)
    layout_file = Path(__file__).parent / "data" / f"layout_{GAME}.json"
    # Where whole parts of the map sit, when they were placed by hand instead of by the builder.
    layout = json.loads(layout_file.read_text(encoding="utf-8")) if layout_file.exists() else {}
    need = ["fielddata/encountdata/pl_enc_data.narc", "fielddata/mapmatrix/map_matrix.narc",
            "fielddata/land_data/land_data.narc", "fielddata/eventdata/zone_event.narc",
            "fielddata/maptable/mapname.bin", "msgdata/pl_msg.narc", "fielddata/build_model/build_model.narc",
            "fielddata/areadata/area_data.narc"]
    missing = [name for name in need if name not in rom.paths]
    if missing:
        raise SystemExit(f"This doesn't look like Platinum or a hack of it (missing {missing[0]}).")

    names = location_names(archive(rom.file("msgdata/pl_msg.narc")))
    raw = rom.file("fielddata/maptable/mapname.bin")
    map_count = len(raw) // 16
    encounters = archive(rom.file("fielddata/encountdata/pl_enc_data.narc"))
    matrices = archive(rom.file("fielddata/mapmatrix/map_matrix.narc"))
    terrain = archive(rom.file("fielddata/land_data/land_data.narc"))
    events = archive(rom.file("fielddata/eventdata/zone_event.narc"))
    headers = map_headers(rom.program(), map_count, len(matrices), len(encounters), len(events), len(names))
    place = [names[row[10]] for row in headers]
    nowhere = "Mystery Zone"

    # --- the overworld -----------------------------------------------------------
    grid = matrix_grid(matrices[0])
    grid_w, grid_h, grid_maps, grid_land = grid
    squares = {(i % grid_w, i // grid_w): file for i, file in enumerate(grid_land) if file != 0xFFFF and file < len(terrain)}
    # Squares with no name of their own can still hold scenery such as mountains.
    owner = {pos: grid_maps[pos[1] * grid_w + pos[0]] for pos in squares if place[grid_maps[pos[1] * grid_w + pos[0]]] != nowhere}
    left, right = min(x for x, _ in squares), max(x for x, _ in squares)
    top, bottom = min(y for _, y in squares), max(y for _, y in squares)
    cols, lines = right - left + 1, bottom - top + 1

    walkable = np.zeros((lines * SQUARE, cols * SQUARE), np.uint8)
    for (gx, gy), file in squares.items():
        values = np.frombuffer(terrain[file], "<u2", 1024, 16).reshape(SQUARE, SQUARE)
        walkable[(gy - top) * SQUARE:(gy - top + 1) * SQUARE, (gx - left) * SQUARE:(gx - left + 1) * SQUARE] = (values & 0x8000) == 0

    # The picture is tilted (TILT), so ground at a height h is drawn h * TILT / 16 tiles higher up the page than its flat tile (a cave
    # mouth on a cliff 112 units up is drawn three tiles above its door, the Thunderbolt TM on its stairs two). Positions the page draws
    # as discs and badges over the picture (items, shops, cave doors) are moved up by that much so they sit on what they mark.
    ground_at: dict[int, np.ndarray] = {}

    def ground_rise(file: int, x: int, y: int) -> int:
        """How many tiles up the picture the ground at the tile (x, y) of a land file is drawn."""
        if file == 0xFFFF or file >= len(terrain):
            return 0
        if file not in ground_at:
            ground_at[file] = ground_heights(land_model(terrain, file))
        return int(round(TILT * float(ground_at[file][y, x]) / 16))

    def rise_at(x: int, y: int) -> int:
        """How many tiles up the picture the ground at the tile (x, y) of the pack is drawn."""
        column, line = x // SQUARE, y // SQUARE
        if not (0 <= column < cols and 0 <= line < lines):
            return 0
        return ground_rise(grid_land[(line + top) * grid_w + column + left], x % SQUARE, y % SQUARE)

    def lifted(spot) -> list[int]:
        return [int(spot[0]), max(int(spot[1]) - rise_at(int(spot[0]), int(spot[1])), 0)]

    # The doors of every map, and the rooms (the maps that are not on the overworld: their pictures, labels and doors; see tools/map_rooms.py).
    warps = map_rooms.Warps(events, headers, map_count)
    interiors = map_rooms.Interiors(headers, warps, lambda matrix: matrix_grid(matrices[matrix]), ground_rise)
    # What the game's own source calls each map, for the rooms' labels (a game or hack the list does not fit has labels of the kind "Room 3").
    consts = map_rooms.load_names(GAME)
    if len(consts) < map_count:
        consts = []

    def landing(warp: map_rooms.Warp) -> list[int]:
        """The room a door opens into and where you arrive in it: [map, x, y] (just [map] if that is not known)."""
        return [warp.to, *(interiors.arrival(warp) or [])]

    # --- areas -------------------------------------------------------------------
    name_id = {headers[i][10]: place[i] for i in range(map_count)}
    areas: dict[int, dict] = {}

    def area(number: int) -> dict:
        return areas.setdefault(number, {"id": number, "name": name_id[number], "squares": [], "at": None,
                                         "inside": False, "tables": []})

    for (gx, gy), one in sorted(owner.items(), key=lambda item: (item[0][1], item[0][0])):
        area(headers[one][10])["squares"].append([gx - left, gy - top])
    for entry in areas.values():
        # Its label sits in the middle of the ground you can walk on.
        points = [(x, y) for sx, sy in entry["squares"]
                  for y, x in zip(*np.nonzero(walkable[sy * SQUARE:(sy + 1) * SQUARE, sx * SQUARE:(sx + 1) * SQUARE] == 1))
                  for x, y in [(sx * SQUARE + int(x), sy * SQUARE + int(y))]]
        xs, ys = [q[0] for q in entry["squares"]], [q[1] for q in entry["squares"]]
        if len(entry["squares"]) <= 4 and len(entry["squares"]) == (max(xs) - min(xs) + 1) * (max(ys) - min(ys) + 1):
            # A town that fills a whole block of squares: the middle of the block.
            entry["at"] = [round((min(xs) + max(xs) + 1) * SQUARE / 2), round((min(ys) + max(ys) + 1) * SQUARE / 2)]
        elif points:
            # Routes come in pieces. The label goes in the middle of the biggest one.
            piece = main_piece(points)
            cx, cy = sum(p[0] for p in piece) / len(piece), sum(p[1] for p in piece) / len(piece)
            entry["at"] = list(min(piece, key=lambda p: (p[0] - cx) ** 2 + (p[1] - cy) ** 2))
            # A route whose squares bend (an L, a curve: fewer squares than the box round them) is marked in the middle of the square where it
            # bends, on the walkable tile of that square nearest its middle.
            if is_bent_route(entry["name"], entry["squares"]) and (bend := bend_square(entry["squares"])):
                BENT_ROUTES.add(entry["name"])
                middle = (bend[0] * SQUARE + SQUARE // 2, bend[1] * SQUARE + SQUARE // 2)
                inside = [p for p in points if p[0] // SQUARE == bend[0] and p[1] // SQUARE == bend[1]]
                entry["at"] = list(min(inside, key=lambda p: math.dist(p, middle)) if inside else middle)
        else:
            sx, sy = entry["squares"][0]
            entry["at"] = [sx * SQUARE + SQUARE // 2, sy * SQUARE + SQUARE // 2]

    # Caves and buildings aren't on the overworld. Following doors outward finds
    # where each is entered from.
    outside = set(owner.values())
    entrances: dict[int, list[tuple[int, int]]] = {}
    # Every door from the overworld into a place, by the place's number (a place with several, like Mt. Coronet, is marked at each), and the
    # door (a `Warp`) standing at each of those spots, which says the room it opens into and where in it you arrive.
    direct_doors: dict[int, list[tuple[int, int]]] = {}
    leads: dict[tuple[int, int], map_rooms.Warp] = {}
    # One door can open into the rooms of several places, the game picking one by how far you have got (Route 214's cave: the short and the long
    # Ruin Maniac Cave and the Maniac Tunnel are three maps behind one door), so each place also keeps the door that opens into it.
    lead_of: dict[tuple[int, tuple[int, int]], map_rooms.Warp] = {}
    queue = deque()
    for index in sorted(outside):
        for warp in warps.exits(index):
            spot = (warp.x - left * SQUARE, warp.z - top * SQUARE)
            if warp.to not in outside and place[warp.to] != nowhere:
                entrances.setdefault(headers[warp.to][10], []).append(spot)
                direct_doors.setdefault(headers[warp.to][10], []).append(spot)
                leads.setdefault(spot, warp)
                lead_of.setdefault((headers[warp.to][10], spot), warp)
            queue.append((warp.to, spot, index))
    visited = set(outside)
    # Where on the overworld each inside map is entered from (a shop's marker goes there), which map's door it was first reached through,
    # and the order they were reached in.
    door_of: dict[int, tuple[int, int]] = {}
    parent_map: dict[int, int] = {}
    bfs_order: list[int] = []
    while queue:
        index, spot, via = queue.popleft()
        if index in visited:
            continue
        visited.add(index)
        door_of[index] = spot
        parent_map[index] = via
        bfs_order.append(index)
        if place[index] != nowhere and headers[index][10] not in areas:
            entrances.setdefault(headers[index][10], [spot])
        for warp in warps.exits(index):
            queue.append((warp.to, spot, index))

    for number, spots in entrances.items():
        if number in areas and areas[number]["squares"]:
            continue
        entry = area(number)
        inside = [s for s in spots if 0 <= s[0] < cols * SQUARE and 0 <= s[1] < lines * SQUARE]
        if inside:
            # Something with many doors, like a mountain, sits in the middle of them.
            spread = max(math.dist(a, b) for a in inside for b in inside)
            middle = (sum(p[0] for p in inside) / len(inside), sum(p[1] for p in inside) / len(inside))
            if spread > 48 and entry["name"] == "Mt. Coronet":
                entry["at"] = [round(middle[0]), round(middle[1])]
            else:
                # Marked at a door you really can enter by.
                entry["at"] = list(min(inside, key=lambda s: math.dist(s, middle)) if spread > 48 else inside[0])
            entry["inside"] = True

    # The middle of Mt. Coronet has no overworld of its own. The empty block of
    # squares its doors face is drawn as mountain, and its name sits in the middle.
    drawn = {(x - left, y - top) for x, y in squares}
    rock: set = set()
    # The middle of the mountain's block of rock, in tiles, where Spear Pillar's platform is laid and its marker stands (see layout "terrain.summit").
    summit_center: tuple[int, int] | None = None
    mountain = next((a for a in areas.values() if a["name"] == "Mt. Coronet" and a["inside"] and not a["squares"]), None)
    if mountain:
        start = (int(mountain["at"][0]) // SQUARE, int(mountain["at"][1]) // SQUARE)
        queue = deque([start])
        while queue:
            x, y = queue.popleft()
            if (x, y) in rock or (x, y) in drawn or not (0 <= x < cols and 0 <= y < lines):
                continue
            rock.add((x, y))
            queue.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])
        # A block that leaks out to the sea is not walled in, so give up on it.
        if any(x in (0, cols - 1) or y in (0, lines - 1) for x, y in rock) or len(rock) > 80:
            rock = set()
        if rock:
            # Nameless filler squares inside its span are part of the same mountain.
            xs, ys = [x for x, _ in rock], [y for _, y in rock]
            rock |= {(x - left, y - top) for (x, y) in squares if (x, y) not in owner
                     and min(xs) - 1 <= x - left <= max(xs) + 1 and min(ys) <= y - top <= max(ys)}
        if rock:
            middle = [round((sum(x for x, _ in rock) / len(rock) + 0.5) * SQUARE),
                      round((sum(y for _, y in rock) / len(rock) + 0.5) * SQUARE)]
            mountain["at"] = [middle[0], middle[1] + 40]
            summit_center = (middle[0], middle[1])

    # A place with no door of its own on the overworld, reached only through another place's rooms (Spear Pillar from Mt. Coronet, the
    # Battle Frontier's five facilities from its hall, Old Chateau from Eterna Forest), is a part of that place: it has no marker on the
    # overworld (it would only be spread round its parent's door, where it does not belong) and is found in its parent's sub-maps.
    sub_of: dict[int, int] = {}
    for number, entry in areas.items():
        if entry["squares"] or number in direct_doors:
            continue
        own = [m for m in bfs_order if headers[m][10] == number]
        if not own:
            continue
        via = parent_map[own[0]]
        while via not in outside and (place[via] == nowhere or headers[via][10] == number):
            via = parent_map[via]
        if via not in outside and headers[via][10] in areas:
            sub_of[number] = headers[via][10]
    unplaced = [areas[n]["name"] for n, entry in sorted(areas.items()) if entry["inside"] and not entry["squares"] and n not in direct_doors and n not in sub_of]
    if unplaced:
        print("Reached only through other maps, with no parent place found (kept with a marker of their own):", ", ".join(unplaced))
    if sub_of:
        print("Parts of other places, with no marker of their own:", ", ".join(f"{areas[n]['name']} (in {areas[p]['name']})" for n, p in sorted(sub_of.items())))

    # Two places entered from one spot would sit on top of each other: spread them out. (Where each marker stood before that is kept:
    # it is on a door, and that door is not one of the place's other entrances.)
    home = {a["id"]: tuple(a["at"]) for a in areas.values() if a["inside"] and a["at"]}
    placed = [a["at"] for a in areas.values() if a["squares"] and a["at"]]
    for entry in sorted((a for a in areas.values() if a["inside"] and a["id"] not in sub_of), key=lambda a: a["id"]):
        x, y = entry["at"]
        for turn in range(40):
            if all(math.dist((x, y), other) >= 9 for other in placed):
                break
            angle, reach = turn * 2.4, 5 + 2 * turn
            x, y = entry["at"][0] + reach * math.cos(angle), entry["at"][1] + reach * math.sin(angle)
        entry["at"] = [round(x), round(y)]
        placed.append(entry["at"])

    # --- encounters ----------------------------------------------------------------
    # `table_of`: which of its area's tables (`areas[].tables`) each map uses, so a room can show its own.
    table_of: dict[int, int] = {}
    for index, row in enumerate(headers):
        if row[8] == 0xFFFF or place[index] == nowhere:
            continue
        table = encounter_table(encounters[row[8]])
        entry = area(row[10])
        if table and table not in entry["tables"]:
            entry["tables"].append(table)
        if table:
            table_of[index] = entry["tables"].index(table)

    # --- trainers: who they are, where they stand and what they carry ---------------------
    trainers = read_trainers(rom, headers, events, place, name_id)
    items, found_items = read_items(rom, headers, events, outside, left, top, cols * SQUARE, lines * SQUARE,
                                    {(gx - left, gy - top): headers[one][10] for (gx, gy), one in owner.items()})
    # The notes of items are keyed by area, item, x and y: where an item has moved (a gift now at the person who gives it, a gym's rooms in the gym), its
    # note comes along.
    note_key = lambda row: f"{row[0]}:{row[3]}:{'-' if row[1] is None else row[1]}:{'-' if row[2] is None else row[2]}"
    first_key = {id(row): note_key(row) for row in items}
    # How many tiles up the picture each item on the overworld is drawn: the eighth number of its row ([area, x, y, item, count, how,
    # flag, rise]), so the keys the notes use (area, item, x and y) do not change.
    for row in items:
        if row[1] is not None and (rise := rise_at(row[1], row[2])):
            row += [None] * (7 - len(row))
            row.append(rise)
    # --- rooms: every map that is not on the overworld ----------------------------------------------------------------------
    # Each has a matrix of its own (a few squares), which the same renderer draws: one picture per matrix (`sub_<matrix>.png`), the maps that
    # share it saying where their own doors are. Every named map is kept (a cave, a tower, a house, a shop: any may hold an item) except the
    # ones the game itself marks as left over (a third floor of a house that has two), unless they hold an item or wild Pokémon.
    with_items = {row[8][0] for row in items if len(row) > 8 and row[8]}
    kept_maps = [i for i in range(map_count)
                 if headers[i][2] != 0 and i not in outside and place[i] != nowhere
                 and (not (consts and map_rooms.is_leftover(consts[i])) or i in with_items or headers[i][8] != 0xFFFF)]
    for index in kept_maps:
        # A place the doors never reach (Distortion World, the Hall of Origin) still has an area, so its rooms and items have somewhere to be.
        if headers[index][10] not in areas:
            area(headers[index][10])["inside"] = True
    for row in items:
        if len(row) > 8 and row[8]:
            row[7] = interiors.rise(*row[8]) or None
    labels: dict[int, str] = {}
    if consts:
        of_place: dict[int, dict[int, str]] = {}
        for index in kept_maps:
            of_place.setdefault(headers[index][10], {})[index] = consts[index]
        for number, group in of_place.items():
            labels.update(map_rooms.room_names(group, name_id[number]))
        # Where the game's own name for a map says too little (the three stages of the cave on Route 214), the layout words it.
        for const, text in layout.get("submaps", {}).get("labels", {}).items():
            for index in (i for i in kept_maps if consts[i] == const):
                labels[index] = text
    submaps = []
    for index in kept_maps:
        submap = interiors.room(index, labels.get(index))
        if index in table_of:
            submap["table"] = table_of[index]
        submaps.append(submap)
    # A building is the rooms of one place that doors join: a Pokémon Center's floors, a cave's, a gym's. A house beside a cave is another building.
    building_of = map_rooms.group_buildings(headers, warps, set(kept_maps))
    by_building: dict[int, list[int]] = {}
    for submap in submaps:
        submap["building"] = building_of[submap["id"]]
        by_building.setdefault(submap["building"], []).append(submap["id"])
    print(f"Rooms: {len(submaps)} maps of {len({s['area'] for s in submaps})} places, {len({s['matrix'] for s in submaps})} pictures "
          f"({sum(s['w'] * s['h'] for s in {s['matrix']: s for s in submaps}.values())} squares)")

    # What each TM and HM teaches, and that move's type, so a TM is named and coloured by its move.
    machines: dict[str, list[str]] = {}
    gd = GameData()._data
    machine_list = machine_moves(rom.program(), len(gd["moves"]))
    for index, move in enumerate(machine_list):
        item = FIRST_TM_ITEM + index if index < 92 else FIRST_HM_ITEM + index - 92
        if str(move) in gd["moves"] and str(move) in gd["move_info"]:
            machines[str(item)] = [gd["moves"][str(move)], gd["move_info"][str(move)][0]]

    # --- gifts, static Pokémon, trades and the like (tools/fetch_special_encounters.py) ---
    kinds = {"gift": "Gift", "gift-egg": "Egg", "static": "Static", "npc-trade": "Trade", "honey-tree": "Honey tree", "daily": "Daily"}
    special_file = Path(__file__).parent / "data" / "special_platinum.json"
    # What an NPC's trade Pokémon holds is fixed by the game (fielddata/pokemon_trade/fld_trade.narc: 20 numbers each; the species is the
    # first and the held item the sixteenth). Platinum: Abra holds an Oran Berry, not what a wild Abra may.
    trade_items: dict[int, int] = {}
    if "fielddata/pokemon_trade/fld_trade.narc" in rom.paths:
        for blob in archive(rom.file("fielddata/pokemon_trade/fld_trade.narc")):
            if len(blob) >= 80:
                trade = struct.unpack_from("<20I", blob)
                trade_items[trade[0]] = trade[15]
    roaming: list[list] = []
    by_name = {a["name"]: a for a in areas.values()}
    for place, found in (json.loads(special_file.read_text(encoding="utf-8")) if special_file.exists() else {}).items():
        for one in found:
            if one["method"].startswith("roaming"):
                # What makes it start roaming rides along, so its page can say so (Mesprit: after Team Galactic is beaten on Mt. Coronet).
                row = [one["id"], one["min"], one["max"], sorted(one["conditions"])]
                if row not in roaming:
                    roaming.append(row)
                continue
            # Fossils are revived at the museum, not in the city around it.
            target = "Mining Museum" if place == "Oreburgh City" and one["method"] == "gift" else place
            if target not in by_name or one["method"] not in kinds:
                continue
            row = {"kind": kinds[one["method"]], "species": one["id"], "low": one["min"], "high": one["max"],
                   "conditions": one["conditions"]}
            if row["kind"] == "Trade" and one["id"] in trade_items:
                row["held"] = trade_items[one["id"]]
            if row["kind"] in ("Gift", "Egg") and (note := gift_notes().get(f"{by_name[target]['id']}:{one['id']}")):
                row["note"] = note
            have = by_name[target].setdefault("special", [])
            same = next((r for r in have if r["kind"] == row["kind"] and r["species"] == row["species"]), None)
            if same:
                # One entry per species; the widest levels cover them all.
                same["low"], same["high"] = min(same["low"], row["low"]), max(same["high"], row["high"])
                same["conditions"] = sorted(set(same["conditions"]) | set(row["conditions"]))
            else:
                have.append(row)

    # Gyms, ruins and other worlds the trainers stand in get a marker beside the place that holds them.
    # Open the map editor to drag one onto its exact door.
    for number, (name, (anchor, dx, dy)) in enumerate(EXTRA_MARKERS.items(), 1000):
        holder = by_name.get(anchor)
        if name in by_name or not holder or not holder["at"]:
            continue
        areas[number] = {"id": number, "name": name, "squares": [], "inside": True, "tables": [],
                         "at": [holder["at"][0] + dx, holder["at"][1] + dy]}
        by_name[name] = areas[number]
        # A gym (or the ruins) that is a building of its town: its marker is on the building's door and opens its rooms.
        word = MARKER_BUILDINGS.get(name)
        root = next((r for r, group in by_building.items() if word and consts and headers[r][10] == holder["id"]
                     and any(word in consts[i] for i in group)), None)
        spots = sorted((spot for spot, warp in leads.items() if root is not None and building_of.get(warp.to) == root), key=lambda s: (s[1], s[0]))
        if spots:
            areas[number]["at"] = lifted(spots[0])
            areas[number]["enter"] = landing(leads[spots[0]])
            for submap in submaps:
                if submap["building"] == root:
                    submap["area"] = number
            for row in items:
                if len(row) > 8 and row[8] and building_of.get(row[8][0]) == root:
                    row[0] = number

    # --- shops: a marker on each shop building's door ---------------------------------------
    shop_markers: list[dict] = []
    by_door: dict[tuple[int, int], dict] = {}
    for index, (name, common, special, *via) in SHOP_MAPS.items():
        door = door_of.get(index)
        if via and index in building_of:
            # A building with several ways in (the Battle Frontier is entered from the Fight Area and the Survival Area), or one that the first door found
            # does not belong to: its own door on the overworld, in the place named.
            root = building_of[index]
            door = next((spot for spot in sorted((s for s, warp in leads.items() if building_of.get(warp.to) == root), key=lambda s: (s[1], s[0]))
                         if (at := owner.get((spot[0] // SQUARE + left, spot[1] // SQUARE + top))) is not None and names[headers[at][10]] == via[0]), None)
        if door is None or index >= len(headers) or names[headers[index][10]] != name:
            continue
        square = owner.get((door[0] // SQUARE + left, door[1] // SQUARE + top))
        if square is None:
            continue
        marker = by_door.get(door)
        if marker is None:
            # (A prize counter inside a place of its own, the Battle Frontier, belongs to that place, though its marker stands on a door in the Fight Area.)
            marker = by_door[door] = {"at": [door[0], door[1]], "area": headers[index][10] if via else headers[square][10], "common": False, "special": []}
            shop_markers.append(marker)
        marker["common"] = marker["common"] or common
        marker["special"] = sorted(set(marker["special"]) | set(special))
    # A marker's number is its place in this order, and the map editor saves where it put each marker by that number: the prize counters come last, so
    # adding them moves none of the others.
    for number, marker in enumerate(sorted(shop_markers, key=lambda m: (any(one >= FIRST_PRIZE_SHOP for one in m["special"]), m["area"], m["at"]))):
        marker["id"] = number
    for marker in shop_markers:
        marker["at"] = lifted(marker["at"])

    from build_dex import read_dex

    dex = read_dex(rom, machine_list)
    if vanilla:
        # A ROM hack: the vanilla game it was made from, so the Pokémon pages can say what the hack changed.
        from build_dex import diff_dex

        base = Rom(vanilla)
        changes = diff_dex(read_dex(base, machine_moves(base.program(), 467)), dex)
        if changes:
            dex["changes"] = changes
    # A place you hunt in (wild or special encounters) that is entered by several doors, such as a mountain or a cave with a door at each
    # end, keeps its marker where it is and lists its other doors as `entrances`: small dots that select the place, so a search can show
    # them all. A building or a shop with two doors is not worth a second dot. Doors closer than ENTRANCE_MERGE are one entrance, a door
    # under the marker (or where it stood before two markers were spread apart) is not listed again. The order is
    # fixed (top to bottom, left to right) because the editor saves a moved entrance by its place in this list.
    # (A place with ground of its own is outlined whole and needs none, unless the layout lists it under `multiEntrance`: Eterna Forest's gates
    # are on Route 205's squares, outside the forest's own, so those doors are its entrances.)
    ground_with_doors = set(layout.get("multiEntrance", []))

    for number, spots in direct_doors.items():
        entry = areas.get(number)
        if not entry or not entry["at"] or not (entry["tables"] or entry.get("special")):
            continue
        ground = bool(entry["squares"]) and entry["name"] in ground_with_doors
        if (entry["squares"] and not ground) or (not entry["squares"] and not entry["inside"]):
            continue
        own_squares = {tuple(s) for s in entry["squares"]}
        reached: list[tuple[int, int]] = []
        for spot in sorted(set(spots), key=lambda s: (s[1], s[0])):
            if not (0 <= spot[0] < cols * SQUARE and 0 <= spot[1] < lines * SQUARE):
                continue
            if ground and (spot[0] // SQUARE, spot[1] // SQUARE) in own_squares:
                continue
            if (math.dist(spot, entry["at"]) < ENTRANCE_MERGE or (number in home and math.dist(spot, home[number]) < ENTRANCE_MERGE)
                    or any(math.dist(spot, other) < ENTRANCE_MERGE for other in reached)):
                continue
            reached.append(spot)
        if reached:
            entry["entrances"] = [[*spot, *landing(lead_of[number, spot])] for spot in reached]

    # The room a place's marker opens into (`enter`, [map, x, y], with the arrival tile): the one its nearest door leads to, where the marker
    # stands (a mountain's marker is in the middle of its doors, so it opens through the door nearest to it).
    # Only a place that has a marker of its own for its door has one: a cave, a tower, a gym, a place with entrance dots. A town or a route (whose
    # houses, gates and towers are buildings with markers of their own, below) has none.
    shown_rooms = {one["id"] for one in submaps}
    for number, spots in direct_doors.items():
        entry = areas.get(number)
        if not entry or not entry["at"] or (entry["squares"] and not entry.get("entrances")):
            continue
        spot = min(spots, key=lambda one: math.dist(one, home.get(number) or entry["at"]))
        if lead_of[number, spot].to in shown_rooms:
            entry["enter"] = landing(lead_of[number, spot])

    # The buildings of places with ground on the overworld (towns, routes, Iron Island): each door of one is a marker on the map that opens it. A building
    # is named from its rooms and has the doors you can enter it by (doorways a few tiles wide count once). Places with a marker of their own for their
    # door (caves, towers, gyms), and the forest whose gates are dots, have none.
    buildings = []
    room_of = {one["id"]: one for one in submaps}
    for root, group in sorted(by_building.items()):
        holder = areas.get(room_of[root]["area"])
        if not holder or not holder["squares"] or holder["name"] in ground_with_doors:
            continue
        spots: list[tuple[int, int]] = []
        for spot in sorted((s for s, warp in leads.items() if building_of.get(warp.to) == root), key=lambda s: (s[1], s[0])):
            if not any(math.dist(spot, other) < ENTRANCE_MERGE for other in spots):
                spots.append(spot)
        if spots:
            name = map_rooms.building_name([labels[i] for i in sorted(group) if i in labels], holder["name"])
            buildings.append({"id": root, "area": holder["id"], "name": name, "doors": [[*lifted(spot), *landing(leads[spot])] for spot in spots]})
    print(f"Buildings with a door on the overworld: {len(buildings)} ({sum(len(b['doors']) for b in buildings)} doors)")

    # --- people worth looking for: the move tutors, the Move Relearner, the Move Deleter (tools/map_people.py) ---
    # [{id, kind, name, area, note, words (what else the search finds them by), sub: [map, x, y] in the picture of the room they stand in, at: the
    # door of the building on the overworld, moves (a tutor's)}]
    shard_tutors = json.loads((Path(__file__).parent / "data" / "move_tutors_platinum.json").read_text(encoding="utf-8")) if GAME == "platinum" else {}
    move_named = {re.sub(r"[^a-z0-9]", "", name.lower()): name for name in gd["moves"].values()}
    move_name = lambda const: move_named.get(re.sub(r"[^a-z0-9]", "", const.lower()), const.replace("_", " ").title())
    people = []
    # Which member of the game's overworld sprite archive is each kind of person's picture (tools/fetch_overworld_sprites.py).
    sprite_members = (json.loads((Path(__file__).parent / "data" / "object_event_sprites_platinum.json").read_text(encoding="utf-8"))["members"]
                      if GAME == "platinum" else {})
    room_ids = {one["id"] for one in submaps}
    for who in map_people.read_people(archive(rom.file("fielddata/script/scr_seq.narc")), events, headers):
        if who.map not in room_ids:
            continue
        label, what, words = map_people.LABELS[who.kind]
        place_name = name_id[headers[who.map][10]]
        moves: list = []
        if who.kind == "tutor":
            if place_name in shard_tutors:
                moves = [[move_name(row[0]), *row[1:]] for row in shard_tutors[place_name]]
                what = f"Teaches {len(moves)} moves for Shards."
            elif place_name in TUTOR_NOTES:
                what, moves = TUTOR_NOTES[place_name][0], [[name] for name in TUTOR_NOTES[place_name][1]]
        door = door_of.get(who.map)
        people.append({"id": len(people), "kind": who.kind, "name": label, "area": headers[who.map][10], "note": what, "words": list(words),
                       **({"sprite": who.sprite, "facing": who.facing} if str(who.sprite) in sprite_members else {}), "sub": [who.map, *interiors.point(who.map, who.x, who.z)], **({"at": lifted(door)} if door else {}), **({"moves": moves} if moves else {})})
    print(f"People worth looking for: {len(people)} ({', '.join(sorted({one['name'] for one in people}))})")

    # Ground the layout adds to an area (the rock that completes Iron Island's block) belongs to it: choosing the area outlines all of it, and a click on any of
    # it chooses the area.
    for region in layout.get("terrain", {}).get("regions", []):
        if region.get("area"):
            owner_area = next((a for a in areas.values() if a["name"] == region["area"] and a["squares"]), None)
            extra = [list(pos) for pos, spec in terrain_regions(layout, cols, lines).items() if spec["region"] == region["name"]]
            if owner_area:
                owner_area["squares"] += [cell for cell in extra if cell not in owner_area["squares"]]

    # A place's marker on a door, and its entrances, are drawn on the ground at the door: moved up by its height (a place whose marker was
    # put by hand, such as the middle of Mt. Coronet, stays where it was put).
    for number, entry in areas.items():
        if entry["inside"] and not entry["squares"] and entry["at"] and home.get(number) in {tuple(spot) for spot in entrances.get(number, [])}:
            entry["at"] = lifted(entry["at"])
        if entry.get("entrances"):
            entry["entrances"] = [[*lifted(door[:2]), *door[2:]] for door in entry["entrances"]]

    # The parts of other places get their parent (what the doors found, and what the layout says for the ones doors never reach: Distortion
    # World and the Hall of Origin are entered by a script, not a door) and a marker of their own on a ring round their parent's (the parts of one
    # place spread evenly), which opens the room they are entered by; the editor can move it.
    parents = dict(sub_of)
    by_name_now = {a["name"]: a for a in areas.values()}
    for child_name, parent_name in layout.get("submaps", {}).get("parents", {}).items():
        child, parent = by_name_now.get(child_name), by_name_now.get(parent_name)
        if child and parent and child["id"] != parent["id"]:
            parents[child["id"]] = parent["id"]
    # Places nobody can reach in play (the Hall of Origin: its flute was never given out) are left off the map, with their rooms.
    hidden = layout.get("submaps", {}).get("hidden", {})
    for number, entry in areas.items():
        if entry["name"] in hidden:
            entry["at"] = None
            entry["pin"] = False
            parents.pop(number, None)
    siblings: dict[int, list[int]] = {}
    for child, parent in sorted(parents.items()):
        siblings.setdefault(parent, []).append(child)

    def depth(number: int) -> int:
        return 1 + depth(parents[number]) if number in parents and parents[number] != number else 0

    marks = [tuple(a["at"]) for number, a in areas.items() if a["at"] and number not in parents]
    placed_parts = layout.get("submaps", {}).get("markers", {})
    no_marker = layout.get("submaps", {}).get("noMarker", {})
    for child in sorted(parents, key=depth):
        parent = areas.get(parents[child])
        areas[child]["parent"] = parents[child]
        if not parent or not parent["at"]:
            continue
        group = siblings[parents[child]]
        angle = -math.pi / 4 + 2 * math.pi * group.index(child) / len(group)
        reach = PART_RING
        if (spot := placed_parts.get(areas[child]["name"])) is not None:
            # Where the layout says the part stands (see layout_platinum.json: "markers"), not on a ring round its parent. "summit": the lower end of the
            # platform laid in the middle of the mountain.
            summit = layout.get("terrain", {}).get("summit")
            if spot["at"] == "summit" and summit_center and summit:
                x, y = summit_center[0] + summit["flag"][0], summit_center[1] + summit["flag"][1]
            else:
                x, y = parent["at"] if spot["at"] == "summit" else spot["at"]
        else:
            for _ in range(30):
                x, y = parent["at"][0] + reach * math.cos(angle), parent["at"][1] + reach * math.sin(angle)
                if all(math.dist((x, y), mark) >= 9 for mark in marks):
                    break
                reach += 3
        areas[child]["at"] = [round(min(max(x, 0), cols * SQUARE - 1)), round(min(max(y, 0), lines * SQUARE - 1))]
        if areas[child]["name"] in no_marker:
            # A room of a building that has its marker, a stage of a cave that has one: no marker of its own (its `at` is the parent's, so a search
            # flies there), found through its parent's card and rooms.
            areas[child]["at"] = list(parent["at"])
            areas[child]["pin"] = False
        else:
            marks.append(tuple(areas[child]["at"]))
        # It opens the room it is entered by (the first the doors reached, else its first), which has no arrival tile.
        own = [m for m in bfs_order if headers[m][10] == child and m in shown_rooms] or sorted(r["id"] for r in submaps if r["area"] == child)
        if own:
            areas[child]["enter"] = [own[0]]

    kept = [a for a in areas.values() if a["name"] != nowhere and a["at"]]
    game = GameData()._data
    used = {row[0] for a in kept for table in a["tables"] for part in table.values()
            for key, value in part.items() if key != "rate" for row in value}
    used |= {one["species"] for a in kept for one in a.get("special", [])} | {row[0] for row in roaming}
    used |= {mon[0] for row in trainers["list"] for mon in row[4]}

    # --- what wild Pokémon may be holding -----------------------------------------------
    # The game's own data: the first item is held half the time, the second one in twenty.
    item_names = next((lines for lines in (text_bank(blob) for blob in archive(rom.file("msgdata/pl_msg.narc"))
                                           if len(blob) > 4 and 400 < struct.unpack_from("<H", blob)[0] < 600)
                       if len(lines) > 213 and lines[1] == "Master Ball"), [])
    personal = archive(rom.file("poketool/personal/pl_personal.narc"))
    held: dict[str, list] = {}
    for number in sorted(used):
        if number >= len(personal) or not item_names:
            continue
        first, second = struct.unpack_from("<HH", personal[number], 12)
        if first and first == second:
            held[str(number)] = [[item_names[first], 100]]
        else:
            found = [[item_names[item], chance] for item, chance in ((first, 50), (second, 5)) if item]
            if found:
                held[str(number)] = found

    # --- pictures --------------------------------------------------------------------
    tiles: dict[str, bytes] = {}
    have = sorted([list(p) for p in {(x - left, y - top) for x, y in squares} | rock])
    tileset_info = None
    if draw:
        print(f"Drawing {len(have)} squares of the overworld from the game's models...", flush=True)
        # The ground of every square that has no map of its own, from the layout file's terrain regions: each is drawn from
        # the game's own filler squares with the textures of the area it belongs to, so trees and rock are the game's.
        named = {(x - left, y - top) for x, y in owner}
        plan = terrain_regions(layout, cols, lines)
        draw_plan: dict = {}
        if plan:
            clash = sorted(pos for pos in plan if pos in named or pos in rock)
            if clash:
                raise SystemExit(f"Terrain regions name squares that have a map of their own: {clash[:8]}")
            missing = sorted((x, y) for x in range(cols) for y in range(lines) if (x, y) not in named and (x, y) not in rock and (x, y) not in plan)
            if missing:
                raise SystemExit(f"{len(missing)} squares are in no terrain region: {missing[:12]}")
            area_data = archive(rom.file("fielddata/areadata/area_data.narc"))
            skins: dict[str, tuple[int, int]] = {}
            for (gx, gy), header in owner.items():
                skins.setdefault(names[headers[header][10]], struct.unpack_from("<2H", area_data[headers[header][0]]))
            fillers = layout["terrain"]["fillers"]
            tree_variants = layout["terrain"].get("treeVariants", {})
            map_textures = archive(rom.file("fielddata/areadata/area_map_tex/map_tex_set.narc"))
            texture_names: dict[int, tuple[set, set]] = {}

            def set_has(map_set: int, wanted: set) -> bool:
                if map_set not in texture_names:
                    found = Textures(map_textures[map_set])
                    texture_names[map_set] = (set(found.textures), set(found.palettes))
                have, palettes = texture_names[map_set]
                return all(t in have and p in palettes for t, p in wanted)

            def nearest_name(pos):
                near = min(named, key=lambda one: (one[0] - pos[0]) ** 2 + (one[1] - pos[1]) ** 2)
                return names[headers[owner[(near[0] + left, near[1] + top)]][10]]

            def file_of(pos):
                return grid_land[(pos[1] + top) * grid_w + pos[0] + left]

            def header_of(pos):
                return headers[owner[(pos[0] + left, pos[1] + top)]]

            # Which kind of tree each named square's mesh draws (a count of quads of each).
            trees_of = {pos: tree_counts(land_model(terrain, file_of(pos))) for pos in named if file_of(pos) != 0xFFFF and file_of(pos) < len(terrain)}
            forest_filler = fillers["forest"]
            # The game has four forest fillers (173, 176, 177, 179), one for each kind of tree: where it has one on a square, that file is drawn;
            # where it leaves a square empty the plain filler is drawn with the kind of tree the named squares round the region draw.
            own_forests = set(fillers.get("forests", [forest_filler]))
            by_region: dict[str, list] = {}
            for pos, spec in plan.items():
                by_region.setdefault(spec["region"], []).append(pos)
            for region, cells in by_region.items():
                spec0 = plan[cells[0]]
                if spec0["kind"] != "forest":
                    continue
                # The kind of tree for the squares the game leaves empty: what the named squares round the region draw (the nearest ring that has any), unless the region says.
                region_kind = spec0["trees"]
                if not region_kind:
                    for reach in (3, 6, 12, 30):
                        votes: Counter = Counter()
                        for q, counts in trees_of.items():
                            if min(max(abs(q[0] - c[0]), abs(q[1] - c[1])) for c in cells) <= reach:
                                votes.update(counts)
                        if votes:
                            region_kind = votes.most_common(1)[0][0]
                            break
                    region_kind = region_kind or "conttree"
                for pos in cells:
                    game_file = file_of(pos)
                    if game_file in own_forests:
                        counts = tree_counts(land_model(terrain, game_file))
                        kind, file, mapping, alias = (counts.most_common(1)[0][0] if counts else region_kind), game_file, {}, None
                    else:
                        kind, file, mapping, alias = region_kind, forest_filler, tree_variants.get(region_kind, {}), region_kind
                    mapped = with_trees(land_model(terrain, file), mapping)
                    wanted = {(m["texture"], m["palette"]) for m in mapped.materials if m["alpha"]}
                    # The textures of the nearest named square whose trees are this kind (and whose set has what the file needs):
                    # the trees beside it are drawn from the same ones.
                    for q in sorted((q for q in trees_of if trees_of[q][kind]), key=lambda one: (one[0] - pos[0]) ** 2 + (one[1] - pos[1]) ** 2):
                        building_set, map_set = struct.unpack_from("<2H", area_data[header_of(q)[0]])
                        if set_has(map_set, wanted):
                            plan[pos].update(trees=kind, skin=names[header_of(q)[10]], sets=(building_set, map_set), file=file, alias=alias, game_file=game_file)
                            break
                    else:
                        raise SystemExit(f"No named square near {pos} (region '{region}') draws trees of the kind '{kind}'.")

            for pos, spec in plan.items():
                if spec["kind"] == "sea":
                    draw_plan[pos] = None
                    continue
                if spec["kind"] == "forest":
                    draw_plan[pos] = (spec["file"], *spec["sets"], spec["alias"])
                    continue
                if spec["skin"] and spec["skin"] not in skins:
                    raise SystemExit(f"Terrain region '{spec['region']}' has the skin '{spec['skin']}', which is not a named area.")
                spec["skin"] = spec["skin"] or nearest_name(pos)
                sets = skins[spec["skin"]]
                if spec["kind"] == "own":
                    file = file_of(pos)
                    if file == 0xFFFF or file >= len(terrain):
                        raise SystemExit(f"Terrain region '{spec['region']}' says 'own' but square {pos} has no filler of its own.")
                else:
                    file = fillers.get(spec["kind"], fillers["rock"])
                draw_plan[pos] = (file, *sets, None)
        world = render_world(rom, headers, grid, left, top, cols, lines, rock, plan=draw_plan or None,
                             tree_variants=layout.get("terrain", {}).get("treeVariants"), game_alpha=False)
        side = SQUARE * DETAIL
        face = None
        # The mountain's middle has no map of its own: continue the rock the game
        # draws around it, taken from a square of plain mountain beside it.
        if rock:
            # The mountain's middle is plain rock. (Spear Pillar's own map used to be drawn here.)
            # Continue the mountain with the plain rock beside it, from the square that repeats most evenly.
            def tiling(pos):
                square = np.asarray(world.crop((pos[0] * side, pos[1] * side, (pos[0] + 1) * side, (pos[1] + 1) * side)))[..., :3].astype(int)
                mean = square.reshape(-1, 3).mean(0)
                if not (mean[0] > 170 and 130 < mean[1] < 185 and 120 < mean[2] < 175):
                    return 1e9
                return sum(min(np.abs(square - np.roll(square, shift, axis)).mean() for shift in (8, 16)) for axis in (0, 1))
            donor = min((pos for pos in have if tuple(pos) not in rock), key=tiling)
            face = world.crop((donor[0] * side, donor[1] * side, (donor[0] + 1) * side, (donor[1] + 1) * side)).convert("RGB")
            print(f"Mountain rock copied from square {donor}, repeat error {tiling(donor):.2f}")
            for rx, ry in rock:
                world.paste(face, (rx * side, ry * side))
            # The summit: the platform of Spear Pillar's own map, in the middle of the rock (see layout "terrain.summit").
            summit = layout.get("terrain", {}).get("summit")
            matrix = next((row[2] for row in headers if summit and names[row[10]] == summit["place"] and row[2] != 0), None)
            if matrix is not None:
                first_map = next(i for i, row in enumerate(headers) if row[2] == matrix)
                room = interiors.grid(matrix, first_map)
                picture = render_world(rom, headers, room, 0, 0, room[0], room[1], set(), quiet=True,
                                       backdrop=lambda x0, y0, width, height: np.full((height, width, 3), (24, 28, 44), np.uint8))
                summit_picture = picture.convert("RGB")
                spot = (round(sum(x for x, _ in rock) / len(rock) * side + side / 2 - summit_picture.width / 2),
                        round(sum(y for _, y in rock) / len(rock) * side + side / 2 - summit_picture.height / 2))
                # The dark corners of the picture (the ground round the room) are left to the rock.
                solid = ~(np.asarray(summit_picture) == (24, 28, 44)).all(axis=2)
                world.paste(summit_picture, spot, Image.fromarray((solid * 255).astype(np.uint8)))
                print(f"The summit of Spear Pillar laid in the middle of the mountain, {summit_picture.width // DETAIL} by {summit_picture.height // DETAIL} tiles")
            # Where Spear Pillar's picture used to sit, so edits made over it are not carried to a map without it.
            cx = round(sum(x for x, _ in rock) / len(rock) * side + side / 2 - side)
            cy = round(sum(y for _, y in rock) / len(rock) * side + side / 2 - side)
            SKIP_EDITS.update(f"{sx}_{sy}.png" for sy in range(cy // side, (cy + 2 * side - 1) // side + 1)
                              for sx in range(cx // side, (cx + 2 * side - 1) // side + 1))
            # Where the game draws nothing beside the mountain, the sea behind shows through as
            # strips of water. Inland, that is rock: swap the sea's own pixels in squares that touch the
            # mountain for the mountain's rock.
            face_pixels = np.asarray(face)
            xs, ys = [x for x, _ in rock], [y for _, y in rock]

            def rocky(sx: int, sy: int, band: tuple) -> bool:
                """Whether the strip of that square (a few pixels along one edge) is mountain rock."""
                if (sx, sy) in rock:
                    return True
                if not (0 <= sx < cols and 0 <= sy < lines):
                    return False
                part = np.asarray(world.crop((sx * side + band[0], sy * side + band[1], sx * side + band[2], sy * side + band[3])).convert("RGB")).reshape(-1, 3).mean(0)
                return part[0] > 150 and part[0] > part[2] + 25 and part[0] > part[1] + 10

            for x, y in squares:
                sx, sy = x - left, y - top
                if (sx, sy) in rock or (sx, sy) in plan or not (min(xs) - 2 <= sx <= max(xs) + 2 and min(ys) - 2 <= sy <= max(ys) + 2):
                    continue
                beside = (rocky(sx, sy - 1, (0, side - 6, side, side)) or rocky(sx, sy + 1, (0, 0, side, 6))
                          or rocky(sx - 1, sy, (side - 6, 0, side, side)) or rocky(sx + 1, sy, (0, 0, 6, side)))
                if not beside:
                    continue
                box = (sx * side, sy * side, (sx + 1) * side, (sy + 1) * side)
                pixels = np.array(world.crop(box).convert("RGB"))
                same = (pixels == ocean(sx * side, sy * side, side, side)).all(axis=2)
                # The game's own water has the same colours, so some of its pixels match by chance.
                # Only a solid patch of matches is the empty sea showing through.
                water = box_any(box_all(same, 3), 3) & same
                # Only a strip: a square that is mostly sea really is the sea.
                if not water.any() or water.mean() > 0.4:
                    continue
                # A square with real water in it (a lake, a stream) is not a gap in the map: its sea-coloured
                # pixels are the game's own water, and filling them with rock draws a stripe across it.
                if ((pixels[..., 2].astype(int) > pixels[..., 0].astype(int) + 60) & ~same).mean() > 0.08:
                    continue
                for _ in range(2):  # take in the soft edge where the water meets the land
                    grown = water.copy()
                    grown[1:] |= water[:-1]
                    grown[:-1] |= water[1:]
                    grown[:, 1:] |= water[:, :-1]
                    grown[:, :-1] |= water[:, 1:]
                    water = grown
                pixels[water] = face_pixels[water]
                world.paste(Image.fromarray(pixels), box[:2])
        # The Great Marsh, Amity Square, the Battle Frontier and the rest are maps of their own that do not fit on the overworld: they are sub-maps
        # (see "sub-maps" in `build`), drawn below. Nothing is drawn into the sea for them.
        reserved: set = set()

        if plan:
            write_terrain_report(layout, plan, {(x - left, y - top): names[headers[header][10]] for (x, y), header in owner.items()}, rock,
                                 lambda pos: None if grid_land[(pos[1] + top) * grid_w + pos[0] + left] == 0xFFFF else grid_land[(pos[1] + top) * grid_w + pos[0] + left],
                                 cols, lines)
            reserved.update(pos for pos, spec in plan.items() if spec["kind"] != "sea")
            # Edits the owner made over squares this build also changes (the pond beside Canalave; the cave mouths and trees they touched up): their
            # painted pixels are painted again over the new picture, and the build's changes show everywhere else.
            PLAN_SQUARES.update(f"{x}_{y}.png" for x, y in plan)
            PLAN_SQUARES.update(layout["terrain"].get("keepEdits", []))
            PLAN_KEEP.update(layout["terrain"].get("keepEdits", []))
        else:
            # The forest the game leaves around its map has bare gaps between its trees, where the sea
            # shows through, and brighter trees than the routes'. Use the routes' trees instead.
            filler = [(x - left, y - top) for x, y in squares if (x, y) not in owner and (x - left, y - top) not in rock
                      and (x - left, y - top) not in reserved]
            stats: dict = {}
            for pos in filler:
                here = np.asarray(world.crop((pos[0] * side, pos[1] * side, (pos[0] + 1) * side, (pos[1] + 1) * side)).convert("RGB"))
                sea = (here == ocean(pos[0] * side, pos[1] * side, side, side)).all(axis=2)
                land = here[~sea]
                if len(land) < 0.4 * side * side:
                    continue
                mean = land.mean(0)
                if mean[1] > mean[0] + 20 and mean[1] > mean[2] + 20:
                    stats[pos] = (sea.mean(), here)
            good = {}
            for x, y in squares:
                pos = (x - left, y - top)
                if pos in rock or pos in reserved:
                    continue
                here = np.asarray(world.crop((pos[0] * side, pos[1] * side, (pos[0] + 1) * side, (pos[1] + 1) * side)).convert("RGB"))
                if (here == ocean(pos[0] * side, pos[1] * side, side, side)).all(axis=2).any():
                    continue
                mean = here.reshape(-1, 3).mean(0)
                # Dense dark trees, not grass, sand or rock.
                has_pond = ((here[..., 2] > 150) & (here[..., 2].astype(int) > here[..., 0].astype(int) + 80)).mean() > 0.002
                if (mean[1] > mean[0] + 25 and mean[1] > mean[2] + 25 and 90 < mean[1] < 140
                        and here.reshape(-1, 3).std(0).max() < 60 and not has_pond):
                    good[pos] = here

            def repeat_error(square: np.ndarray) -> float:
                square = square.astype(int)
                return sum(min(np.abs(square - np.roll(square, shift, axis)).mean() for shift in (8, 16)) for axis in (0, 1))

            # Trees repeat every 16 pixels, and 256 is a whole number of those, so a square of them can be
            # copied beside another and carry on its pattern, if it is slid to the right place first.
            period = 16
            pure = {pos: arr for pos, arr in good.items() if repeat_error(arr) < 6}
            targets = {pos for pos, (share, arr) in stats.items() if share > 0.002 or repeat_error(arr) < 6}
            if pure and targets:
                # One of each look, with the squares it was found at, to pick from by how close they are.
                looks: dict[bytes, list] = {}
                for pos, arr in pure.items():
                    looks.setdefault(arr.tobytes(), [arr, []])[1].append(pos)
                tiled = {key: np.tile(look[0].astype(np.int16), (2, 2, 1)) for key, look in looks.items()}
                on_map = {(x - left, y - top) for x, y in squares} | rock
                remaining = set(targets)
                steps = {"nudged": 0, "alone": 0}

                def neighbours(pos):
                    found = {}
                    for name, (dx, dy) in {"L": (-1, 0), "R": (1, 0), "U": (0, -1), "D": (0, 1)}.items():
                        other = (pos[0] + dx, pos[1] + dy)
                        if other in on_map and other not in remaining:
                            found[name] = np.asarray(world.crop((other[0] * side, other[1] * side, (other[0] + 1) * side,
                                                                 (other[1] + 1) * side)).convert("RGB")).astype(np.int16)
                    return found

                def mismatch(shifted, near):
                    """How far the square's edges are from carrying on the squares beside it. The pattern
                    repeats, so each edge is compared with the same stretch one period inside the neighbour."""
                    cost = 0.0
                    bands = {"L": (shifted[:, :period], near.get("L", None)[:, -period:] if "L" in near else None),
                             "R": (shifted[:, -period:], near["R"][:, :period] if "R" in near else None),
                             "U": (shifted[:period], near["U"][-period:] if "U" in near else None),
                             "D": (shifted[-period:], near["D"][:period] if "D" in near else None)}
                    for mine, theirs in bands.values():
                        if theirs is not None:
                            cost += np.minimum(np.abs(mine - theirs), 60).mean()
                    return cost

                while remaining:
                    pos = max(remaining, key=lambda one: (len(neighbours(one)), -one[1], -one[0]))
                    near = neighbours(pos)
                    ranked = sorted(looks, key=lambda key: min(max(abs(pos[0] - q[0]), abs(pos[1] - q[1])) for q in looks[key][1]))[:8]
                    if near:
                        best = min(((mismatch(tiled[key][dy:dy + side, dx:dx + side], near), key, dx, dy)
                                    for key in ranked for dy in range(period) for dx in range(period)), key=lambda row: row[0])
                        _, key, dx, dy = best
                        steps["nudged"] += 1
                    else:
                        key, dx, dy = ranked[0], 0, 0
                        steps["alone"] += 1
                    square = tiled[key][dy:dy + side, dx:dx + side].astype(np.uint8)
                    world.paste(Image.fromarray(square), (pos[0] * side, pos[1] * side))
                    reserved.add(pos)
                    remaining.discard(pos)
                print(f"Forest trees laid to carry on their neighbours: {steps}")
        # Every square of the map has a picture, so any of them (the sea included) can be edited in the map editor.
        have = [[x, y] for x in range(cols) for y in range(lines)]
        tidy_filler(world, [(x - left, y - top) for x, y in squares if (x, y) not in owner and (x - left, y - top) not in rock
                            and (x - left, y - top) not in reserved and (x - left, y - top) not in plan], side)
        for x, y in have:
            tiles[f"{x}_{y}.png"] = png(world.crop((x * side, y * side, (x + 1) * side, (y + 1) * side)))
        small = world.resize((world.width // OVERVIEW_SHRINK, world.height // OVERVIEW_SHRINK), Image.Resampling.BOX)
        tiles["overview.png"] = png(small)
        tiles.update(trainer_pictures(rom))
        tiles["tileset.png"], tileset_info = make_tileset(world, have, side, DETAIL)
        # The sub-maps: one picture of each interior matrix, on a dark ground, drawn by the same renderer.
        void = np.array((24, 28, 44), np.uint8)
        dark = lambda x0, y0, width, height: np.full((height, width), 1, np.uint8)[..., None] * void
        pictures = {}
        for one in submaps:
            pictures.setdefault(one["matrix"], one["id"])
        print(f"Drawing {len(pictures)} sub-map pictures...", flush=True)
        blank = set()
        ink: dict[int, float] = {}
        box: dict[int, list[int]] = {}
        for matrix, first in sorted(pictures.items()):
            picture = render_world(rom, headers, interiors.grid(matrix, first), 0, 0, *interiors.grid(matrix, first)[:2], set(), backdrop=dark, quiet=True)
            # How much of the picture is the room and not the dark ground round it. A room with nothing to draw (the Battle Tower's hall is only a
            # placeholder floor) is left out, and doors to it do not open.
            solid = ~(np.asarray(picture.convert("RGB")) == void).all(axis=2)
            drawn = float(solid.mean())
            if drawn < 0.005:
                blank.add(matrix)
                continue
            ink[matrix] = round(drawn, 2)
            # The tiles the room occupies, [left, top, right, bottom], so a small room (a house in its square of 32 tiles) is shown at its own size.
            rows, columns = np.nonzero(solid)
            box[matrix] = [int(columns.min()) // DETAIL, int(rows.min()) // DETAIL, -(-(int(columns.max()) + 1) // DETAIL), -(-(int(rows.max()) + 1) // DETAIL)]
            tiles[f"sub_{matrix}.png"] = png(picture)
        # The pictures of the people worth looking for: the game's own overworld sprite of their kind (a hiker, an old woman), four sheets of 32 by 32 pixels
        # for the four ways they can face (`npc_<kind>.png`).
        from nds_sprites import overworld_sheet

        overworld = archive(rom.file("data/mmodel/mmodel.narc")) if people else []
        for sprite in sorted({one["sprite"] for one in people if "sprite" in one}):
            tiles[f"npc_{sprite}.png"] = png_with_alpha(overworld_sheet(overworld[sprite_members[str(sprite)][0]]))
        if blank:
            print(f"Left out {len(blank)} blank sub-map(s): matrix {sorted(blank)}")
            submaps[:] = [one for one in submaps if one["matrix"] not in blank]
        for one in submaps:
            one["ink"] = ink.get(one["matrix"], 0)
            one["box"] = box.get(one["matrix"])

    notes = item_notes()
    for row in items:
        if note_key(row) not in notes and first_key[id(row)] in notes:
            notes[note_key(row)] = notes[first_key[id(row)]]
    # What tools/data/item_sources_<game>.json says (see item_sources()): a note for each hand-over it adds, and why some items have no source at all.
    sources = item_sources()
    canon = lambda text: text.replace("’", "'")
    by_item = {canon(name): number for number, name in dex["items"].items()}
    for one in sources.get("gifts", []):
        place = next((a for a in areas.values() if a["name"] == one["area"]), None)
        if place and canon(one["item"]) in by_item and one.get("note"):
            notes.setdefault(f"{place['id']}:{by_item[canon(one['item'])]}:-:-", one["note"])
    no_source = {by_item[canon(name)]: why for name, why in sources.get("noSource", {}).items() if canon(name) in by_item}
    # What tools/fetch_item_ways.py read from Bulbapedia for the items nothing else explains (tools/data/item_ways.json): where the game gives them out, or why it
    # cannot be had. What is written by hand in the sources file (`noSource`, `ways`) wins over it.
    found_ways = item_ways()
    for name, why in found_ways.get("unavailable", {}).items():
        if canon(name) in by_item:
            no_source.setdefault(by_item[canon(name)], why)
    item_ways_text = {by_item[canon(name)]: text for name, text in {**found_ways.get("ways", {}), **sources.get("ways", {})}.items()
                      if canon(name) in by_item and by_item[canon(name)] not in no_source}
    pack = {
        "format": PACK_FORMAT,
        "look": LOOK,
        "game": GAME,
        "gameCode": rom.code,
        "revision": rom.revision,
        "width": cols * SQUARE,
        "height": lines * SQUARE,
        "square": SQUARE,
        # Pictures of the overworld, by square, and how many pixels each tile is in them.
        "detail": DETAIL,
        "overview": DETAIL // OVERVIEW_SHRINK,
        "have": have,
        # The sheet of every repeated game tile, for the map editor (tileset.png).
        "tileset": tileset_info,
        "roaming": roaming,
        "trainers": trainers,
        # Items lying in the world: [area, x, y, item, count] (x and y null inside a cave or building), and their names.
        "items": [row for row in items if row[0] in {a["id"] for a in kept}],
        # A line of text for items that need one (who gives it, where it lies), by "area:item:x:y"; see tools/fetch_item_notes.py.
        "itemNotes": notes,
        "itemNames": found_items,
        # Items nobody can get in this game, by item number: why (an event that ended, a story item, one the game never gives out).
        "noSource": no_source,
        # Items the game's data says nothing about but that can be had, by item number: how (Underground, the Berry Master's house...), from Bulbapedia.
        "itemWays": item_ways_text,
        # By item number: [the move a TM or HM teaches, its type].
        "machines": machines,
        # Every Pokémon's stats, types, abilities, learnset, TMs and evolutions, and every move, from the game (tools/build_dex.py).
        "dex": dex,
        # The shops: a marker on each shop building's door, with its area and what it sells (numbers into dex.shops).
        "shops": shop_markers if dex.get("shops") else [],
        # For each of the game's maps, by its number: [its area's number, 1 if it lies in the overworld]. A player's
        # location names a map; outdoors its x and z are tiles of the whole overworld, and `origin` is where this pack's
        # picture starts in them.
        "maps": [[row[10], 1 if row[2] == 0 else 0] for row in headers],
        "origin": [left * SQUARE, top * SQUARE],
        "held": held,
        "areas": sorted(kept, key=lambda a: a["id"]),
        # The rooms: every cave, tower and building that is not on the overworld, [{id: the game's number for the map, area, name (its label:
        # "1F", "Mart"), matrix (its picture is sub_<matrix>.png, w by h squares of 32 tiles), doors: [[x, y, the map it leads to, and the
        # tile you arrive at in it]], table (which of the area's wild tables it uses), ink: how much of the picture is the room, box: the tiles
        # it occupies, [left, top, right, bottom]}] (see
        # tools/map_rooms.py). A part of a place has its parent area's number in `areas[].parent` and no marker of its own; a place's
        # `enter` is the room its marker opens into, [map, x, y].
        "submaps": [one for one in submaps if one["area"] in {a["id"] for a in kept}],
        # The buildings of towns and routes: [{id (its lowest room's map number), area, name, doors: [[x, y, the map it opens into, the tile you arrive at]]}],
        # each door a marker on the overworld. A room says which building it is in (`building`).
        "buildings": [one for one in buildings if one["id"] in {room["id"] for room in submaps}],
        # People worth looking for (see tools/map_people.py): a marker on their building's door, and a figure in their room at `sub`.
        "people": [one for one in people if one["area"] in {a["id"] for a in kept}],
        # Names, evolution families and types of every wild species, for search and the duplicate rule. The name and types are the game's own (from the dex, which a hack
        # changes); the family is the baseline's evolution chain (the tracker gives each Pokémon the same, so the two can be compared).
        "species": {str(n): [dex["species"].get(str(n), {}).get("name", game["species"][str(n)]["name"]), game["species"][str(n)]["family"],
                             dex["species"].get(str(n), {}).get("types", game["species"][str(n)]["types"])]
                    for n in sorted(used) if str(n) in game["species"]},
    }
    # The same game gives the same fingerprint, so a pack is only ever built once.
    pack["fingerprint"] = hashlib.sha256(json.dumps(pack, sort_keys=True).encode()).hexdigest()[:20]
    return pack, tiles


def carry_edits(database, old_key: str, key: str, tiles: dict[str, bytes], source=None, only_unchanged: bool = True,
                skip: set[str] = frozenset(), skip_markers: set[str] = frozenset(), names: dict[int, str] | None = None,
                replaced: set[str] = frozenset(), keep: set[str] = frozenset(), entrances: dict[int, list] | None = None) -> None:
    """Brings the map editor's edits from an older pack (`old_key`, in `source`, or `database`) to this one.

    By default only squares this build left exactly as the older build had them are brought across, so the
    build's own fixes are not undone by an old edit. With `only_unchanged` off every edited square comes, as
    the person who made the edits wants their map kept. Squares in `skip` never come, and squares in `replaced` (given a
    new ground by this build) come only if the older pack had this build's picture there, or are in `keep`: then what was painted
    over the old picture is painted again over the new one. Markers come too, apart from those of areas in `skip_markers`: a moved
    entrance of a place ("<area>:<n>") comes only if this build has the same door as the older one at that place in the list
    (`entrances`: this build's, by area number), because the number is only its place in the list."""
    from bson import Binary

    source = source if source is not None else database
    carried, skipped = [], []
    for edit in source["map_overrides"].find({"pack": old_key}):
        name = edit["name"]
        if name == "overview.png":
            continue
        if name in skip:
            skipped.append(name)
            continue
        if only_unchanged or name in replaced:
            old_base = source["map_pictures"].find_one({"_id": f"{old_key}:{name}"}, {"png": 1})
            if not (old_base and bytes(old_base["png"]) == tiles.get(name)):
                if name in keep and old_base and name in tiles:
                    old = np.asarray(Image.open(io.BytesIO(bytes(old_base["png"]))).convert("RGB"))
                    painted = np.asarray(Image.open(io.BytesIO(bytes(edit["png"]))).convert("RGB"))
                    merged = np.asarray(Image.open(io.BytesIO(tiles[name])).convert("RGB")).copy()
                    changed = (painted != old).any(axis=2)
                    merged[changed] = painted[changed]
                    out = io.BytesIO()
                    Image.fromarray(merged).save(out, "PNG")
                    edit = {**edit, "png": Binary(out.getvalue())}
                else:
                    skipped.append(name)
                    continue
        database["map_overrides"].replace_one({"_id": f"{key}:{name}"}, {**edit, "_id": f"{key}:{name}", "pack": key}, upsert=True)
        carried.append(name)
    if carried:
        # The overview shows the carried squares too.
        overview = Image.open(io.BytesIO(tiles["overview.png"])).convert("RGB")
        small = SQUARE * DETAIL // OVERVIEW_SHRINK
        for name in carried:
            sx, sy = (int(n) for n in name.replace(".png", "").split("_"))
            edited = database["map_overrides"].find_one({"_id": f"{key}:{name}"})
            picture = Image.open(io.BytesIO(bytes(edited["png"]))).convert("RGB").resize((small, small), Image.Resampling.BOX)
            overview.paste(picture, (sx * small, sy * small))
        out = io.BytesIO()
        overview.save(out, "PNG")
        database["map_overrides"].replace_one(
            {"_id": f"{key}:overview.png"},
            {"_id": f"{key}:overview.png", "pack": key, "name": "overview.png", "png": Binary(out.getvalue()),
             "updated_at": datetime.now(timezone.utc)}, upsert=True)
    moved = source["map_markers"].find_one({"_id": old_key})
    lost_markers = []
    if moved:
        # An area's number, "shop-" and a shop's number, or a place's number, a colon and one of its entrances' place in the list.
        old_pack = (source["map_packs"].find_one({"_id": old_key}, {"pack.areas.id": 1, "pack.areas.entrances": 1}) or {}).get("pack", {})
        old_doors = {area["id"]: area.get("entrances", []) for area in old_pack.get("areas", [])}
        positions = {}
        for area, spot in moved.get("positions", {}).items():
            if area.startswith("shop-"):
                positions[area] = spot
                continue
            number, _, door = area.partition(":")
            if names and names.get(int(number)) in skip_markers:
                continue
            if door:
                now, before = (entrances or {}).get(int(number), []), old_doors.get(int(number), [])
                if not (int(door) < len(now) and int(door) < len(before) and now[int(door)][:2] == before[int(door)][:2]):
                    lost_markers.append(area)
                    continue
            positions[area] = spot
        database["map_markers"].replace_one({"_id": key}, {"_id": key, "pack": key, "positions": positions}, upsert=True)
    print(f"Editor edits carried over: {len(carried)} squares{', markers' if moved else ''}."
          + (f" Not carried: {', '.join(sorted(skipped))}." if skipped else "")
          + (f" Entrances not carried (the door changed): {', '.join(lost_markers)}." if lost_markers else ""))


def write_review(pack: dict) -> None:
    """docs/trainer-review.md: the trainers whose place needs checking, and why."""
    trainers = pack.get("trainers", {})
    rows = {str(row[0]): row for row in trainers.get("list", [])}
    lines = ["# Trainers to review", "",
             "Written by tools/build_map_pack.py. Each trainer here has a place that might be wrong.", "",
             "| Number | Trainer | Place now | Top level | Why |", "|---|---|---|---|---|"]
    for number, reason in sorted(trainers.get("review", {}).items(), key=lambda item: int(item[0])):
        row = rows[number]
        lines.append(f"| {number} | {trainers['classes'][row[1]]} {row[2]} | {trainers['places'][row[3]]} | "
                     f"{max(mon[1] for mon in row[4])} | {reason} |")
    (ROOT / "docs" / "trainer-review.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("rom", help="path to the .nds game file (only read)")
    parser.add_argument("--publish", action="store_true", help="save the pack in the preview's mock database")
    parser.add_argument("--import-edits-from", metavar="DATABASE",
                        help="keep the map edits made in that database (for example the site's) on this build")
    parser.add_argument("--no-pictures", action="store_true", help="skip drawing, to check the rest quickly")
    parser.add_argument("--vanilla", metavar="ROM", help="for a ROM hack: the vanilla game it was made from, to list what it changed")
    args = parser.parse_args()

    pack, tiles = build(args.rom, draw=not args.no_pictures, vanilla=args.vanilla)
    areas = pack["areas"]
    print(f"{pack['gameCode']} revision {pack['revision']}: map {pack['width']} x {pack['height']} tiles")
    print(f"areas: {len(areas)} ({sum(1 for a in areas if a['squares'])} on the overworld, "
          f"{sum(1 for a in areas if a['inside'])} reached through doors)")
    print(f"areas with wild Pokémon: {sum(1 for a in areas if a['tables'])} | wild species: {len(pack['species'])}")
    several = [a for a in areas if a.get("entrances")]
    print(f"places with several entrances: {len(several)}"
          + (" (" + ", ".join(f"{a['name']} +{len(a['entrances'])}" for a in several) + ")" if several else ""))
    print(f"pack: {len(json.dumps(pack)) / 1024:.0f} KB | pictures: {len(tiles)}, {sum(map(len, tiles.values())) / 2**20:.1f} MB "
          f"| fingerprint {pack['fingerprint']}")

    write_review(pack)
    if args.publish:
        from bson import Binary

        from seed_mock_run import MOCK_DATABASE
        from tracker.config import setting
        from tracker.storage import MongoStore

        store = MongoStore(setting("MONGODB_URI"), MOCK_DATABASE)
        database = store.client[MOCK_DATABASE]
        key = f"{pack['game']}:{pack['fingerprint']}"
        # The pack that was newest until now, whose editor edits may carry over.
        previous = database["map_packs"].find_one({"game": pack["game"], "_id": {"$ne": key}}, sort=[("published", -1)])
        database["map_pictures"].delete_many({"pack": key})
        database["map_pictures"].insert_many(
            [{"_id": f"{key}:{name}", "pack": key, "name": name, "png": Binary(data)} for name, data in tiles.items()])
        database["map_packs"].replace_one(
            {"_id": key}, {"_id": key, "game": pack["game"], "published": datetime.now(timezone.utc), "pack": pack}, upsert=True)
        print(f"published to the '{MOCK_DATABASE}' database")
        area_names = {area["id"]: area["name"] for area in pack["areas"]}
        doors_by_area = {area["id"]: area.get("entrances", []) for area in pack["areas"]}
        if args.import_edits_from:
            # Someone's edited map (on the site's database, say) is the one to keep: every square they edited
            # comes, apart from where the build removed something on purpose. The Great Marsh's old marker (it used to be drawn into the sea) is not
            # carried, nor those of the routes that bend, which the build puts in the square where they turn.
            theirs = store.client[args.import_edits_from]
            newest = theirs["map_packs"].find_one({"game": pack["game"]}, sort=[("published", -1)])
            if newest and newest["_id"] != key:
                carry_edits(database, newest["_id"], key, tiles, source=theirs, only_unchanged=False,
                            skip=SKIP_EDITS, skip_markers={"Great Marsh"} | BENT_ROUTES, names=area_names, replaced=PLAN_SQUARES, keep=PLAN_KEEP,
                            entrances=doors_by_area)
        elif previous:
            carry_edits(database, previous["_id"], key, tiles, skip=SKIP_EDITS, replaced=PLAN_SQUARES, keep=PLAN_KEEP,
                        entrances=doors_by_area)
        store.close()


if __name__ == "__main__":
    main()
