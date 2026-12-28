"""Six example logos for The Nuzlocke Tracker (the owner asked for a few, 2026-12-28): the same navy tile and blue and orange as the chosen mark (pair_pro.py), new ideas drawn from
plain shapes (no official artwork). Run:  python nuzlocke_options.py <output folder> [<the folder holding 06b-balls-solid-dark.svg, to put the current mark on the sheet>]
Writes 1-headstone, 2-cracked-ball, 3-n-ball, 4-halo-ball, 5-map-pin, 6-run-sheet as SVG and sheet.html (each large and at 48, 32 and 16 px). The picked one is to be redrawn on the 48 px
grid, like the current mark, so it stays sharp as a favicon."""
import os, sys
out = sys.argv[1]
INK, TILE, SHADOW = "#14213d", "#1c2947", "#101a33"
BLUE = ["#1d5a93", "#3b8fd9", "#6fbdfb", "#c4eaff"]
ORANGE = ["#c25a08", "#ff961c", "#ffc15c", "#ffe8b4"]
WHITE = ["#9fb0d3", "#dfe8f9", "#f4f7ff", "#ffffff"]

def svg(name, label, body, defs=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="256" height="256" role="img" aria-label="{label}"><title>{label}</title>'
            f'<defs>{defs}</defs><rect width="48" height="48" rx="10.5" fill="{TILE}"/>{body}</svg>')

def ball(uid, cx, cy, r, top, bottom, band=None, ow=None, button=None):
    band = band or r * 0.2
    ow = ow or max(1.2, r * 0.1)
    button = button or r * 0.3
    clip = f'<clipPath id="{uid}"><circle cx="{cx}" cy="{cy}" r="{r}"/></clipPath>'
    g = (f'<g clip-path="url(#{uid})"><rect x="{cx-r}" y="{cy-r}" width="{2*r}" height="{r}" fill="{top[1]}"/>'
         f'<rect x="{cx-r}" y="{cy}" width="{2*r}" height="{r}" fill="{bottom[1]}"/>'
         f'<path d="M{cx-r} {cy-r} h{r*0.9} q-{r*0.9} {r*0.5} -{r*0.55} {r*1.3} q-{r*0.35} -{r*0.5} -{r*0.35} -{r*1.3}z" fill="{top[2]}" opacity="0.55"/>'
         f'<rect x="{cx-r}" y="{cy+r*0.45}" width="{2*r}" height="{r*0.6}" fill="{bottom[0]}" opacity="0.55"/>'
         f'<rect x="{cx-r}" y="{cy-band/2}" width="{2*r}" height="{band}" fill="{INK}"/></g>'
         f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{INK}" stroke-width="{ow}"/>'
         f'<circle cx="{cx}" cy="{cy}" r="{button}" fill="{WHITE[2]}" stroke="{INK}" stroke-width="{band*0.62}"/>')
    return clip, g

logos = []

# 1  Headstone: the fallen, with the ball as its mark
clip, b = ball("c1", 24, 23.5, 7.2, ORANGE, WHITE, band=1.7, ow=1.2, button=2.3)
stone = ('<path d="M13 40V19.5a11 11 0 0 1 22 0V40z" fill="#dfe8f9" stroke="#14213d" stroke-width="1.6" stroke-linejoin="round"/>'
         '<path d="M30.5 12.2a11 11 0 0 1 4.5 7.3V40h-5.5V16.5z" fill="#9fb0d3" opacity="0.75"/>'
         '<path d="M16.5 15a8 8 0 0 1 4-4" stroke="#fff" stroke-width="1.4" fill="none" stroke-linecap="round" opacity="0.9"/>'
         '<rect x="9.5" y="38.8" width="29" height="3.6" rx="1.2" fill="#9fb0d3" stroke="#14213d" stroke-width="1.4"/>'
         '<path d="M11 38.8v-2.2M12.6 38.8l-.4-2.8M36.8 38.8v-2.6M38.4 38.8l.4-2.2" stroke="#6fbdfb" stroke-width="1.2" fill="none" stroke-linecap="round"/>')
