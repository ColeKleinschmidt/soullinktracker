"""Pixel-art versions of logo 6 (Pair): a 32 x 32 grid drawn with discs and rings, written as SVG (2 units a pixel on a 64 unit tile)."""
import math, os, sys

OUT = sys.argv[1]
N = 32
INK, CREAM, WHITE = "#1c2947", "#fbf9f1", "#ffffff"
BLUE, BLUE_HI, BLUE_LO = "#4096d4", "#8fd0ff", "#2b75ad"
ORANGE, ORANGE_HI, ORANGE_LO = "#ff9f1c", "#ffd08a", "#d97a00"
YELLOW, PALE = "#ffd23f", "#dbe6fb"


class Grid:
    def __init__(self):
        self.p = [[None] * N for _ in range(N)]

    def put(self, x, y, c):
        if 0 <= x < N and 0 <= y < N:
            self.p[y][x] = c

    def each(self, fn, region=None):
        for y in range(N):
            for x in range(N):
                if region and not region(x, y):
                    continue
                c = fn(x + 0.5, y + 0.5)
                if c:
                    self.p[y][x] = c

    def rect(self, x0, y0, x1, y1, fill, line=None):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                edge = x in (x0, x1) or y in (y0, y1)
                self.put(x, y, line if (edge and line) else fill)

    def svg(self, title):
        runs = {}
        for y in range(N):
            x = 0
            while x < N:
                c = self.p[y][x]
                if not c:
                    x += 1
                    continue
                x2 = x
                while x2 + 1 < N and self.p[y][x2 + 1] == c:
                    x2 += 1
                runs.setdefault(c, []).append(f"M{x*2} {y*2}h{(x2-x+1)*2}v2h-{(x2-x+1)*2}z")
                x = x2 + 1
        paths = "".join(f'<path fill="{c}" d="{"".join(d)}"/>' for c, d in runs.items())
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="256" height="256" role="img" aria-label="{title}">'
                f'<title>{title}</title><rect width="64" height="64" rx="14" fill="{CREAM}"/><g shape-rendering="crispEdges">{paths}</g></svg>')


def ball(g, cx, cy, r, top, hi, lo):
    """A two-tone capture ball: coloured top, white bottom, dark outline, band and button."""
    def paint(x, y):
        dx, dy = x - cx, y - cy
        d = math.hypot(dx, dy)
        if d > r:
            return None
        if d > r - 1:
            return INK
        if d < 2.7:
            return WHITE if d < 1.5 else INK
        if abs(dy) < 1:
            return INK
        if dy < 0:
            if dx < -1.5 and dy < -2.5 and d > r - 3.2 and d < r - 1.6:
                return hi
            if dx > 0 and d > r - 2.2:
                return lo
            return top
        if dx > 1 and d > r - 2.2:
            return PALE
        return WHITE
    g.each(paint)


def rings(g, ax, bx, cy, R, t, color_a, color_b, balls=False, hi=None):
    """Two interlocked rings; with balls=True each is a hollow ball: coloured top half, white bottom half, equator band."""
    ro, ri = R + t / 2, R - t / 2

    def ring(cx, top):
        def paint(x, y):
            dx, dy = x - cx, y - cy
            d = math.hypot(dx, dy)
            if d > ro or d < ri:
                return None
            if d > ro - 1 or d < ri + 1:
                return INK
            if balls:
                if abs(dy) < 1:
                    return INK
                return top if dy < 0 else WHITE
            return top
        return paint

    g.each(ring(ax, color_a))
    g.each(ring(bx, color_b))
    # the left ring passes over the right one at the top crossing, under it at the bottom
    mid = (ax + bx) / 2
    g.each(ring(ax, color_a), region=lambda x, y: abs(x + 0.5 - mid) < (bx - ax) / 2 - 1.5 and y + 0.5 < cy)


def sparkle(g, cx, cy):
    for dx, dy in [(0, -3), (0, -2), (0, 2), (0, 3), (-3, 0), (-2, 0), (2, 0), (3, 0)]:
        g.put(cx + dx, cy + dy, INK)
    g.rect(cx - 1, cy - 1, cx + 1, cy + 1, YELLOW, INK)
    g.put(cx, cy, WHITE)
    g.put(cx, cy - 1, YELLOW)
    # a lit cross around it
    for dx, dy in [(0, -2), (0, 2), (-2, 0), (2, 0)]:
        g.put(cx + dx, cy + dy, YELLOW)
    for dx, dy in [(0, -3), (0, 3), (-3, 0), (3, 0)]:
        g.put(cx + dx, cy + dy, INK)


def variant_a():
    g = Grid()
    ball(g, 10.0, 10.0, 7.5, BLUE, BLUE_HI, BLUE_LO)
    ball(g, 22.0, 22.0, 7.5, ORANGE, ORANGE_HI, ORANGE_LO)
    g.rect(13, 13, 18, 18, YELLOW, INK)  # the link between the two balls
    g.rect(15, 15, 16, 16, INK)
    g.put(14, 14, WHITE)
    return g.svg("Pair, pixel: two capture balls, blue and orange, joined by a link")


def variant_b():
    g = Grid()
    rings(g, 11.0, 21.0, 16.0, 6.0, 5.0, BLUE, ORANGE)
    # a ball button where the rings meet
    g.each(lambda x, y: (INK if math.hypot(x - 16, y - 16) > 2.1 else WHITE) if math.hypot(x - 16, y - 16) < 3.7 else None)
    return g.svg("Pair, pixel: two interlocked rings with a capture-ball button where they meet")


def variant_d():
    g = Grid()
    rings(g, 11.0, 21.0, 16.0, 6.0, 5.0, BLUE, ORANGE, balls=True)
    return g.svg("Pair, pixel: two interlocked hollow capture balls, blue and orange")


os.makedirs(OUT, exist_ok=True)
for name, fn in [("06a-pair-balls-linked", variant_a), ("06b-pair-rings-button", variant_b), ("06d-pair-hollow-balls", variant_d)]:
    with open(os.path.join(OUT, name + ".svg"), "w", encoding="utf-8", newline="\n") as f:
        f.write(fn() + "\n")
    print("wrote", name)
