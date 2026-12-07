#!/usr/bin/env python3
"""What the game says about every square of the overworld, and what its own Town Map says, side by side: the evidence for deciding
what the squares that have no map of their own really are (see `.claude/skills/map-terrain` and docs/MAP_EDITOR.md).

    .venv/Scripts/python -X utf8 tools/terrain_analysis.py "<game file>.nds"            # the three grids
    .venv/Scripts/python -X utf8 tools/terrain_analysis.py "<game file>.nds" --fit      # line the Town Map up with the squares

Prints, for the overworld matrix as the map pack has it (x and y count from the pack's own corner):
  1. **The game's own filler**: `#` a square with a named map, a letter for each kind of filler land file the game uses for squares with
     no name of their own (the legend says which: a forest, rock, deep or shallow water, snowy ground...), `.` nothing at all.
  2. **The Town Map's land**, in tens of percent of the square (9 = 90% or more, `-` = off the picture), when the layout file says how
     the Town Map lines up with the squares (`terrain.townMap`: scale and offset, found with --fit).
  3. **The Town Map's highland**, the same way: yellow-olive ground, where the mountains are.
and, when the layout file has terrain regions, which squares they leave out or give twice.
"""

from __future__ import annotations

import argparse
import json
import struct
import sys
from collections import deque
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import build_map_pack as pack  # noqa: E402
import town_map  # noqa: E402


