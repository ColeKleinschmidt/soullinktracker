"""Six variations on the map-pin logo for The Nuzlocke Tracker (the owner picked the map pin of nuzlocke_options.py, 2026-12-28, and asked for six like it): same navy tile, blue and
orange, shapes drawn plain (no official artwork). Run:  python pin_options.py <output folder> [<folder holding 5-map-pin.svg, to put the pick on the sheet>]
Writes pin-1-blue ... pin-6-tick as SVG and sheet.html (each large and at 48, 32 and 16 px)."""
import os, sys
out = sys.argv[1]
INK, TILE = "#14213d", "#1c2947"
BLUE = ["#1d5a93", "#3b8fd9", "#6fbdfb", "#c4eaff"]
ORANGE = ["#c25a08", "#ff961c", "#ffc15c", "#ffe8b4"]
WHITE = ["#9fb0d3", "#dfe8f9", "#f4f7ff", "#ffffff"]
PIN = "M24 45.2C22 42.6 9.6 30.6 9.6 19.5a14.4 14.4 0 0 1 28.8 0C38.4 30.6 26 42.6 24 45.2z"
SHADE = "M32.5 8.6a14.4 14.4 0 0 1 5.9 10.9c0 7.4-5.5 14.6-10.6 20.2l-2.2 2.8c3.9-5 10-12.4 10-21.5 0-4.1-1.1-8-3.1-12.4z"
GLINT = "M14.2 16.5a10.4 10.4 0 0 1 5-6.4"

def svg(label, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="256" height="256" role="img" aria-label="{label}"><title>{label}</title>'
            f'<rect width="48" height="48" rx="10.5" fill="{TILE}"/>{body}</svg>')

def ball(uid, cx, cy, r, top, bottom, band, ow, button):
    clip = f'<clipPath id="{uid}"><circle cx="{cx}" cy="{cy}" r="{r}"/></clipPath>'
    g = (f'{clip}<g clip-path="url(#{uid})"><rect x="{cx-r}" y="{cy-r}" width="{2*r}" height="{r}" fill="{top[1]}"/>'
         f'<rect x="{cx-r}" y="{cy}" width="{2*r}" height="{r}" fill="{bottom[1]}"/>'
         f'<path d="M{cx-r} {cy-r} h{r*0.9} q-{r*0.9} {r*0.5} -{r*0.55} {r*1.3} q-{r*0.35} -{r*0.5} -{r*0.35} -{r*1.3}z" fill="{top[2]}" opacity="0.55"/>'
         f'<rect x="{cx-r}" y="{cy+r*0.45}" width="{2*r}" height="{r*0.6}" fill="{bottom[0]}" opacity="0.55"/>'
         f'<rect x="{cx-r}" y="{cy-band/2}" width="{2*r}" height="{band}" fill="{INK}"/></g>'
         f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{INK}" stroke-width="{ow}"/>'
         f'<circle cx="{cx}" cy="{cy}" r="{button}" fill="{WHITE[2]}" stroke="{INK}" stroke-width="{band*0.62}"/>')
    return g

def pin(uid, body_ramp, ball_ramp, glint=None):
    """The pin and its ball, in pin coordinates (24 wide centre, tip at 45.2)."""
    glint = glint or body_ramp[3]
    return (f'<path d="{PIN}" fill="{body_ramp[1]}" stroke="{INK}" stroke-width="1.8" stroke-linejoin="round"/>'
            f'<path d="{SHADE}" fill="{body_ramp[0]}" opacity="0.6"/><path d="{GLINT}" stroke="{glint}" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
            + ball(uid, 24, 19.5, 8.6, ball_ramp, WHITE, 2, 1.4, 2.7))

def at(tx, ty, s, inner):
    return f'<g transform="translate({tx} {ty}) scale({s})">{inner}</g>'

logos = []
# 1  Blue pin, orange ball: the colours the other way round
logos.append(("pin-1-blue", "A blue map pin holding an orange and white capture ball", svg("A blue map pin holding an orange capture ball", pin("p1", BLUE, ORANGE) + '<ellipse cx="24" cy="47" rx="5" ry="1" fill="#101a33"/>')))

