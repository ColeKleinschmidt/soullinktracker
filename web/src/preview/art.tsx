// A Pokémon's picture, sized and centered by what's actually drawn in it, so
// big ones like Onix stay inside their disc and small ones don't shrink away.
import { useEffect, useRef, useState, type CSSProperties } from "react";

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

/** One canvas for every measuring (a new one for each picture was most of the cost). */
let scratch: HTMLCanvasElement | null = null;

/** The middle of the drawn pixels' extent and how far the farthest drawn pixel is from it, in two passes over the picture and nothing allocated (the first version made an array
 *  for every drawn pixel and took a millisecond or two a picture; the Pokémon page measures hundreds). The same numbers as before. */
function measure(image: HTMLImageElement): Bounds | null {
  const { naturalWidth: width, naturalHeight: height } = image;
  if (!width || !height) return null;
  scratch ??= document.createElement("canvas");
  // Setting the size clears it.
  scratch.width = width;
  scratch.height = height;
  const context = scratch.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, width, height).data;
  let left = width, right = -1, top = height, bottom = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4 + 3;
    for (let x = 0; x < width; x++) {
      if (pixels[row + x * 4] > 20) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
    }
  }
  if (right < 0) return null;
  const x = (left + right + 1) / 2;
  const y = (top + bottom + 1) / 2;
  let farthest = 1;
  for (let py = top; py <= bottom; py++) {
    const row = py * width * 4 + 3;
    for (let px = left; px <= right; px++) {
      if (pixels[row + px * 4] > 20) {
        const dx = px + 0.5 - x;
        const dy = py + 0.5 - y;
        const away = dx * dx + dy * dy;
        if (away > farthest * farthest) farthest = Math.sqrt(away);
      }
    }
  }
  return { width, height, x, y, radius: farthest };
}

// What has been measured is kept in this browser (a picture does not change), so the next visit has the sizes before any picture has loaded: nothing is measured twice, ever, and a
// picture is drawn the moment it arrives. Keyed by the picture's address without the sprite site's start; a handful of numbers each.
const KEPT = "soul-link-art-1";
const SPRITE_SITE = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/";
const MOST_KEPT = 8000;
const short = (url: string) => (url.startsWith(SPRITE_SITE) ? "~" + url.slice(SPRITE_SITE.length) : url);

function readKept(): Map<string, Bounds | null> {
  const found = new Map<string, Bounds | null>();
  try {
    const saved = JSON.parse(localStorage.getItem(KEPT) ?? "{}") as Record<string, [number, number, number, number, number]>;
    for (const [key, [width, height, x, y, radius]] of Object.entries(saved)) {
      if ([width, height, x, y, radius].every((value) => Number.isFinite(value))) found.set(key.startsWith("~") ? SPRITE_SITE + key.slice(1) : key, { width, height, x, y, radius });
    }
  } catch {
    // Nothing kept, or not readable: everything is measured afresh.
  }
  return found;
}

const known = readKept();
let unsaved = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function keep() {
  unsaved = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!unsaved) return;
    unsaved = false;
    const out: Record<string, number[]> = {};
    let count = 0;
    for (const [url, bounds] of known) {
      if (!bounds || count >= MOST_KEPT) continue;
      out[short(url)] = [bounds.width, bounds.height, bounds.x, bounds.y, Math.round(bounds.radius * 1000) / 1000];
      count++;
    }
    try { localStorage.setItem(KEPT, JSON.stringify(out)); } catch { /* full or not allowed: measured again next time */ }
  }, 1500);
}

// Pictures far from the window are not loaded or measured until they come near it (a long list, the Pokémon page, would otherwise fetch and measure every picture at once).
const waiting = new Map<Element, () => void>();
let watcher: IntersectionObserver | null = null;
function whenNear(element: Element, then: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    then();
    return () => undefined;
  }
  watcher ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const callback = waiting.get(entry.target);
      waiting.delete(entry.target);
      watcher?.unobserve(entry.target);
      callback?.();
    }
  }, { rootMargin: "700px 0px" });
  waiting.set(element, then);
  watcher.observe(element);
  return () => { waiting.delete(element); watcher?.unobserve(element); };
}

const measuring = new Map<string, Promise<Bounds | null>>();

export function loadBounds(url: string): Promise<Bounds | null> {
  let pending = measuring.get(url);
  if (!pending) {
    pending = new Promise<Bounds | null>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous"; // needed to read its pixels
      image.onload = () => resolve(measure(image));
      image.onerror = () => reject(new Error("picture failed to load"));
      image.src = url;
    }).then((bounds) => {
      known.set(url, bounds);
      if (bounds) keep();
      return bounds;
    });
    measuring.set(url, pending);
  }
  return pending;
}

/** Draws the first of `urls` that loads, fitted to a circle of `reach`, which is
    a share of the box's width. The box must be square.
    The picture on screen is never taken away before the next one is ready: a Pokémon that starts or stops moving (or is switched
    between still and animated) keeps the old picture until the new one has loaded and been decoded, and the two swap in one
    frame, so there is no blank or flash in between. The next one is kept in the page, invisible, while it loads. */
export function FittedArt({ urls, reach, identity: named, lazy = false }: { urls: string[]; reach: number; /** Which Pokémon this is, so a new style of picture for the same one can wait for the old one; a different one never does. */ identity?: string;
  /** Nothing is loaded until the box is near the window (for a long list). */ lazy?: boolean }) {
  const place_ = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(!lazy);
  useEffect(() => {
    const element = place_.current;
    if (near || !element) return;
    return whenNear(element, () => setNear(true));
  }, [near]);
  const [failed, setFailed] = useState<string[]>([]);
  const wanted = urls.find((one) => !failed.includes(one));
  const url = wanted && !known.has(wanted) ? urls.find((one) => !failed.includes(one) && known.has(one)) ?? wanted : wanted;
  const [, setMeasured] = useState(0);
  // A different Pokémon never inherits the old picture. Without a name for it, the plain picture (the last of `urls`) stands for it.
  const identity = named ?? urls[urls.length - 1];
  const [shown, setShown] = useState<{ url: string; identity: string } | undefined>(url ? { url, identity } : undefined);
  const list = urls.join("|");
  useEffect(() => {
    if (!near) return;
    let current = true;
    // Every picture not loaded yet starts loading, the best first, so a stand-in is there soon too.
    for (const one of list.split("|")) {
      if (known.has(one) || failed.includes(one)) continue;
      loadBounds(one).then(
        () => current && setMeasured((count) => count + 1),
        () => current && setFailed((now) => now.includes(one) ? now : [...now, one]));
    }
    return () => { current = false; };
  }, [list, failed, near]);
  // What is on screen: the picture shown so far, until the wanted one is ready.
  const onScreen = shown && shown.identity === identity && !failed.includes(shown.url) ? shown.url : url;
  const layers = [...new Set([onScreen, url].filter((one): one is string => !!one))];
  if (!near) return <span ref={place_} aria-hidden className="pointer-events-none absolute inset-0" />;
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
          onLoad={(event) => ready(one, event.currentTarget)}
          onError={() => setFailed((now) => now.includes(one) ? now : [...now, one])} />
      ))}
    </>
  );
}
