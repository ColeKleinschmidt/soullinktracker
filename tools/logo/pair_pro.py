"""The Nuzlocke Tracker logo: two interlocked capture balls (blue and orange), drawn on a 48 x 48 pixel grid and written as SVG.

Each ring is a ball seen as a ring: coloured top half, white bottom half. Rings are lit from the upper left like a tube (so each looks round), the left ring
passes over the right one at the top crossing and under it at the bottom, with a cast shadow where one passes over the other, and a soft drop shadow.

Edges are one pixel wide (a pixel of the ring that touches empty space on its four sides), so curves have no doubled or one-off pixels; shading patches smaller
than MIN_PATCH pixels are merged into what surrounds them. Run:  python pair_pro.py <output folder>
Writes 06b-balls-{two-tone,solid,swap,deep}-{light,dark}.svg: two-tone is coloured top / white bottom, solid is one colour a ring, swap gives each ring the
partner's colour on its lower half, deep makes the lower half a deeper shade of its own colour."""
import math
import os
import sys

N = 48
INK = "#14213d"
LIGHT = (-0.55, -0.65, 0.52)  # towards the light: upper left, a little towards the viewer
_len = math.sqrt(sum(v * v for v in LIGHT))
LIGHT = tuple(v / _len for v in LIGHT)

RAMPS = {  # dark, base, light, highlight
    "blue": ["#1d5a93", "#3b8fd9", "#6fbdfb", "#c4eaff"],
    "orange": ["#c25a08", "#ff961c", "#ffc15c", "#ffe8b4"],
    "white": ["#9fb0d3", "#dfe8f9", "#f4f7ff", "#ffffff"],
    "blue_deep": ["#0f3355", "#1d5a93", "#3b8fd9", "#6fbdfb"],
    "orange_deep": ["#7a3503", "#c25a08", "#ff961c", "#ffc15c"],
}
TILES = {
    "light": {"bg": "#fbf9f1", "shadow": "#e3ddc8"},
    "dark": {"bg": "#1c2947", "shadow": "#101a33"},
}

R, T = 10.5, 6.5                       # middle radius and thickness of a ring
CY, CA, CB = 23.5, 17.75, 30.25        # centre row, left ring centre, right ring centre
RO, RI = R + T / 2, R - T / 2
MIN_PATCH = 4                          # a patch of one shade smaller than this joins its surroundings
NEIGHBOURS = ((1, 0), (-1, 0), (0, 1), (0, -1))


def level(s):
    return 0 if s < 0.5 else 1 if s < 0.93 else 2 if s < 1.07 else 3


def ring_cells(cx, top, bottom):
    """-> {(x, y): (material, shade or None for the outline)} for the ring centred at cx."""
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
        cells[(px, py)] = (top if (dy < 0 or not bottom) else bottom, s)
    return cells


def build(bottoms):
    """bottoms: the material of the lower half of the (left, right) ring; None keeps the ring one colour."""
    ring_a = ring_cells(CA, "blue", bottoms[0])
    ring_b = ring_cells(CB, "orange", bottoms[1])
    cells = {}
    for key in set(ring_a) | set(ring_b):
        a, b = ring_a.get(key), ring_b.get(key)
        # at the top crossing the left ring is in front, at the bottom the right one
        cells[key] = (a if key[1] < CY else b) if (a and b) else (a or b)
    # a shadow falls on the ring behind from the ring in front (light from the upper left)
    for (px, py), (mat, s) in list(cells.items()):
        if s is None:
            continue
        behind, front = (ring_b, ring_a) if py < CY else (ring_a, ring_b)
        if (px, py) in behind and (px, py) not in front and any((px - k, py - k) in front for k in (1, 2, 3)):
            cells[(px, py)] = (mat, s - 0.32)
    # where a tube slips under the other ring, a pixel that joins the rest of the tube by only one side is a one-pixel nub: it becomes outline
    tips = [key for key, (mat, s) in cells.items()
            if mat != "line" and sum(cells.get((key[0] + ox, key[1] + oy), ("line",))[0] != "line" for ox, oy in NEIGHBOURS) <= 1]
    for key in tips:
        cells[key] = ("line", None)
    return cells


def shaded_levels(cells):
    """The shade level of every painted pixel. The white halves use two shades only (a lit edge showed as stray bright strips); patches of one
    shade smaller than MIN_PATCH take the commonest shade of the same material around them, so there are no specks and no one-pixel nubs."""
    lv = {}
    for key, (mat, s) in cells.items():
        if mat != "line":
            lv[key] = (mat, min(level(s), 1) if mat == "white" else level(s))
    for _ in range(3):
        out = dict(lv)
        seen = set()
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


def pixels(cells, tile):
    """Every painted pixel of the logo on the given tile, as {(x, y): "#rrggbb"} (the tile's own colour is not included)."""
    t = TILES[tile]
    lv = shaded_levels(cells)
    colours = {key: (INK if mat == "line" else RAMPS[mat][lv[key][1]]) for key, (mat, s) in cells.items()}
    # drop shadow: the silhouette moved down and right; a bare pixel with three painted neighbours (a gap inside a hole) is shadow too
    shadow = {}
    for (px, py) in colours:
        for ox, oy in ((1, 2), (2, 2), (2, 3), (1, 3)):
            q = (px + ox, py + oy)
            if q not in colours and 0 <= q[0] < N and 0 <= q[1] < N:
                shadow[q] = t["shadow"]
    painted = {**shadow, **colours}
    for py in range(N):
        for px in range(N):
            if (px, py) not in painted and sum((px + ox, py + oy) in painted for ox, oy in NEIGHBOURS) >= 3:
                shadow[(px, py)] = t["shadow"]
    return {**shadow, **colours}


def svg(cells, tile, title):
    t = TILES[tile]
    painted = pixels(cells, tile)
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
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}" width="256" height="256" role="img" aria-label="{title}">'
            f'<title>{title}</title><rect width="{N}" height="{N}" rx="{N * 14 / 64:.2f}" fill="{t["bg"]}"/><g shape-rendering="crispEdges">{paths}</g></svg>')


if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    looks = (
        ("two-tone", ("white", "white")),      # coloured top, white bottom
        ("solid", (None, None)),               # one colour per ring
        ("swap", ("orange", "blue")),          # each ring's bottom half is the partner's colour
        ("deep", ("blue_deep", "orange_deep")),  # bottom half a deeper shade of its own colour
    )
    for name, bottoms in looks:
        cells = build(bottoms)
        for tile in ("light", "dark"):
            with open(os.path.join(out, f"06b-balls-{name}-{tile}.svg"), "w", encoding="utf-8", newline=chr(10)) as f:
                f.write(svg(cells, tile, "The Nuzlocke Tracker: two interlocked capture balls, blue and orange") + chr(10))
            print("wrote", name, tile)
