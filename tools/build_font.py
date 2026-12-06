#!/usr/bin/env python3
"""Build the preview's pixel font, an original design in the style of the
lettering in the DS-era games.

    py tools/build_font.py        # needs: py -m pip install fonttools

Each glyph is drawn below on a grid ten pixels tall: row 0 is for accents,
capitals fill rows 1-7, small letters rows 3-7, and tails rows 8-9. The text is
crisp when the CSS font size is a multiple of 10px.
"""

from __future__ import annotations

from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

OUTPUT = Path(__file__).resolve().parent.parent / "web" / "src" / "preview" / "font" / "soullink-pixel.ttf"
PIXEL = 100  # font units
BASELINE = 8  # the first row below the baseline

# "top rows" is the first row a drawing starts on; "#" is ink.
CAPS = 1
SMALL = 3
GLYPHS: dict[str, tuple[int, str]] = {}


def add(char: str, top: int, art: str) -> None:
    GLYPHS[char] = (top, art)


for char, art in {
    "A": ".###. #...# #...# ##### #...# #...# #...#",
    "B": "####. #...# #...# ####. #...# #...# ####.",
    "C": ".###. #...# #.... #.... #.... #...# .###.",
    "D": "####. #...# #...# #...# #...# #...# ####.",
    "E": "##### #.... #.... ####. #.... #.... #####",
    "F": "##### #.... #.... ####. #.... #.... #....",
    "G": ".###. #...# #.... #.### #...# #...# .####",
    "H": "#...# #...# #...# ##### #...# #...# #...#",
    "I": "### .#. .#. .#. .#. .#. ###",
    "J": "..### ...#. ...#. ...#. ...#. #..#. .##..",
    "K": "#...# #..#. #.#.. ##... #.#.. #..#. #...#",
    "L": "#.... #.... #.... #.... #.... #.... #####",
    "M": "#...# ##.## #.#.# #.#.# #...# #...# #...#",
    "N": "#...# ##..# ##..# #.#.# #..## #..## #...#",
    "O": ".###. #...# #...# #...# #...# #...# .###.",
    "P": "####. #...# #...# ####. #.... #.... #....",
    "Q": ".###. #...# #...# #...# #.#.# #..#. .##.#",
    "R": "####. #...# #...# ####. #.#.. #..#. #...#",
    "S": ".#### #.... #.... .###. ....# ....# ####.",
    "T": "##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..",
    "U": "#...# #...# #...# #...# #...# #...# .###.",
    "V": "#...# #...# #...# #...# #...# .#.#. ..#..",
    "W": "#...# #...# #...# #.#.# #.#.# ##.## #...#",
    "X": "#...# #...# .#.#. ..#.. .#.#. #...# #...#",
    "Y": "#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..",
    "Z": "##### ....# ...#. ..#.. .#... #.... #####",
    "0": ".###. #...# #..## #.#.# ##..# #...# .###.",
    "1": "..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.",
    "2": ".###. #...# ....# ...#. ..#.. .#... #####",
    "3": "####. ....# ....# .###. ....# ....# ####.",
    "4": "...#. ..##. .#.#. #..#. ##### ...#. ...#.",
    "5": "##### #.... ####. ....# ....# #...# .###.",
    "6": ".###. #.... #.... ####. #...# #...# .###.",
    "7": "##### ....# ...#. ..#.. .#... .#... .#...",
    "8": ".###. #...# #...# .###. #...# #...# .###.",
    "9": ".###. #...# #...# .#### ....# ....# .###.",
    "!": "# # # # # . #",
    "?": ".###. #...# ....# ...#. ..#.. ..... ..#..",
    "#": ".#.#. .#.#. ##### .#.#. ##### .#.#. .#.#.",
    "$": "..#.. .#### #.#.. .###. ..#.# ####. ..#..",
    "%": "##..# ##.#. ...#. ..#.. .#... .#.## #..##",
    "&": ".##.. #..#. #.#.. .#... #.#.# #..#. .##.#",
    "(": ".# #. #. #. #. #. .#",
    ")": "#. .# .# .# .# .# #.",
    "/": "....# ...#. ...#. ..#.. .#... .#... #....",
    "\\": "#.... .#... .#... ..#.. ...#. ...#. ....#",
    "@": ".###. #...# #.### #.#.# #.### #.... .####",
    "[": "## #. #. #. #. #. ##",
    "]": "## .# .# .# .# .# ##",
    "{": "..# .#. .#. #.. .#. .#. ..#",
    "}": "#.. .#. .#. ..# .#. .#. #..",
    "|": "# # # # # # #",
}.items():
    add(char, CAPS, art)