def load(rom_path: str):
    """The overworld's squares: {(x, y): {"land": file or None, "name": area name or None}} counted from the pack's corner."""
    rom = pack.Rom(rom_path)
    names = pack.location_names(pack.archive(rom.file("msgdata/pl_msg.narc")))
    map_count = len(rom.file("fielddata/maptable/mapname.bin")) // 16
    encounters = pack.archive(rom.file("fielddata/encountdata/pl_enc_data.narc"))
    matrices = pack.archive(rom.file("fielddata/mapmatrix/map_matrix.narc"))
    events = pack.archive(rom.file("fielddata/eventdata/zone_event.narc"))
    headers = pack.map_headers(rom.program(), map_count, len(matrices), len(encounters), len(events), len(names))
    width, height, maps, land = pack.matrix_grid(matrices[0])
    used = [(i % width, i // width) for i, file in enumerate(land) if file != 0xFFFF]
    left, top = min(x for x, _ in used), min(y for _, y in used)
    right, bottom = max(x for x, _ in used), max(y for _, y in used)
    squares = {}
    for y in range(top, bottom + 1):
        for x in range(left, right + 1):
            i = y * width + x
            name = names[headers[maps[i]][10]] if maps[i] < len(headers) else None
            squares[(x - left, y - top)] = {"land": None if land[i] == 0xFFFF else land[i], "name": None if name in (None, "Mystery Zone") else name}
    return rom, squares, right - left + 1, bottom - top + 1


def town_masks(rom) -> dict[str, np.ndarray]:
    files = pack.archive(rom.file(town_map.FILE))
    picture = np.asarray(town_map.draw(files, **{"map_member": town_map.MEMBERS["map"], "tile_member": town_map.MEMBERS["tiles"],
                                                  "palette_member": town_map.MEMBERS["palette"]})).astype(int)

    def mask(colours):
        out = np.zeros(picture.shape[:2], bool)
        for colour in colours:
            out |= (picture == colour).all(axis=2)
        return out

    frame = np.zeros(picture.shape[:2], bool)  # the picture's blue border and the bar under it
    frame[:, :20] = frame[:, 237:] = True
    frame[168:] = True
    sea, high, lake = mask(town_map.SEA), mask(town_map.HIGHLAND), mask(town_map.LAKE)
    return {"land": ~sea & ~frame & ~lake, "high": high & ~frame, "valid": ~frame}


def share(mask: np.ndarray, x: int, y: int, fit: dict) -> float | None:
    """The part of square (x, y) that the mask covers, given how the Town Map lines up with the squares."""
    (sx, sy), (ox, oy) = fit["scale"], fit["offset"]
    x0, x1 = round(ox + x * sx), round(ox + (x + 1) * sx)
    y0, y1 = round(oy + y * sy), round(oy + (y + 1) * sy)
    x0, x1, y0, y1 = max(x0, 0), min(x1, mask.shape[1]), max(y0, 0), min(y1, mask.shape[0])
    if x1 <= x0 or y1 <= y0:
        return None
    return float(mask[y0:y1, x0:x1].mean())


def find_fit(masks: dict, squares: dict, cols: int, lines: int, deep: set[int], ground: set[int]) -> dict:
    """Scale and offset that make the Town Map's land cover the squares that are land (a named map, or the game's forest and rock
    filler) and its sea cover the deep water (the game's outermost water filler), coarse first and then fine."""
    land = {pos for pos, info in squares.items() if info["name"] or info["land"] in ground}
    # Definitely sea: squares of nothing or deep water joined to the edge of the grid through such squares, and two or more squares from any land.
    empty = {pos for pos, info in squares.items() if info["land"] is None or info["land"] in deep}
    seen = {pos for pos in empty if pos[0] in (0, cols - 1) or pos[1] in (0, lines - 1)}
    queue = deque(seen)
    while queue:
        x, y = queue.popleft()
        for other in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if other in empty and other not in seen:
                seen.add(other)
                queue.append(other)
    near = lambda pos: any(max(abs(pos[0] - q[0]), abs(pos[1] - q[1])) < 2 for q in land)
    sea = {pos for pos in seen if not near(pos)}
    integral = np.pad(np.cumsum(np.cumsum(masks["land"].astype(np.int64), 0), 1), ((1, 0), (1, 0)))
    lx, ly = np.array([p[0] for p in land]), np.array([p[1] for p in land])
    sx_, sy_ = np.array([p[0] for p in sea]), np.array([p[1] for p in sea])

    def shares(xs, ys, sx, sy, ox, oy):
        x0 = np.clip(np.round(ox + xs * sx).astype(int), 0, 256); x1 = np.clip(np.round(ox + (xs + 1) * sx).astype(int), 0, 256)
        y0 = np.clip(np.round(oy + ys * sy).astype(int), 0, 192); y1 = np.clip(np.round(oy + (ys + 1) * sy).astype(int), 0, 192)
        area = np.maximum((x1 - x0) * (y1 - y0), 1)
        total = integral[y1, x1] - integral[y0, x1] - integral[y1, x0] + integral[y0, x0]
        return np.where((x1 > x0) & (y1 > y0), total / area, 0.0)

    def score(sx, sy, ox, oy):
        return shares(lx, ly, sx, sy, ox, oy).mean() + (1 - shares(sx_, sy_, sx, sy, ox, oy)).mean()

    best = None
    for sx in np.arange(6.0, 10.01, 0.5):
        for sy in np.arange(6.0, 10.01, 0.5):
            for ox in range(-20, 41, 4):
                for oy in range(-20, 41, 4):
                    value = score(sx, sy, ox, oy)
                    if best is None or value > best[0]:
                        best = (value, sx, sy, ox, oy)
    _, bx, by, cx, cy = best
    for sx in np.arange(bx - 0.5, bx + 0.51, 0.25):
        for sy in np.arange(by - 0.5, by + 0.51, 0.25):
            for ox in range(cx - 4, cx + 5):
                for oy in range(cy - 4, cy + 5):
                    value = score(sx, sy, ox, oy)
                    if value > best[0]:
                        best = (value, sx, sy, ox, oy)
    value, sx, sy, ox, oy = best
    return {"scale": [round(float(sx), 2), round(float(sy), 2)], "offset": [int(ox), int(oy)], "score": round(float(value) / 2, 3)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("rom")
    parser.add_argument("--fit", action="store_true", help="find how the Town Map lines up with the squares (a minute or two)")
    parser.add_argument("--layout", default=str(ROOT / "tools" / "data" / "layout_platinum.json"))
    args = parser.parse_args()
    rom, squares, cols, lines = load(args.rom)
    layout = json.loads(Path(args.layout).read_text(encoding="utf-8")) if Path(args.layout).exists() else {}
    terrain = layout.get("terrain", {})
    filler_names = terrain.get("fillerNames", {})

    kinds = sorted({info["land"] for info in squares.values() if info["land"] is not None and not info["name"]})
    letters = {file: "abcdefghijklmnopqrstuvwxyz"[i] for i, file in enumerate(kinds)}
    print("1. What the game has (# a named map, . nothing, a letter for each kind of filler):")
    for file in kinds:
        count = sum(1 for info in squares.values() if info["land"] == file and not info["name"])
        print(f"   {letters[file]} = land file {file} ({filler_names.get(str(file), 'not named in the layout file')}), {count} squares")
    print("    " + "".join(str(x % 10) for x in range(cols)))
    for y in range(lines):
        print(f"{y:2}  " + "".join("#" if squares[(x, y)]["name"] else letters[squares[(x, y)]["land"]] if squares[(x, y)]["land"] is not None else "." for x in range(cols)))

    masks = town_masks(rom)
    fit = terrain.get("townMap")
    if args.fit:
        deep = {int(k) for k, v in filler_names.items() if "deep" in v}
        ground = {int(k) for k, v in filler_names.items() if any(word in v for word in ("forest", "rock", "ground"))} | set(terrain.get("fillers", {}).values())
        if not deep or not ground:
            raise SystemExit("terrain.fillerNames must name the deep-water filler and the land fillers (forest, rock, ground) for --fit.")
        fit = find_fit(masks, squares, cols, lines, deep, ground)
        print(f"\nTown Map fit: {json.dumps(fit)}   (put this in the layout file as terrain.townMap; the score is how much of the squares it explains)")
    if fit:
        for title, key in (("2. The Town Map's land", "land"), ("3. The Town Map's highland", "high")):
            print(f"\n{title}, tens of percent of each square (- off the picture):")
            print("    " + "".join(str(x % 10) for x in range(cols)))
            for y in range(lines):
                row = ""
                for x in range(cols):
                    value = share(masks[key], x, y, fit)
                    row += "-" if value is None else str(min(9, int(value * 10)))
                print(f"{y:2}  {row}")
    else:
        print("\n(No terrain.townMap in the layout file: run again with --fit to line the Town Map up with the squares.)")

    plan = {}
    for region in terrain.get("regions", []):
        for entry in region["squares"]:
            for pos in ([tuple(entry)] if len(entry) == 2 else [(x, y) for y in range(entry[1], entry[3] + 1) for x in range(entry[0], entry[2] + 1)]):
                plan.setdefault(pos, []).append(region["name"])
    if plan:
        twice = sorted(pos for pos, names in plan.items() if len(names) > 1)
        named = {pos for pos, info in squares.items() if info["name"]}
        left_out = sorted(pos for pos in squares if pos not in plan and pos not in named)
        print(f"\nTerrain regions: {len(plan)} squares in {len(terrain['regions'])} regions; in two regions: {twice[:10] or 'none'}; "
              f"named squares in a region: {sorted(p for p in plan if p in named)[:10] or 'none'}; "
              f"left out (the builder takes Mt. Coronet's middle itself): {left_out[:30] or 'none'}")


if __name__ == "__main__":
    main()