# 2  On a route: a dotted path leading to the pin
route = ('<path d="M5 41.5C9 34.5 14.5 44.5 19.5 38.8S26.5 41.6 30.5 40.6" fill="none" stroke="#14213d" stroke-width="3.6" stroke-linecap="round" opacity="0.0"/>'
         '<path d="M5 41.5C9 34.5 14.5 44.5 19.5 38.8S26.5 41.6 30.5 40.6" fill="none" stroke="#ffc15c" stroke-width="2.3" stroke-linecap="round" stroke-dasharray="0.1 3.5"/>'
         '<ellipse cx="31" cy="40.8" rx="6.4" ry="1.7" fill="#101a33"/>')
logos.append(("pin-2-route", "A map pin at the end of a dotted route", svg("A map pin at the end of a dotted route", route + at(9.9, 0.2, 0.88, pin("p2", ORANGE, BLUE)))))

# 3  Two pins: the pair of a Soul Link
back = at(-3.0, 3.0, 0.78, pin("p3a", BLUE, ORANGE))
front = at(13.3, 7.0, 0.78, pin("p3b", ORANGE, BLUE))
logos.append(("pin-3-pair", "Two map pins side by side, one blue, one orange: a linked pair", svg("Two map pins, one blue and one orange", back + front)))

# 4  Halo: a pin for a place where you lost one
halo = ('<ellipse cx="24" cy="8.6" rx="8" ry="2.6" fill="none" stroke="#14213d" stroke-width="4"/>'
        '<ellipse cx="24" cy="8.6" rx="8" ry="2.6" fill="none" stroke="#ffc15c" stroke-width="2"/>'
        '<path d="M17.8 8c1.6-1 4-1.5 6.2-1.5" fill="none" stroke="#ffe8b4" stroke-width="0.9" stroke-linecap="round"/>')
logos.append(("pin-4-halo", "A map pin with a halo", svg("A map pin with a halo above it", halo + at(5.8, 10.6, 0.76, pin("p4", ORANGE, BLUE)))))

# 5  Cracked ball in the pin
crack = ('<path d="M28.2 11.2 24.2 16.2l3.6 2.8-4.6 4.6 2.4 4.4" fill="none" stroke="#14213d" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>'
         '<path d="M28.2 11.2 24.2 16.2l3.6 2.8-4.6 4.6 2.4 4.4" fill="none" stroke="#ffc15c" stroke-width="0.7" stroke-linejoin="round" stroke-linecap="round"/>')
logos.append(("pin-5-cracked", "A map pin whose ball has cracked", svg("A map pin whose capture ball has a crack", pin("p5", ORANGE, BLUE) + crack + '<ellipse cx="24" cy="47" rx="5" ry="1" fill="#101a33"/>')))

# 6  Tick badge: the place is done
tick = ('<circle cx="37" cy="35.5" r="7" fill="#f4f7ff" stroke="#14213d" stroke-width="1.8"/>'
        '<circle cx="37" cy="35.5" r="5" fill="#3b8fd9"/>'
        '<path d="M34 35.6l2.2 2.3 4-4.6" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>')
logos.append(("pin-6-tick", "A map pin with a tick badge", svg("A map pin with a tick badge", at(-3, 0, 0.94, pin("p6", ORANGE, BLUE)) + tick)))

os.makedirs(out, exist_ok=True)
for name, label, s in logos:
    open(f"{out}/{name}.svg", "w", encoding="utf-8").write(s)
cur = open(os.path.join(sys.argv[2], "5-map-pin.svg"), encoding="utf-8").read() if len(sys.argv) > 2 else ""
cells = ""
for name, label, s in ([("your pick", "The pick", cur)] if cur else []) + logos:
    small = lambda px: f'<span style="display:inline-block;background:#fff;padding:6px;border-radius:8px">{s.replace(chr(34)+"256"+chr(34), chr(34)+str(px)+chr(34))}</span>'
    cells += f'<div class="c"><div class="big">{s}</div><div class="row">{small(48)}{small(32)}{small(16)}</div><p>{name}</p></div>'
open(f"{out}/sheet.html", "w", encoding="utf-8").write(f'<!doctype html><meta charset="utf-8"><style>body{{margin:0;padding:24px;background:#eef3f8;font:15px system-ui;display:grid;grid-template-columns:repeat(4,300px);gap:20px}}.c{{background:#fff;border-radius:12px;padding:16px;text-align:center}}.big svg{{width:256px;height:256px}}.row{{display:flex;gap:10px;justify-content:center;align-items:center;margin-top:10px}}p{{margin:8px 0 0}}</style>{cells}')
print("ok", len(logos))