logos.append(("1-headstone", "Headstone: a Nuzlocke run's fallen, with a capture ball as its mark", svg("1", "Headstone with a capture ball", stone + b, clip)))

# 2  Cracked ball: a ball that has been lost
clip, b = ball("c2", 24, 24, 16.5, BLUE, WHITE, band=3.2, ow=1.8, button=4.6)
crack = ('<path d="M31.5 7.2 27 14.4l5.2 4.3-6.4 5.6 4.2 4.1-5.7 7.4 1.6 5.2" fill="none" stroke="#1c2947" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>'
         '<path d="M31.5 7.2 27 14.4l5.2 4.3-6.4 5.6 4.2 4.1-5.7 7.4 1.6 5.2" fill="none" stroke="#ff961c" stroke-width="1" stroke-linejoin="round" stroke-linecap="round"/>')
logos.append(("2-cracked-ball", "Cracked ball: a Pokemon that has fainted for good", svg("2", "Cracked capture ball", b + crack, clip)))

# 3  N ball: the initial on the ball, one stroke in each player's colour
clip, b = ball("c3", 24, 24, 17.5, BLUE, BLUE, band=0.01, ow=1.8, button=0.01)
n = ('<rect x="14.6" y="13.8" width="4.8" height="20.4" fill="#f4f7ff" stroke="#14213d" stroke-width="1.2" stroke-linejoin="round"/>'
     '<rect x="28.6" y="13.8" width="4.8" height="20.4" fill="#f4f7ff" stroke="#14213d" stroke-width="1.2" stroke-linejoin="round"/>'
     '<path d="M14.6 13.8h5.2L33.4 34.2h-5.2z" fill="#ff961c" stroke="#14213d" stroke-width="1.2" stroke-linejoin="round"/>'
     '<path d="M16.3 14.6h2.4l12.6 18.9" fill="none" stroke="#ffc15c" stroke-width="1" stroke-linecap="round" opacity="0.9"/>')
logos.append(("3-n-ball", "N ball: Nuzlocke's initial on a capture ball", svg("3", "The letter N on a blue capture ball", b + n, clip)))

# 4  Halo: a lost Pokemon remembered
clip, b = ball("c4", 24, 29, 12.5, ORANGE, WHITE, band=2.6, ow=1.6, button=3.6)
halo = ('<ellipse cx="24" cy="9.6" rx="9" ry="3.1" fill="none" stroke="#14213d" stroke-width="4.4"/>'
        '<ellipse cx="24" cy="9.6" rx="9" ry="3.1" fill="none" stroke="#ffc15c" stroke-width="2.2"/>'
        '<path d="M16.5 8.8c1.8-1.2 4.5-1.8 7.5-1.8" fill="none" stroke="#ffe8b4" stroke-width="1" stroke-linecap="round"/>')
logos.append(("4-halo-ball", "Halo ball: the ones you lost, remembered", svg("4", "A capture ball with a halo", b + halo, clip)))

# 5  Map pin: first encounter of each place, tracked
clip, b = ball("c5", 24, 19.5, 8.6, BLUE, WHITE, band=2, ow=1.4, button=2.7)
pin = ('<path d="M24 45.2C22 42.6 9.6 30.6 9.6 19.5a14.4 14.4 0 0 1 28.8 0C38.4 30.6 26 42.6 24 45.2z" fill="#ff961c" stroke="#14213d" stroke-width="1.8" stroke-linejoin="round"/>'
       '<path d="M32.5 8.6a14.4 14.4 0 0 1 5.9 10.9c0 7.4-5.5 14.6-10.6 20.2l-2.2 2.8c3.9-5 10-12.4 10-21.5 0-4.1-1.1-8-3.1-12.4z" fill="#c25a08" opacity="0.6"/>'
       '<path d="M14.2 16.5a10.4 10.4 0 0 1 5-6.4" stroke="#ffe8b4" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
       '<ellipse cx="24" cy="47" rx="5" ry="1" fill="#101a33"/>')