for char, art in {
    "a": ".###. ....# .#### #...# .####",
    "c": ".###. #...# #.... #...# .###.",
    "e": ".###. #...# ##### #.... .###.",
    "m": "##.#. #.#.# #.#.# #.#.# #.#.#",
    "n": "####. #...# #...# #...# #...#",
    "o": ".###. #...# #...# #...# .###.",
    "r": "#.## ##.. #... #... #...",
    "s": ".#### #.... .###. ....# ####.",
    "u": "#...# #...# #...# #...# .####",
    "v": "#...# #...# #...# .#.#. ..#..",
    "w": "#...# #.#.# #.#.# #.#.# .#.#.",
    "x": "#...# .#.#. ..#.. .#.#. #...#",
    "z": "##### ...#. ..#.. .#... #####",
}.items():
    add(char, SMALL, art)

# Small letters with tails.
add("g", SMALL, ".#### #...# #...# #...# .#### ....# .###.")
add("p", SMALL, "####. #...# #...# #...# ####. #.... #....")
add("q", SMALL, ".#### #...# #...# #...# .#### ....# ....#")
add("y", SMALL, "#...# #...# #...# #...# .#### ....# .###.")

# Tall small letters.
add("b", CAPS, "#.... #.... ####. #...# #...# #...# ####.")
add("d", CAPS, "....# ....# .#### #...# #...# #...# .####")
add("f", CAPS, "..## .#.. #### .#.. .#.. .#.. .#..")
add("h", CAPS, "#.... #.... ####. #...# #...# #...# #...#")
add("i", CAPS, "# . # # # # #")
add("j", CAPS, "..# ... ..# ..# ..# ..# ..# #.# .#.")
add("k", CAPS, "#... #... #..# #.#. ##.. #.#. #..#")
add("l", CAPS, "#. #. #. #. #. #. .#")
add("t", CAPS, ".#.. .#.. #### .#.. .#.. .#.. ..##")
add("é", 0, "...#. ..#.. ..... .###. #...# ##### #.... .###.")

# Punctuation and symbols, placed where they sit on the line.
add(".", 7, "#")
add(",", 7, ".# .# #.")
add(":", 4, "# . . #")
add(";", 4, ".# .. .. .# #.")
add("'", 1, "# #")
add("’", 1, ".# .# #.")
add("‘", 1, ".# #. #.")
add('"', 1, "#.# #.#")
add("“", 1, ".#.# #.#. #.#.")
add("”", 1, ".#.# .#.# #.#.")
add("`", 1, "#. .#")
add("^", 1, ".#. #.#")
add("_", 8, "#####")
add("-", 5, "####")
add("–", 5, "#####")
add("—", 5, "#######")
add("−", 5, "#####")
add("+", 3, "..#.. ..#.. ##### ..#.. ..#..")
add("=", 4, "##### ..... #####")
add("*", 2, "#.#.# .###. #.#.#")
add("~", 4, ".#..# #.##.")
add("<", 2, "...# ..#. .#.. #... .#.. ..#. ...#")
add(">", 2, "#... .#.. ..#. ...# ..#. .#.. #...")
add("·", 4, "## ##")
add("…", 7, "#.#.#")
add("×", 3, "#...# .#.#. ..#.. .#.#. #...#")
add("½", 0, "#.... #...# #..#. ..#.. .#.## #...# ...#. ..###")
add("¼", 0, "#.... #...# #..#. ..#.. .#.#. #.##. ..### ...#.")
# The Poké Dollar: a P whose stem is crossed by two bars (the same shape as the shop badge on the map).
add("₽", 1, "####. #...# #...# ####. ##### #.... #####")
add("♂", 1, "...### ....## .###.# #...#. #...#. #...#. .###..")
add("♀", 1, ".###. #...# #...# .###. ..#.. ##### ..#..")
add("★", 1, "...#... ...#... ####### .#####. ..###.. .##.##. .#...#.")
add("▲", 3, "..#.. .###. #####")
add("▼", 4, "##### .###. ..#..")


