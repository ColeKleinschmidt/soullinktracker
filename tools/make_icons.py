"""Makes every icon file from the logo (tools/logo/pin_logo.py: a blue map pin holding a capture ball, on a transparent background), so none of them is a blurry copy of another.

The owner chose the pin on 2026-12-28 (see the logo entry in .claude/skills/add-game/reference/11-ui-conventions.md). To change the look, change pin_logo.py and run this again:

    .venv/Scripts/python -X utf8 tools/make_icons.py

Needs Node and Chrome (tools/render_svg.mjs draws the SVG at each size, in a headless Chrome, with a transparent background).
Writes web/public: favicon.svg, logo.svg, favicon.ico (16, 32, 48), favicon-32.png, icon-192.png, icon-512.png (all transparent), and apple-touch-icon.png (180, on a navy square:
iOS fills a transparent icon with black); and tools/helper/assets: soullink.ico (16 to 256) and soullink-256.png for the helper's tray and program (transparent).
"""

from __future__ import annotations

import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools" / "logo"))
import pin_logo  # noqa: E402

PUBLIC = ROOT / "web" / "public"
ASSETS = ROOT / "tools" / "helper" / "assets"
SIZES = (16, 24, 32, 48, 64, 128, 192, 256, 512)


def render(svg_text: str, sizes: tuple[int, ...], folder: Path) -> dict[int, bytes]:
    """The SVG as PNG bytes at each size (transparent where the SVG is)."""
    folder.mkdir(parents=True, exist_ok=True)
    source = folder / "source.svg"
    source.write_text(svg_text, encoding="utf-8", newline="\n")
    subprocess.run(["node", str(ROOT / "tools" / "render_svg.mjs"), str(source), str(folder), *map(str, sizes)], check=True)
    return {size: (folder / f"{size}.png").read_bytes() for size in sizes}


def ico(pictures: list[bytes], sizes: list[int]) -> bytes:
    """A Windows icon file holding PNG pictures (256 is written as 0, as the format says)."""
    head = struct.pack("<HHH", 0, 1, len(pictures))
    offset = 6 + 16 * len(pictures)
    entries, data = b"", b""
    for size, png in zip(sizes, pictures):
        entries += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(png), offset + len(data))
        data += png
    return head + entries + data


def main() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    # A page may show it at any size, so there is no fixed size in the SVG (the viewBox stays).
    clear = pin_logo.svg()
    (PUBLIC / "favicon.svg").write_text(clear + "\n", encoding="utf-8", newline="\n")
    (PUBLIC / "logo.svg").write_text(clear + "\n", encoding="utf-8", newline="\n")
    with tempfile.TemporaryDirectory() as work:
        folder = Path(work)
        clear_png = render(clear, SIZES, folder / "clear")
        tile_png = render(pin_logo.svg(tile=True), (180,), folder / "tile")
    (PUBLIC / "favicon-32.png").write_bytes(clear_png[32])
    (PUBLIC / "icon-192.png").write_bytes(clear_png[192])
    (PUBLIC / "icon-512.png").write_bytes(clear_png[512])
    (PUBLIC / "apple-touch-icon.png").write_bytes(tile_png[180])
    (PUBLIC / "favicon.ico").write_bytes(ico([clear_png[16], clear_png[32], clear_png[48]], [16, 32, 48]))
    (ASSETS / "soullink-256.png").write_bytes(clear_png[256])
    helper = [16, 24, 32, 48, 64, 128, 256]
    (ASSETS / "soullink.ico").write_bytes(ico([clear_png[size] for size in helper], helper))
    for folder in (PUBLIC, ASSETS):
        for path in sorted(folder.iterdir()):
            if path.suffix in (".png", ".ico", ".svg"):
                print(f"{path.relative_to(ROOT)}  {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()
