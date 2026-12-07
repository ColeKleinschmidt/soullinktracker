#!/usr/bin/env python3
"""A bench for the map's pictures: draw one square or one room from the ROM in seconds, list what a land file is made of, and put the live
map's pictures beside the mock database's, without a full build (which takes ten minutes).

    .venv/Scripts/python -X utf8 tools/map_lab.py ROM square 19 7 --scale 2 --out sq.png      one square of the overworld, as the build draws it
    .venv/Scripts/python -X utf8 tools/map_lab.py ROM room 311 --out room.png                  the picture of one map's room (a map number)
    .venv/Scripts/python -X utf8 tools/map_lab.py ROM materials 165                            what land file 165 is made of: textures, heights, triangles
    .venv/Scripts/python -X utf8 tools/map_lab.py ROM textures 58 61                           the see-through textures of a building set and a map set
    .venv/Scripts/python tools/map_lab.py compare 19_7.png 19_13.png --out sheet.png           live (top row) against mock (bottom row)

It is the first tool to reach for when a picture is wrong: reproduce the square here, change the renderer (tools/nds_models.py) or the layout,
and look again, then build once. See .claude/skills/map-terrain/reference/05-iterating.md for the loop.
"""

from __future__ import annotations

import argparse
import io
import struct
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

import build_map_pack as b  # noqa: E402
from nds_models import Canvas, Model, Textures  # noqa: E402
from nds_rom import Rom, archive  # noqa: E402

SIDE = b.SQUARE * b.DETAIL


