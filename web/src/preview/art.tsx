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
    The picture on screen is never taken away before the next one is ready: a Pokémon that starts or stops moving (or is switched
    between still and animated) keeps the old picture until the new one has loaded and been decoded, and the two swap in one
    frame, so there is no blank or flash in between. The next one is kept in the page, invisible, while it loads. */
export function FittedArt({ urls, reach, identity: named }: { urls: string[]; reach: number; /** Which Pokémon this is, so a new style of picture for the same one can wait for the old one; a different one never does. */ identity?: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const wanted = urls.find((one) => !failed.includes(one));
  const url = wanted && !known.has(wanted) ? urls.find((one) => !failed.includes(one) && known.has(one)) ?? wanted : wanted;
  const [, setMeasured] = useState(0);
  // A different Pokémon never inherits the old picture. Without a name for it, the plain picture (the last of `urls`) stands for it.
  const identity = named ?? urls[urls.length - 1];
  const [shown, setShown] = useState<{ url: string; identity: string } | undefined>(url ? { url, identity } : undefined);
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
  // What is on screen: the picture shown so far, until the wanted one is ready.
  const onScreen = shown && shown.identity === identity && !failed.includes(shown.url) ? shown.url : url;
  const layers = [...new Set([onScreen, url].filter((one): one is string => !!one))];
  if (!layers.length) return null;
  const place = (one: string): CSSProperties => {
    const bounds = known.get(one);
    if (bounds === null) return { inset: "10%", width: "80%", height: "80%", objectFit: "contain" };
    if (!bounds) return { opacity: 0 };
    // How much of the box one picture pixel takes, as a percentage.
    const pixel = 100 * Math.min(reach / bounds.radius, MOST_ENLARGED / CANVAS);
    return { width: `${bounds.width * pixel}%`, height: `${bounds.height * pixel}%`, left: `${50 - bounds.x * pixel}%`, top: `${50 - bounds.y * pixel}%` };
  };
  const ready = (one: string, image: HTMLImageElement) => {
    // Decoded before it is shown (an animated picture decodes lazily), then swapped in.
    if (one === url && shown?.url !== one) (image.decode ? image.decode() : Promise.resolve()).catch(() => undefined).then(() => setShown({ url: one, identity }));
  };
  return (
    <>
      {layers.map((one) => (
        <img key={one} src={one} alt="" className="sprite absolute max-w-none" aria-hidden={one !== onScreen}
          style={{ ...place(one), ...(one === onScreen ? {} : { opacity: 0, pointerEvents: "none" }) }}
          onLoad={(event) => ready(one, event.currentTarget)} />
      ))}
    </>
  );
}
