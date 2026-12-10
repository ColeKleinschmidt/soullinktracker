"""Makes every icon file from the logo's own pixels (docs/logo-options/pair_pro.py), so none of them is ever a blurry copy of another.

The logo is two interlocked rings on a dark tile, solid colours, drawn on a 48 by 48 grid (the owner's choice; see the logo entry in
.claude/skills/add-game/reference/11-ui-conventions.md). To change the look, change pair_pro.py and run this again:

    .venv/Scripts/python -X utf8 tools/make_icons.py

Writes web/public: favicon.svg, logo.svg, favicon.ico (16, 32, 48), favicon-32.png, apple-touch-icon.png (180, a plain square: iOS rounds it
itself), icon-192.png, icon-512.png; and tools/helper/assets: soullink.ico (16 to 256) and soullink-256.png for the helper's tray and program.
At 16 pixels the rings carry the icon and the shadow does not survive; a hand-drawn 16 by 16 is on the TODO list.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
LOGO_SCRIPT = ROOT / "docs" / "logo-options" / "pair_pro.py"
PUBLIC = ROOT / "web" / "public"
ASSETS = ROOT / "tools" / "helper" / "assets"
MASTER = 960  # 20 pixels for every logo pixel: sharp, and a whole number
CORNER = 14 / 64  # the rounded tile's corner radius as a fraction of its side, as in the SVG


def load_logo():
    spec = importlib.util.spec_from_file_location("pair_pro", LOGO_SCRIPT)
    module = importlib.util.module_from_spec(spec)
    sys.modules["pair_pro"] = module
    spec.loader.exec_module(module)
    return module


def hex_colour(text: str) -> tuple[int, int, int]:
    return int(text[1:3], 16), int(text[3:5], 16), int(text[5:7], 16)


def master_image(logo, rounded: bool) -> Image.Image:
    """The logo at MASTER pixels, with a transparent outside if `rounded`."""
    cells = logo.build((None, None))  # solid rings
    painted = logo.pixels(cells, "dark")
    small = Image.new("RGB", (logo.N, logo.N), hex_colour(logo.TILES["dark"]["bg"]))
    for (x, y), colour in painted.items():
        small.putpixel((x, y), hex_colour(colour))
    image = small.resize((MASTER, MASTER), Image.NEAREST).convert("RGBA")
    if rounded:
        scale = 4  # the corner is drawn four times larger and shrunk, so its edge is smooth
        mask = Image.new("L", (MASTER * scale, MASTER * scale), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, MASTER * scale - 1, MASTER * scale - 1), radius=MASTER * scale * CORNER, fill=255)
        image.putalpha(mask.resize((MASTER, MASTER), Image.LANCZOS))
    return image


def at(image: Image.Image, size: int) -> Image.Image:
    return image.resize((size, size), Image.LANCZOS)


def main() -> None:
    logo = load_logo()
    ASSETS.mkdir(parents=True, exist_ok=True)
    cells = logo.build((None, None))
    svg = logo.svg(cells, "dark", "Soul Link Tracker: two interlocked capture balls, blue and orange")
    # A page may show it at any size, so the fixed size is dropped (the viewBox stays).
    sized = svg.replace(' width="256" height="256"', "", 1)
    (PUBLIC / "favicon.svg").write_text(sized + "\n", encoding="utf-8", newline="\n")
    (PUBLIC / "logo.svg").write_text(sized + "\n", encoding="utf-8", newline="\n")

    rounded = master_image(logo, True)
    square = master_image(logo, False)
    at(rounded, 32).save(PUBLIC / "favicon-32.png")
    at(rounded, 192).save(PUBLIC / "icon-192.png")
    at(rounded, 512).save(PUBLIC / "icon-512.png")
    at(square, 180).convert("RGB").save(PUBLIC / "apple-touch-icon.png")
    rounded.save(PUBLIC / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    at(rounded, 256).save(ASSETS / "soullink-256.png")
    rounded.save(ASSETS / "soullink.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    for folder in (PUBLIC, ASSETS):
        for path in sorted(folder.iterdir()):
            if path.suffix in (".png", ".ico", ".svg"):
                print(f"{path.relative_to(ROOT)}  {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()
