// Choosing the banner: a searchable list of full-width designs, grouped by game
// into sections that open and close. A design plays while you point at it.
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import type { Settings } from "./settings";
import { HeaderSky, bannerGroups, findTheme, gradient, type BannerGroup, type Theme } from "./themes";

/** True once the element has come near the screen. Banners are heavy (waves, scenery, particles),
    so only the ones you can see are built, and the rest are a flat colour until you scroll to them. */
function useNearScreen() {
  const ref = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const watcher = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "120px" });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);
  return [ref, near] as const;
}

function Banner({ game, design, chosen, onChoose }: {
  game: string;
  design: Theme;
  chosen: boolean;
  onChoose: () => void;
}) {
  const [live, setLive] = useState(false);
  const [ref, near] = useNearScreen();
  return (
    <button ref={ref} type="button" aria-pressed={chosen} onClick={onChoose}
      onMouseEnter={() => setLive(true)} onMouseLeave={() => setLive(false)}
      onFocus={() => setLive(true)} onBlur={() => setLive(false)}
      className={`relative block h-24 w-full overflow-hidden rounded-xl border-[3px] text-left ${chosen ? "border-ink ring-2 ring-[#ff9f1c]/80" : "border-ink/60 hover:border-ink"}`}>
      {near
        ? <HeaderSky game={game} settings={{ theme: design.id, movingBar: live }} />
        : <span aria-hidden className="absolute inset-0 block" style={{ background: gradient(design.sky) }} />}
      <span className="absolute bottom-2 left-2 rounded-lg border-2 border-white/70 bg-[#0b1226]/80 px-2.5 py-0.5 text-white">
        {design.name}
      </span>
      {chosen && (
        <span className="absolute right-2 top-2 flex items-center gap-1 rounded-lg border-2 border-ink bg-[#ffd23f] px-2 text-ink [text-shadow:none]">
          <Icon name="check" />In use
        </span>
      )}
    </button>
  );
}

/** Dark lettering on a light color, white on a dark one. */
const isLight = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.3 + g * 0.6 + b * 0.1 > 150;
};

export function BannerPicker({ game, settings, onChange }: {
  game: string;
  settings: Settings;
  onChange: (next: Partial<Settings>) => void;
}) {
  const [search, setSearch] = useState("");
  const chosen = findTheme(game, settings.theme);
  const groups = bannerGroups(game);
  // The run's own game and whichever holds the banner in use start open.
  const [open, setOpen] = useState<Record<string, boolean>>(() => Object.fromEntries(groups
    .filter((one) => one.id === game || one.themes.some((t) => t.id === chosen.id))
    .map((one) => [one.id, true])));

  const query = search.trim().toLowerCase();
  const matching = (one: BannerGroup) => !query || one.name.toLowerCase().includes(query)
    ? one.themes : one.themes.filter((t) => t.name.toLowerCase().includes(query));
  const shown = groups.map((one) => ({ one, themes: matching(one) })).filter((entry) => entry.themes.length);

  return (
    <div className="space-y-2">
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 flex flex-wrap items-center gap-3 border-b-2 border-line bg-surface px-4 py-2.5">
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder="Search banners or games" aria-label="Search banners"
          className="min-w-0 flex-1 rounded-lg border-2 border-ink bg-white px-3 py-1.5" />
        <label className="flex cursor-pointer items-center gap-2" title="Turn off if another game stutters while this page is visible.">
          <input type="checkbox" className="size-4 accent-[#0a7d70]" checked={settings.movingBar}
            onChange={(event) => onChange({ movingBar: event.target.checked })} />
          Animate
        </label>
      </div>
      {shown.map(({ one, themes }) => {
        // A search shows everything it finds.
        const expanded = !!query || !!open[one.id];
        const ink = isLight(one.colors[0]) ? "text-ink [text-shadow:none]" : "on-color";
        return (
          <section key={one.id} aria-label={one.name} className="space-y-2">
            <button type="button" aria-expanded={expanded}
              onClick={() => setOpen({ ...open, [one.id]: !open[one.id] })}
              className="flex w-full items-center gap-3 overflow-hidden rounded-xl border-[3px] border-ink bg-white text-left">
              <span className={`flex min-w-0 flex-1 items-center gap-2 py-2 pl-3 pr-8 [clip-path:polygon(0_0,100%_0,calc(100%-1.25rem)_100%,0_100%)] ${ink}`}
                style={{ background: one.colors[0] }}>
                <Icon name="right" className={`size-5 ${expanded ? "rotate-90" : ""}`} />
                <span className="min-w-0">{one.name}</span>
                {one.id === game && <span className="rounded bg-[#ffd23f] px-1.5 text-ink [text-shadow:none]">This run</span>}
              </span>
              <span aria-hidden className="h-5 w-10 -skew-x-[20deg] border-2 border-ink" style={{ background: one.colors[1] }} />
              <span className="pr-3 text-muted">{themes.length}</span>
            </button>
            {expanded && (
              <div className="space-y-2 pl-3">
                {themes.map((design) => (
                  <Banner key={design.id} game={game} design={design} chosen={design.id === chosen.id}
                    onChoose={() => onChange({ theme: design.id })} />
                ))}
              </div>
            )}
          </section>
        );
      })}
      {!shown.length && <p className="p-6 text-center text-muted">No banner matches "{search}".</p>}
    </div>
  );
}
