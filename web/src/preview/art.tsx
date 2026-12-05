// A Pokémon's picture, sized and centered by what's actually drawn in it, so
// big ones like Onix stay inside their disc and small ones don't shrink away.
import { useEffect, useState, type CSSProperties } from "react";

interface Bounds {
  width: number;
  height: number;
  /** The middle of the drawn pixels, and how far the farthest is from it. */
  x: number;
  y: number;
  radius: number;
}

/** Pictures are drawn on canvases about this wide, which caps how far a tiny
    Pokémon is enlarged, so sizes still differ. */
const CANVAS = 96;
const MOST_ENLARGED = 1.5;

function measure(image: HTMLImageElement): Bounds | null {
  const { naturalWidth: width, naturalHeight: height } = image;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || !width || !height) return null;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, width, height).data;
  const drawn: [number, number][] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] > 20) drawn.push([x + 0.5, y + 0.5]);
    }
  }
  if (!drawn.length) return null;
  const xs = drawn.map(([x]) => x);
  const ys = drawn.map(([, y]) => y);
  const middle = (values: number[]) =>
    (values.reduce((a, b) => Math.min(a, b)) + values.reduce((a, b) => Math.max(a, b))) / 2;
  const x = middle(xs);
  const y = middle(ys);
  const radius = drawn.reduce((most, [px, py]) => Math.max(most, Math.hypot(px - x, py - y)), 1);
  return { width, height, x, y, radius };
}

const known = new Map<string, Bounds | null>();
const waiting = new Map<string, Promise<Bounds | null>>();

export function loadBounds(url: string): Promise<Bounds | null> {
  let pending = waiting.get(url);
  if (!pending) {
    pending = new Promise<Bounds | null>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous"; // needed to read its pixels
      image.onload = () => resolve(measure(image));
      image.onerror = () => reject(new Error("picture failed to load"));
      image.src = url;
    }).then((bounds) => {
      known.set(url, bounds);
      return bounds;
    });
    waiting.set(url, pending);
  }
  return pending;
}

/** Draws the first of `urls` that loads, fitted to a circle of `reach`, which is
    a share of the box's width. The box must be square.
    While the first is still loading (the moving picture), a later one that has already loaded (the still picture) stands in
    for it, so the box is never empty for a moment when a Pokémon starts to move. */
export function FittedArt({ urls, reach }: { urls: string[]; reach: number }) {
  const [failed, setFailed] = useState<string[]>([]);
  const wanted = urls.find((one) => !failed.includes(one));
  const url = wanted && !known.has(wanted) ? urls.find((one) => !failed.includes(one) && known.has(one)) ?? wanted : wanted;
  const [, setMeasured] = useState(0);
  const list = urls.join("|");
  useEffect(() => {
    let current = true;
    // Every picture not loaded yet starts loading, the best first, so a stand-in is there soon too.
    for (const one of list.split("|")) {
      if (known.has(one) || failed.includes(one)) continue;
      loadBounds(one).then(
        () => current && setMeasured((count) => count + 1),
        () => current && setFailed((now) => now.includes(one) ? now : [...now, one]));
    }
    return () => { current = false; };
  }, [list, failed]);
  if (!url) return null;
  const bounds = known.get(url);
  let style: CSSProperties = { opacity: 0 };
  if (bounds === null) {
    style = { inset: "10%", width: "80%", height: "80%", objectFit: "contain" };
  } else if (bounds) {
    // How much of the box one picture pixel takes, as a percentage.
    const pixel = 100 * Math.min(reach / bounds.radius, MOST_ENLARGED / CANVAS);
    style = {
      width: `${bounds.width * pixel}%`,
      height: `${bounds.height * pixel}%`,
      left: `${50 - bounds.x * pixel}%`,
      top: `${50 - bounds.y * pixel}%`,
    };
  }
  return <img src={url} alt="" className="sprite absolute max-w-none" style={style} />;
}