class Game:
    """What the builder reads from a ROM, opened once."""

    def __init__(self, path: str) -> None:
        self.rom = Rom(path)
        names = b.location_names(archive(self.rom.file("msgdata/pl_msg.narc")))
        self.map_count = len(self.rom.file("fielddata/maptable/mapname.bin")) // 16
        self.matrices = archive(self.rom.file("fielddata/mapmatrix/map_matrix.narc"))
        self.land = archive(self.rom.file("fielddata/land_data/land_data.narc"))
        self.area_data = archive(self.rom.file("fielddata/areadata/area_data.narc"))
        self.map_textures = archive(self.rom.file("fielddata/areadata/area_map_tex/map_tex_set.narc"))
        self.building_textures = archive(self.rom.file("fielddata/areadata/area_build_model/areabm_texset.narc"))
        self.headers = b.map_headers(self.rom.program(), self.map_count, len(self.matrices),
                                     len(archive(self.rom.file("fielddata/encountdata/pl_enc_data.narc"))),
                                     len(archive(self.rom.file("fielddata/eventdata/zone_event.narc"))), len(names))
        self.place = [names[row[10]] for row in self.headers]
        self.grid = b.matrix_grid(self.matrices[0])
        squares = [(i % self.grid[0], i // self.grid[0]) for i, file in enumerate(self.grid[3]) if file != 0xFFFF and file < len(self.land)]
        self.left, self.top = min(x for x, _ in squares), min(y for _, y in squares)

    def square(self, x: int, y: int) -> tuple[int, int, int, str]:
        """(land file, building set, map set, area name) of the pack square (x, y)."""
        index = (y + self.top) * self.grid[0] + x + self.left
        building_set, map_set = struct.unpack_from("<2H", self.area_data[self.headers[self.grid[2][index]][0]])
        return self.grid[3][index], building_set, map_set, self.place[self.grid[2][index]]


def draw_square(game: Game, x: int, y: int, game_alpha: bool = False, sea: bool = True) -> Image.Image:
    """One square of the overworld drawn the way the build draws it (`game_alpha` False is the overworld's approved look; see
    nds_models.Textures._decode), the sea round it and bridge shadows over nothing filled in."""
    file, building_set, map_set, _ = game.square(x, y)
    # One square drawn through the same renderer as the whole map, on a grid that holds only it.
    one = (1, 1, [game.grid[2][(y + game.top) * game.grid[0] + x + game.left]], [file])
    backdrop = None if sea else (lambda x0, y0, w, h: np.full((h, w, 3), 255, np.uint8))
    return b.render_world(game.rom, game.headers, one, 0, 0, 1, 1, set(), backdrop=backdrop, quiet=True, game_alpha=game_alpha)


def draw_room(game: Game, index: int) -> Image.Image:
    """The picture the builder makes of map `index`'s matrix, on the dark ground rooms are drawn on."""
    matrix = game.headers[index][2]
    w, h, header_of_square, lands = b.matrix_grid(game.matrices[matrix])
    grid = (w, h, header_of_square if any(header_of_square) else [index] * (w * h), lands)
    void = np.array((24, 28, 44), np.uint8)
    return b.render_world(game.rom, game.headers, grid, 0, 0, w, h, set(), backdrop=lambda x0, y0, ww, hh: np.full((hh, ww), 1, np.uint8)[..., None] * void, quiet=True)


def materials(game: Game, file: int) -> None:
    blob = game.land[file]
    sizes = struct.unpack_from("<4I", blob)
    mesh = Model(blob, 16 + sizes[0] + sizes[1])
    found = defaultdict(list)
    for index, points, _, _ in mesh.parts:
        material = mesh.materials[index]
        found[(material["texture"], material["alpha"])].append(points)
    print(f"land file {file}: {sizes[1] // 48} objects")
    for (texture, alpha), lists in sorted(found.items()):
        p = np.concatenate([part.reshape(-1, 3) for part in lists])
        print(f"  {texture:16s} alpha {alpha:2d} triangles {sum(len(part) for part in lists):5d}  y {p[:, 1].min():7.1f}..{p[:, 1].max():7.1f}  "
              f"x {p[:, 0].min():7.1f}..{p[:, 0].max():7.1f}  z {p[:, 2].min():7.1f}..{p[:, 2].max():7.1f}")
    for i in range(sizes[1] // 48):
        number, x, y, z = struct.unpack_from("<I3i", blob, 16 + sizes[0] + 48 * i)
        print(f"  object {number} at {x / 4096:.0f} {y / 4096:.0f} {z / 4096:.0f}")


def textures(game: Game, building_set: int, map_set: int) -> None:
    """The textures whose pixels are see-through (A3I5 and A5I3), with the alpha the game gives them and what the overworld's look gives them."""
    for kind, narc, number in (("map", game.map_textures, map_set), ("build", game.building_textures, building_set)):
        found = Textures(narc[number])
        for name, param in sorted(found.textures.items()):
            if param >> 26 & 7 in (1, 6):
                game_alpha, overworld = found.image(name, next(iter(found.palettes)), True), found.image(name, next(iter(found.palettes)), False)
                print(f"{kind} {name:16s} alpha of the game {sorted(set(game_alpha[..., 3].ravel().tolist()))[-3:]}  in the overworld {sorted(set(overworld[..., 3].ravel().tolist()))[-3:]}")


def compare(names: list[str], out: str, scale: int) -> None:
    """The newest pack's pictures of the live database (top row) and the mock database (bottom row), with the editor's edits over them."""
    from tracker.config import setting
    from tracker.storage import MongoStore

    rows = []
    for database in ("soullink", "soullink_mock"):
        db = MongoStore(setting("MONGODB_URI"), database).client[database]
        key = db["map_packs"].find_one({"game": "platinum"}, sort=[("published", -1)])["_id"]
        pictures = []
        for name in names:
            found = db["map_overrides"].find_one({"_id": f"{key}:{name}"}) or db["map_pictures"].find_one({"_id": f"{key}:{name}"})
            pictures.append(Image.open(io.BytesIO(bytes(found["png"]))).convert("RGB") if found else Image.new("RGB", (SIDE, SIDE), (255, 0, 255)))
        rows.append(pictures)
    width, height = rows[0][0].size
    sheet = Image.new("RGB", (len(names) * (width + 8), 2 * (height + 8)), (255, 255, 255))
    for r, pictures in enumerate(rows):
        for c, picture in enumerate(pictures):
            sheet.paste(picture, (c * (width + 8), r * (height + 8)))
    sheet.resize((sheet.width * scale, sheet.height * scale), Image.Resampling.NEAREST).save(out)
    print(f"live above, mock below: {out}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("what", choices=["square", "room", "materials", "textures", "compare"])
    parser.add_argument("args", nargs="+", help="a ROM path first (not for compare), then the numbers the command needs; compare takes picture names")
    parser.add_argument("--out", default="map_lab.png")
    parser.add_argument("--scale", type=int, default=1)
    parser.add_argument("--game-alpha", action="store_true", help="draw see-through textures with the game's own alpha, not the overworld's look")
    parser.add_argument("--no-sea", action="store_true", help="white behind the land, not the sea")
    options = parser.parse_args()
    if options.what == "compare":
        compare(options.args, options.out, options.scale)
        return 0
    game = Game(options.args[0])
    numbers = [int(n) for n in options.args[1:]]
    if options.what == "square":
        picture = draw_square(game, numbers[0], numbers[1], options.game_alpha, not options.no_sea)
    elif options.what == "room":
        picture = draw_room(game, numbers[0])
    elif options.what == "materials":
        materials(game, numbers[0])
        return 0
    else:
        textures(game, numbers[0], numbers[1])
        return 0
    picture.resize((picture.width * options.scale, picture.height * options.scale), Image.Resampling.NEAREST).save(options.out)
    print(f"{options.out}: {picture.width * options.scale} x {picture.height * options.scale}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