def rows_of(char: str) -> dict[int, str]:
    top, art = GLYPHS[char]
    drawn = art.split()
    assert len({len(row) for row in drawn}) == 1, f"uneven rows in {char!r}"
    assert top + len(drawn) <= 10, f"{char!r} is too tall"
    return {top + index: row for index, row in enumerate(drawn)}


def outlines(cells: set[tuple[int, int]]) -> list[list[tuple[int, int]]]:
    """Trace the edge of a set of pixels, so neighbours join with no seams."""
    edges: set[tuple[tuple[int, int], tuple[int, int]]] = set()
    for x, y in cells:
        corners = [(x, y), (x, y + 1), (x + 1, y + 1), (x + 1, y)]  # clockwise, y up
        for start, end in zip(corners, corners[1:] + corners[:1]):
            if (end, start) in edges:
                edges.remove((end, start))
            else:
                edges.add((start, end))
    leaving: dict[tuple[int, int], list[tuple[int, int]]] = {}
    for start, end in edges:
        leaving.setdefault(start, []).append(end)
    contours = []
    while leaving:
        start = min(leaving)
        path, here, came = [start], start, (0, 1)
        while True:
            ends = leaving[here]
            # Where two pixels touch at a corner, turn right to keep them apart.
            end = max(ends, key=lambda e: came[1] * (e[0] - here[0]) - came[0] * (e[1] - here[1]))
            ends.remove(end)
            if not ends:
                del leaving[here]
            came = (end[0] - here[0], end[1] - here[1])
            here = end
            if here == start:
                break
            path.append(here)
        # Drop points in the middle of a straight run.
        keep = [
            point for i, point in enumerate(path)
            if not (path[i - 1][0] == point[0] == path[(i + 1) % len(path)][0]
                    or path[i - 1][1] == point[1] == path[(i + 1) % len(path)][1])
        ]
        contours.append(keep)
    return contours


def build() -> None:
    names = {char: f"uni{ord(char):04X}" for char in GLYPHS}
    order = [".notdef", "space", *names.values()]
    glyphs, widths = {}, {}

    def draw(name: str, cells: set[tuple[int, int]], advance: int) -> None:
        pen = TTGlyphPen(None)
        for contour in outlines(cells):
            pen.moveTo((contour[0][0] * PIXEL, contour[0][1] * PIXEL))
            for x, y in contour[1:]:
                pen.lineTo((x * PIXEL, y * PIXEL))
            pen.closePath()
        glyphs[name] = pen.glyph()
        left = min((x for x, _ in cells), default=0)
        widths[name] = (advance * PIXEL, left * PIXEL)

    draw(".notdef", {(x, y) for x in range(4) for y in range(7) if x in (0, 3) or y in (0, 6)}, 5)
    draw("space", set(), 4)
    for char, name in names.items():
        rows = rows_of(char)
        cells = {
            (x, BASELINE - 1 - row)
            for row, line in rows.items()
            for x, mark in enumerate(line)
            if mark == "#"
        }
        width = len(next(iter(rows.values())))
        # Digits share one width so numbers line up in columns.
        draw(name, cells, 6 if char.isdigit() else width + 1)

    font = FontBuilder(unitsPerEm=10 * PIXEL, isTTF=True)
    font.setupGlyphOrder(order)
    cmap = {ord(char): name for char, name in names.items()}
    cmap[0x20] = cmap[0xA0] = "space"
    font.setupCharacterMap(cmap)
    font.setupGlyf(glyphs)
    font.setupHorizontalMetrics(widths)
    ascent, descent = BASELINE * PIXEL, (10 - BASELINE) * PIXEL
    font.setupHorizontalHeader(ascent=ascent, descent=-descent)
    font.setupNameTable({"familyName": "SoulLink Pixel", "styleName": "Regular"})
    font.setupOS2(sTypoAscender=ascent, sTypoDescender=-descent, sTypoLineGap=0,
                  usWinAscent=ascent, usWinDescent=descent, sxHeight=5 * PIXEL, sCapHeight=7 * PIXEL)
    font.setupPost()
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    font.save(OUTPUT)
    print(f"Wrote {OUTPUT.name}: {len(GLYPHS)} glyphs, {OUTPUT.stat().st_size:,} bytes")
    missing = [chr(c) for c in range(33, 127) if chr(c) not in GLYPHS]
    print("Missing printable ASCII:", missing or "none")


if __name__ == "__main__":
    build()
