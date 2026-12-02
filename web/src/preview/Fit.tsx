// Draws its contents at a fixed width, shrunk as far as needed to fit the space,
// so a view never needs to scroll.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

const PHONE = 700;

export function Fit({ width, spaceX, spaceY, className = "", children }: {
  /** The width the contents are designed for. */
  width: number;
  /** How much room there is. Read again whenever the window changes. */
  spaceX: () => number;
  spaceY: () => number;
  className?: string;
  children: ReactNode;
}) {
  const inner = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ scale: 1, height: 0 });
  // The newest functions, without restarting the watchers on every render.
  const space = useRef({ spaceX, spaceY });
  space.current = { spaceX, spaceY };
  const measure = useRef(() => {
    const height = inner.current!.offsetHeight;
    if (!height) return;
    const scale = Math.min(1, space.current.spaceX() / inner.current!.offsetWidth,
      space.current.spaceY() / height);
    setSize((old) => old.scale === scale && old.height === height ? old : { scale, height });
  }).current;
  useLayoutEffect(() => { if (window.innerWidth >= PHONE) measure(); });
  useEffect(() => {
    if (window.innerWidth < PHONE) return;
    const watcher = new ResizeObserver(measure);
    watcher.observe(inner.current!);
    window.addEventListener("resize", measure);
    return () => {
      watcher.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure]);
  // Shrinking this far would be unreadable on a phone, so it scrolls instead.
  if (window.innerWidth < PHONE) {
    return (
      <div ref={inner} className="max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] overflow-y-auto">
        {children}
      </div>
    );
  }
  return (
    <div className={`overflow-hidden ${className}`}
      style={{ width: width * size.scale, height: size.height ? size.height * size.scale : undefined }}>
      <div ref={inner} className="origin-top-left" style={{ width, transform: `scale(${size.scale})` }}>
        {children}
      </div>
    </div>
  );
}

/** The height of the sticky top bar. */
export const headerHeight = () => document.querySelector("header")?.offsetHeight ?? 0;
