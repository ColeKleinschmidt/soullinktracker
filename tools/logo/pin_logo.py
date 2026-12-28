"""The Nuzlocke Tracker logo: a blue map pin holding a capture ball (orange top, white bottom), on a TRANSPARENT background (the owner, 2026-12-28: "i like the blue pin with the
pokeball, but it should be a transparent background"). Drawn from plain shapes in a 48 x 48 box, scaled so the pin fills it, with a dark outline that lets it sit on a light or a dark page.

    from pin_logo import svg
    svg()                       # the transparent logo (favicon.svg, logo.svg, every icon that may be transparent)
    svg(tile=True)              # the same on a solid navy square, for the one place that cannot be transparent: apple-touch-icon.png (iOS fills transparency with black)

Run it by itself to write tools/logo/nuzlocke-pin.svg (the master) and nuzlocke-pin-tile.svg:   python pin_logo.py
tools/make_icons.py makes every icon file from this. The look is only changed here."""
from __future__ import annotations

from pathlib import Path

INK, TILE = "#14213d", "#1c2947"
BLUE = ["#1d5a93", "#3b8fd9", "#6fbdfb", "#c4eaff"]
ORANGE = ["#c25a08", "#ff961c", "#ffc15c", "#ffe8b4"]
WHITE = ["#9fb0d3", "#dfe8f9", "#f4f7ff", "#ffffff"]
PIN = "M24 45.2C22 42.6 9.6 30.6 9.6 19.5a14.4 14.4 0 0 1 28.8 0C38.4 30.6 26 42.6 24 45.2z"
SHADE = "M32.5 8.6a14.4 14.4 0 0 1 5.9 10.9c0 7.4-5.5 14.6-10.6 20.2l-2.2 2.8c3.9-5 10-12.4 10-21.5 0-4.1-1.1-8-3.1-12.4z"
GLINT = "M14.2 16.5a10.4 10.4 0 0 1 5-6.4"
CX, CY, R = 24, 19.5, 8.6          # the ball in the pin's head
BAND, RING, BUTTON = 2, 1.4, 2.7
TITLE = "The Nuzlocke Tracker: a blue map pin holding a capture ball"


def _ball() -> str:
    top, bottom = ORANGE, WHITE
    return (
        f'<clipPath id="ball"><circle cx="{CX}" cy="{CY}" r="{R}"/></clipPath>'
        f'<g clip-path="url(#ball)"><rect x="{CX - R}" y="{CY - R}" width="{2 * R}" height="{R}" fill="{top[1]}"/>'
        f'<rect x="{CX - R}" y="{CY}" width="{2 * R}" height="{R}" fill="{bottom[1]}"/>'
        f'<path d="M{CX - R} {CY - R}h{R * 0.9}q-{R * 0.9} {R * 0.5} -{R * 0.55} {R * 1.3}q-{R * 0.35} -{R * 0.5} -{R * 0.35} -{R * 1.3}z" fill="{top[2]}" opacity="0.55"/>'
        f'<rect x="{CX - R}" y="{CY + R * 0.45}" width="{2 * R}" height="{R * 0.6}" fill="{bottom[0]}" opacity="0.55"/>'
        f'<rect x="{CX - R}" y="{CY - BAND / 2}" width="{2 * R}" height="{BAND}" fill="{INK}"/></g>'
        f'<circle cx="{CX}" cy="{CY}" r="{R}" fill="none" stroke="{INK}" stroke-width="{RING}"/>'
        f'<circle cx="{CX}" cy="{CY}" r="{BUTTON}" fill="{WHITE[2]}" stroke="{INK}" stroke-width="{BAND * 0.62}"/>'
    )


def _pin() -> str:
    return (
        f'<path d="{PIN}" fill="{BLUE[1]}" stroke="{INK}" stroke-width="1.8" stroke-linejoin="round"/>'
        f'<path d="{SHADE}" fill="{BLUE[0]}" opacity="0.6"/>'
        f'<path d="{GLINT}" stroke="{BLUE[3]}" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
        + _ball()
    )


def svg(tile: bool = False) -> str:
    """The logo as SVG text with no fixed size (a page sets it; the viewBox stays). The pin is about 30.6 by 41.9 with its outline: scaled to fill the box, or to 70 % on the tile."""
    scale = 0.74 if tile else 1.09
    body = f'<g transform="translate(24 24) scale({scale}) translate(-24 -25.15)">{_pin()}</g>'
    back = f'<rect width="48" height="48" fill="{TILE}"/>' if tile else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" role="img" aria-label="{TITLE}"><title>{TITLE}</title>{back}{body}</svg>')


if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    (here / "nuzlocke-pin.svg").write_text(svg() + "\n", encoding="utf-8", newline="\n")
    (here / "nuzlocke-pin-tile.svg").write_text(svg(tile=True) + "\n", encoding="utf-8", newline="\n")
    print("wrote nuzlocke-pin.svg and nuzlocke-pin-tile.svg in", here)
