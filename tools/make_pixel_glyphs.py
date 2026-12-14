"""Writes the site's pixel lettering (tools/build_font.py's glyphs) as a table the game's worker can draw with, one pixel at a time, onto the game's own pixels: text that stays crisp
at any size the game is shown at, as the game's own text is. `py tools/make_pixel_glyphs.py` writes web/src/emulator/pixelGlyphs.ts."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_font  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "web" / "src" / "emulator" / "pixelGlyphs.ts"


def main() -> None:
    table = {}
    for char, (top, art) in build_font.GLYPHS.items():
        rows = art.split()
        table[char] = [top, rows]
    lines = [
        "// The site's pixel lettering as rows of pixels (made by tools/make_pixel_glyphs.py from tools/build_font.py: do not edit). Each glyph is [the row it starts on, its rows of",
        "// '#' (ink) and '.'], on a grid ten rows tall with the baseline below row 7; digits are six wide in a line and every other letter is its width and one more.",
        "export const GLYPHS: Record<string, [number, string[]]> = " + json.dumps(table, ensure_ascii=False, separators=(",", ":")) + ";",
        "",
    ]
    OUT.write_text("\n".join(lines), encoding="utf8")
    print(f"{len(table)} glyphs written")


if __name__ == "__main__":
    main()