logos.append(("5-map-pin", "Map pin: your first encounter on every route, tracked", svg("5", "A map pin holding a capture ball", pin + b, clip)))

# 6  Run sheet: a checklist of the party
rows = ""
ys = [13.2, 22.6, 32.0]
marks = ["ok", "ok", "dead"]
for y, m in zip(ys, marks):
    rows += f'<rect x="13" y="{y-3.2}" width="22" height="6.4" rx="2" fill="#dfe8f9"/>'
    if m == "ok":
        rows += f'<circle cx="16.8" cy="{y}" r="2.1" fill="#3b8fd9" stroke="#14213d" stroke-width="1"/><path d="M15.8 {y} l.9 1 1.7-2" stroke="#fff" stroke-width="1" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
        rows += f'<rect x="21" y="{y-1}" width="11.5" height="2" rx="1" fill="#9fb0d3"/>'
    else:
        rows += f'<circle cx="16.8" cy="{y}" r="2.1" fill="#ff961c" stroke="#14213d" stroke-width="1"/><path d="M15.7 {y-1.1} l2.2 2.2M17.9 {y-1.1} l-2.2 2.2" stroke="#fff" stroke-width="1.2" stroke-linecap="round"/>'
        rows += f'<rect x="21" y="{y-1}" width="11.5" height="2" rx="1" fill="#ffc15c"/><path d="M20.4 {y} h13" stroke="#c25a08" stroke-width="1" />'
sheet = ('<rect x="9.5" y="5.5" width="29" height="37" rx="4" fill="#f4f7ff" stroke="#14213d" stroke-width="1.8"/>'
         '<rect x="17" y="3.4" width="14" height="5.4" rx="2.2" fill="#ff961c" stroke="#14213d" stroke-width="1.6"/>' + rows +
         '<path d="M14.5 37.8h19" stroke="#9fb0d3" stroke-width="1.4" stroke-linecap="round"/><path d="M14.5 40h10" stroke="#9fb0d3" stroke-width="1.4" stroke-linecap="round"/>')
logos.append(("6-run-sheet", "Run sheet: every Pokemon ticked off or lost", svg("6", "A checklist with two ticks and one loss", sheet)))

os.makedirs(out, exist_ok=True)
for name, label, s in logos:
    open(f"{out}/{name}.svg", "w", encoding="utf-8").write(s)

cur = open(os.path.join(sys.argv[2], "06b-balls-solid-dark.svg"), encoding="utf-8").read() if len(sys.argv) > 2 else ""
cells = ""
for name, label, s in ([("0-current", "Current mark (two linked balls)", cur)] if cur else []) + logos:
    small = lambda px, bg: f'<span style="display:inline-block;width:{px}px;height:{px}px;background:{bg};padding:6px;border-radius:8px;box-sizing:content-box">{s.replace(chr(34)+"256"+chr(34), chr(34)+str(px)+chr(34))}</span>'
    cells += (f'<div class="c"><div class="big">{s}</div><div class="row">{small(48, "#fff")}{small(32, "#fff")}{small(16, "#fff")}</div><p>{name.split("-",1)[1] if "-" in name else name}</p></div>')
open(f"{out}/sheet.html", "w", encoding="utf-8").write(f'<!doctype html><meta charset="utf-8"><style>body{{margin:0;padding:24px;background:#eef3f8;font:15px system-ui;display:grid;grid-template-columns:repeat(4,300px);gap:20px}}.c{{background:#fff;border-radius:12px;padding:16px;text-align:center}}.big svg{{width:256px;height:256px}}.row{{display:flex;gap:10px;justify-content:center;align-items:center;margin-top:10px}}p{{margin:8px 0 0}}</style>{cells}')
print("ok", len(logos))
