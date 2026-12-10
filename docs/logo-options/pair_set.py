"""Soul Link Tracker logo, solid rings (blue and orange) with a Pokemon motif, 48 x 48 pixel grid, written as SVG.

The rings are lit from the upper left like tubes; the left ring passes over the right at the top crossing and under it at the bottom, with a cast shadow
where one passes over the other. Under them is a flat oval ground shadow like the one under a battle sprite (not an offset copy of the rings).
Run:  python pair_set.py <output folder>   Writes set-<name>-{dark,light}.svg for each motif."""
import math
import os
import sys

N = 48
INK = "#14213d"
LIGHT = (-0.55, -0.65, 0.52)
_len = math.sqrt(sum(v * v for v in LIGHT))
LIGHT = tuple(v / _len for v in LIGHT)
RAMPS = {  # dark, base, light, highlight
    "blue": ["#1d5a93", "#3b8fd9", "#6fbdfb", "#c4eaff"],
    "orange": ["#c25a08", "#ff961c", "#ffc15c", "#ffe8b4"],
}
TILES = {
    "light": {"bg": "#fbf9f1", "ground": "#e3ddc8"},
    "dark": {"bg": "#1c2947", "ground": "#0f1830"},
}
R, T = 10.5, 6.5
CA, CB = 17.75, 30.25
RO, RI = R + T / 2, R - T / 2
MIN_PATCH = 4
NEIGHBOURS = ((1, 0), (-1, 0), (0, 1), (0, -1))
CY = 23.5  # the row the rings are centred on; each motif sets its own


def level(s):
    return 0 if s < 0.5 else 1 if s < 0.93 else 2 if s < 1.07 else 3


def ring_cells(cx, top):
    mask = {}
    for py in range(N):
        for px in range(N):
            d = math.hypot(px + 0.5 - cx, py + 0.5 - CY)
            if RI <= d <= RO:
                mask[(px, py)] = d
    cells = {}
    for (px, py), d in mask.items():
        if any((px + ox, py + oy) not in mask for ox, oy in NEIGHBOURS):
            cells[(px, py)] = ("line", None)
            continue
        dx, dy = px + 0.5 - cx, py + 0.5 - CY
        u = max(-1.0, min(1.0, (d - R) / (T / 2 - 1.0)))
        nz = math.sqrt(1 - u * u)
        s = 0.34 + 0.8 * max(0.0, u * dx / d * LIGHT[0] + u * dy / d * LIGHT[1] + nz * LIGHT[2])
        cells[(px, py)] = (top, s)
    return cells


def build():
    ring_a, ring_b = ring_cells(CA, "blue"), ring_cells(CB, "orange")
    cells = {}
    for key in set(ring_a) | set(ring_b):
        a, b = ring_a.get(key), ring_b.get(key)
        cells[key] = (a if key[1] < CY else b) if (a and b) else (a or b)
    for (px, py), (mat, s) in list(cells.items()):
        if s is None:
            continue
        behind, front = (ring_b, ring_a) if py < CY else (ring_a, ring_b)
        if (px, py) in behind and (px, py) not in front and any((px - k, py - k) in front for k in (1, 2, 3)):
            cells[(px, py)] = (mat, s - 0.32)
    tips = [key for key, (mat, s) in cells.items()
            if mat != "line" and sum(cells.get((key[0] + ox, key[1] + oy), ("line",))[0] != "line" for ox, oy in NEIGHBOURS) <= 1]
    for key in tips:
        cells[key] = ("line", None)
    return cells


def shaded_levels(cells):
    lv = {key: (mat, level(s)) for key, (mat, s) in cells.items() if mat != "line"}
    for _ in range(3):
        out, seen = dict(lv), set()
        for start in lv:
            if start in seen:
                continue
            patch, stack = [start], [start]
            seen.add(start)
            while stack:
                x, y = stack.pop()
                for ox, oy in NEIGHBOURS:
                    q = (x + ox, y + oy)
                    if q in lv and q not in seen and lv[q] == lv[start]:
                        seen.add(q)
                        patch.append(q)
                        stack.append(q)
            if len(patch) < MIN_PATCH:
                around = {}
                for x, y in patch:
                    for ox, oy in NEIGHBOURS:
                        q = (x + ox, y + oy)
                        if q in lv and lv[q] != lv[start] and lv[q][0] == lv[start][0]:
                            around[lv[q][1]] = around.get(lv[q][1], 0) + 1
                if around:
                    best = max(sorted(around), key=around.get)
                    for key in patch:
                        out[key] = (lv[start][0], best)
        lv = out
    return lv


# ---- the motifs: each returns pixel dicts {(x, y): colour} drawn under and over the rings ----

def ellipse(cx, cy, rx, ry, colour):
    return {(px, py): colour for py in range(N) for px in range(N) if ((px + 0.5 - cx) / rx) ** 2 + ((py + 0.5 - cy) / ry) ** 2 <= 1}


def sprite(rows, x0, y0, palette):
    out = {}
    for j, row in enumerate(rows):
        for i, ch in enumerate(row):
            if ch in palette:
                out[(x0 + i, y0 + j)] = palette[ch]
    return out


def ground(tile, cy_rings):
    return ellipse(24, cy_rings + RO + 2.3, 14.5, 2.1, TILES[tile]["ground"])


def motif_plain(tile):
    return 22.5, {}, ground(tile, 22.5), {}


