// A color picker drawn in pixels: a shade grid, a hue strip, and boxes for hex or
// red, green and blue. While dragging, only the backdrop is repainted; the choice
// is saved when you let go.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const ACROSS = 24;
const DOWN = 14;
const HUES = 36;

type Rgb = [number, number, number];
/** Hue in degrees; saturation and brightness from 0 to 1. */
interface Hsv { h: number; s: number; v: number }

function toRgb({ h, s, v }: Hsv): Rgb {
  const channel = (offset: number) => {
    const k = (offset + h / 60) % 6;
    return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [channel(5), channel(3), channel(1)];
}

function toHsv([r, g, b]: Rgb, keepHue = 0): Hsv {
  const most = Math.max(r, g, b);
  const spread = most - Math.min(r, g, b);
  const turn = !spread ? null : most === r ? (g - b) / spread : most === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  // Greys have no hue of their own, so the strip stays where it was.
  return { h: turn === null ? keepHue : (turn * 60 + 360) % 360, s: most ? spread / most : 0, v: most / 255 };
}

const toHex = (rgb: Rgb) => `#${rgb.map((one) => one.toString(16).padStart(2, "0")).join("")}`;

function fromHex(text: string): Rgb | null {
  const found = text.trim().match(/^#?([0-9a-f]{6})$/i);
  return found ? [0, 2, 4].map((i) => parseInt(found[1].slice(i, i + 2), 16)) as Rgb : null;
}

const clamp = (value: number, most: number) => Math.max(0, Math.min(most, value));

/** Which cell of a grid the pointer is over. */
function cellAt(event: PointerEvent, columns: number, rows: number) {
  const box = event.currentTarget.getBoundingClientRect();
  return [
    clamp(Math.floor(((event.clientX - box.left) / box.width) * columns), columns - 1),
    clamp(Math.floor(((event.clientY - box.top) / box.height) * rows), rows - 1),
  ];
}

export function PixelPicker({ value, onPreview, onPick }: {
  value: string;
  /** Called as the color is dragged around. Should be cheap. */
  onPreview: (color: string) => void;
  /** Called once a color is settled on. */
  onPick: (color: string) => void;
}) {
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(fromHex(value) ?? [47, 108, 156]));
  const [typed, setTyped] = useState<string | null>(null);
  const shades = useRef<HTMLCanvasElement>(null);
  const hues = useRef<HTMLCanvasElement>(null);
  const current = useRef(hsv);
  current.current = hsv;
  const rgb = toRgb(hsv);
  const hex = toHex(rgb);

  // Follow a color chosen elsewhere, such as one of the presets.
  useEffect(() => {
    const next = fromHex(value);
    if (next && toHex(toRgb(current.current)) !== value.toLowerCase()) setHsv(toHsv(next, current.current.h));
  }, [value]);

  useEffect(() => {
    const context = shades.current!.getContext("2d")!;
    for (let x = 0; x < ACROSS; x++) {
      for (let y = 0; y < DOWN; y++) {
        context.fillStyle = toHex(toRgb({ h: hsv.h, s: x / (ACROSS - 1), v: 1 - y / (DOWN - 1) }));
        context.fillRect(x, y, 1, 1);
      }
    }
  }, [hsv.h]);
  useEffect(() => {
    const context = hues.current!.getContext("2d")!;
    for (let x = 0; x < HUES; x++) {
      context.fillStyle = toHex(toRgb({ h: (x * 360) / HUES, s: 0.85, v: 0.95 }));
      context.fillRect(x, 0, 1, 1);
    }
  }, []);

  const move = (next: Hsv) => {
    current.current = next;
    setHsv(next);
    setTyped(null);
    onPreview(toHex(toRgb(next)));
  };
  const settle = () => onPick(toHex(toRgb(current.current)));
  const choose = (color: Rgb) => {
    move(toHsv(color, current.current.h));
    onPick(toHex(color));
  };

  /** Pointer handlers for a grid: `apply` turns a cell into a color. */
  const drag = (columns: number, rows: number, apply: (x: number, y: number) => Hsv) => ({
    onPointerDown: (event: PointerEvent) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      move(apply(...(cellAt(event, columns, rows) as [number, number])));
    },
    onPointerMove: (event: PointerEvent) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        move(apply(...(cellAt(event, columns, rows) as [number, number])));
      }
    },
    onPointerUp: settle,
  });
  const arrows = (apply: (dx: number, dy: number) => Hsv) => (event: KeyboardEvent) => {
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!step[event.key]) return;
    event.preventDefault();
    move(apply(...step[event.key]));
    settle();
  };
  const hexEntry = (text: string) => {
    setTyped(text);
    const next = fromHex(text);
    if (next) {
      const hsvNext = toHsv(next, current.current.h);
      current.current = hsvNext;
      setHsv(hsvNext);
      onPick(toHex(next));
    }
  };

  const shadeX = Math.round(hsv.s * (ACROSS - 1));
  const shadeY = Math.round((1 - hsv.v) * (DOWN - 1));
  const hueX = Math.round((hsv.h / 360) * HUES) % HUES;
  return (
    <div className="pixel-picker flex flex-wrap items-start gap-3 p-3">
      <div className="min-w-60 flex-1 space-y-2">
        <div role="slider" tabIndex={0} aria-label="Shade" aria-valuetext={hex} aria-valuenow={shadeX}
          className="picker-field relative cursor-crosshair touch-none"
          {...drag(ACROSS, DOWN, (x, y) => ({ ...current.current, s: x / (ACROSS - 1), v: 1 - y / (DOWN - 1) }))}
          onKeyDown={arrows((dx, dy) => ({
            ...current.current,
            s: clamp(current.current.s + dx / (ACROSS - 1), 1),
            v: clamp(current.current.v - dy / (DOWN - 1), 1),
          }))}>
          <canvas ref={shades} width={ACROSS} height={DOWN} className="sprite block h-40 w-full" />
          <span aria-hidden className="picker-cursor"
            style={{ left: `${(shadeX / ACROSS) * 100}%`, top: `${(shadeY / DOWN) * 100}%`, width: `${100 / ACROSS}%`, height: `${100 / DOWN}%` }} />
        </div>
        <div role="slider" tabIndex={0} aria-label="Hue" aria-valuemin={0} aria-valuemax={359} aria-valuenow={Math.round(hsv.h)}
          className="picker-field relative cursor-pointer touch-none"
          {...drag(HUES, 1, (x) => ({ ...current.current, h: (x * 360) / HUES }))}
          onKeyDown={arrows((dx) => ({ ...current.current, h: (current.current.h + (dx * 360) / HUES + 360) % 360 }))}>
          <canvas ref={hues} width={HUES} height={1} className="sprite block h-5 w-full" />
          <span aria-hidden className="picker-cursor" style={{ left: `${(hueX / HUES) * 100}%`, top: 0, width: `${100 / HUES}%`, height: "100%" }} />
        </div>
      </div>
      <div className="w-40 space-y-2">
        <div aria-hidden className="picker-field h-14" style={{ background: hex }} />
        <label className="flex items-center gap-2">
          <span className="on-color w-9">Hex</span>
          <input value={typed ?? hex.toUpperCase()} maxLength={7} spellCheck={false} aria-label="Hex color"
            onChange={(event) => hexEntry(event.target.value)} onBlur={() => setTyped(null)}
            className="picker-input min-w-0 flex-1 uppercase" />
        </label>
        {(["R", "G", "B"] as const).map((name, i) => (
          <label key={name} className="flex items-center gap-2">
            <span className="on-color w-9">{name}</span>
            <input type="number" min={0} max={255} value={rgb[i]} aria-label={{ R: "Red", G: "Green", B: "Blue" }[name]}
              onChange={(event) => choose(rgb.map((one, at) => at === i ? clamp(Math.round(Number(event.target.value) || 0), 255) : one) as Rgb)}
              className="picker-input min-w-0 flex-1" />
          </label>
        ))}
      </div>
    </div>
  );
}
