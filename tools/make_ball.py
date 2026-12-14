"""Draws the loading Poké Ball (web/src/preview/preview.css, `.ball`) as a 16 by 16 pixel picture and prints it as the CSS data address.

    .venv/Scripts/python tools/make_ball.py            # prints the `background-image` value
    .venv/Scripts/python tools/make_ball.py --svg out.svg   # also writes the picture, to look at

Pixel by pixel from a circle (outline, a red top, a white bottom, the band with its button, a little light and shade), in the site's own colours
(docs/ART_DIRECTION.md): ink, the brand red, cream. Each row is joined into runs, one path a colour, so the picture is about a kilobyte.
"""
import math
import sys
from urllib.parse import quote

N = 16
COLOURS = {"K": "#1c2947", "R": "#d23b34", "r": "#f08a80", "S": "#a82a26", "W": "#fbf9f1", "w": "#c3cde3"}


def pixel(x, y):
    dx, dy = x + 0.5 - N / 2, y + 0.5 - N / 2
    d = math.hypot(dx, dy)
    if d > N / 2:
        return None
    if d > 6.5:
        return "K"
    if abs(dy) <= 0.9:
        # The band, with the button's white in the middle of it.
        return "W" if abs(dx) <= 0.9 else "K"
    if abs(dx) <= 1.6 and abs(dy) <= 1.6:
        # The button's frame above and below the band.
        return "K"
    if dy < 0:
        if math.hypot(x + 0.5 - 4.6, y + 0.5 - 4.2) <= 1.3:
            return "r"
        if dx + dy > -1.0 and d > 4.6:
            return "S"
        return "R"
    if dx + dy > 6.4 and d > 4.6:
        return "w"
    return "W"


def svg():
    grid = [[pixel(x, y) for x in range(N)] for y in range(N)]
    paths = {}
    for y, row in enumerate(grid):
        x = 0
        while x < N:
            colour = row[x]
            if colour is None:
                x += 1
                continue
            start = x
            while x < N and row[x] == colour:
                x += 1
            paths.setdefault(colour, []).append(f"M{start} {y}h{x - start}v1h-{x - start}z")
    body = "".join(f'<path fill="{COLOURS[key]}" d="{"".join(runs)}"/>' for key, runs in paths.items())
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}" shape-rendering="crispEdges">{body}</svg>'


if __name__ == "__main__":
    picture = svg()
    if "--svg" in sys.argv:
        open(sys.argv[sys.argv.index("--svg") + 1], "w", encoding="utf-8").write(picture)
    print(f'url("data:image/svg+xml,{quote(picture, safe="/:,=-_.!~*()")}")')