def motif_ball_tile(tile):
    cy = 22.5
    top, bottom, belt = ("#16213c", "#2d4175", "#0c1429") if tile == "dark" else ("#e9e4d2", "#ffffff", "#2a3b66")
    under = {}
    for py in range(N):
        for px in range(N):
            dy = py + 0.5 - cy
            under[(px, py)] = belt if abs(dy) <= 1.6 else (top if dy < 0 else bottom)
    g = ellipse(24, cy + RO + 2.3, 14.5, 2.1, "#1d2c52" if tile == "dark" else "#cfc9b3")
    return cy, under, g, {}


def motif_hp_bar(tile):
    cy = 20.0
    frame, empty = ("#dfe8f9", "#34497c") if tile == "dark" else ("#2a3b66", "#d8d2bd")
    x0, x1, y0 = 8, 39, 41
    bar = {}
    for x in range(x0 - 1, x1 + 2):
        for y in range(y0 - 1, y0 + 5):
            edge = x in (x0 - 1, x1 + 1) or y in (y0 - 1, y0 + 4)
            bar[(x, y)] = frame if edge else empty
    fill = int((x1 - x0 + 1) * 0.72)
    for x in range(x0, x0 + fill):
        for j, c in enumerate(("#8ef0a4", "#34b862", "#34b862", "#1f8a45")):
            bar[(x, y0 + j)] = c
    return cy, {}, {**ground(tile, cy), **bar}, {}


def motif_sparkles(tile):
    cy = 23.0
    big = [(0, -3), (0, -2), (0, -1), (0, 0), (0, 1), (0, 2), (0, 3), (-3, 0), (-2, 0), (-1, 0), (1, 0), (2, 0), (3, 0), (-1, -1), (1, -1), (-1, 1), (1, 1)]
    small = [(0, -2), (0, -1), (0, 0), (0, 1), (0, 2), (-2, 0), (-1, 0), (1, 0), (2, 0)]
    spark = {}
    for (cx, cy2, shape) in ((40, 8, big), (8, 10, small)):
        for dx, dy in shape:
            spark[(cx + dx, cy2 + dy)] = "#ffd23f"
        spark[(cx, cy2)] = "#fff6c8"
        if shape is big:
            for dx, dy in ((0, -1), (0, 1), (-1, 0), (1, 0)):
                spark[(cx + dx, cy2 + dy)] = "#fff6c8"
    return cy, {}, ground(tile, cy), spark


def motif_grass(tile):
    cy = 21.0
    blade = {"d": "#1c7a3e", "g": "#2fae5a", "l": "#7be08f"}
    heights = [2, 4, 3, 6, 4, 6, 3, 4, 2]
    out = {}
    for x0, base in ((3, 45), (36, 45)):
        for i, h in enumerate(heights):
            for k in range(h):
                y = base - k
                out[(x0 + i, y)] = blade["l"] if k == h - 1 and h > 2 else blade["d"] if k < 1 else blade["g"]
    return cy, {}, {**ground(tile, cy), **out}, {}


def motif_encounter(tile):
    """The '!' bubble that pops up when a trainer or a wild Pokemon spots you."""
    cy = 25.0
    rows = [".OOOOOO.",
            "OWWWWWWO",
            "OWWRRWWO",
            "OWWRRWWO",
            "OWWRRWWO",
            "OWWWWWWO",
            "OWWRRWWO",
            "OWWWWWWO",
            ".OOOOOO."]
    bubble = sprite(rows, 37, 3, {"O": "#0c1429" if tile == "dark" else INK, "W": "#f4f7ff", "R": "#e8452c"})
    return cy, {}, ground(tile, cy), bubble


MOTIFS = {
    "plain": motif_plain,
    "ball-tile": motif_ball_tile,
    "hp-bar": motif_hp_bar,
    "sparkles": motif_sparkles,
    "grass": motif_grass,
    "encounter": motif_encounter,
}


def render(name, tile):
    global CY
    cy, under, mid, over = MOTIFS[name](tile)
    CY = cy
    cells = build()
    lv = shaded_levels(cells)
    rings = {key: (INK if mat == "line" else RAMPS[mat][lv[key][1]]) for key, (mat, s) in cells.items()}
    painted = {**under, **mid, **rings, **over}
    t = TILES[tile]
    runs = {}
    for py in range(N):
        px = 0
        while px < N:
            c = painted.get((px, py))
            if not c:
                px += 1
                continue
            x2 = px
            while x2 + 1 < N and painted.get((x2 + 1, py)) == c:
                x2 += 1
            runs.setdefault(c, []).append(f"M{px} {py}h{x2 - px + 1}v1h-{x2 - px + 1}z")
            px = x2 + 1
    paths = "".join(f'<path fill="{c}" d="{"".join(d)}"/>' for c, d in runs.items())
    rx = N * 14 / 64
    title = "Soul Link Tracker: two interlocked capture balls, blue and orange"
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}" width="256" height="256" role="img" aria-label="{title}"><title>{title}</title>'
            f'<defs><clipPath id="tile"><rect width="{N}" height="{N}" rx="{rx:.2f}"/></clipPath></defs>'
            f'<rect width="{N}" height="{N}" rx="{rx:.2f}" fill="{t["bg"]}"/><g clip-path="url(#tile)" shape-rendering="crispEdges">{paths}</g></svg>')


if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for name in MOTIFS:
        for tile in ("dark", "light"):
            with open(os.path.join(out, f"set-{name}-{tile}.svg"), "w", encoding="utf-8", newline=chr(10)) as f:
                f.write(render(name, tile) + chr(10))
        print("wrote", name)
