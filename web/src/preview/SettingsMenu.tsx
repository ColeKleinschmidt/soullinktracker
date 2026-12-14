// The settings menu: pages down the side, one open at a time. Appearance choices
// stay in this browser; the run's rules are saved in the database.
import { useState, type ReactNode } from "react";
import { Dialog } from "../components/ui";
import { animatedSize } from "../lib/sprites";
import { BannerPicker } from "./BannerPicker";
import { CALL_ROTOM } from "./Jolt";
import { RulesPage } from "./RulesPage";
import { Icon, type IconName } from "./icons";
import { Button, Choices, usePreview } from "./parts";
import { type EmuSize } from "./emu";
import { DEFAULTS, paintBackdrop, type Settings } from "./settings";
import { PixelPicker } from "./PixelPicker";
import { YourData } from "./YourData";

const PAGES = [
  ["bar", "banner", "Banner"],
  ["pokemon", "ball", "Sprites"],
  ["screens", "window", "Screens"],
  ["rules", "link", "Rules"],
  ["comfort", "moon", "Display"],
] as const satisfies readonly (readonly [string, IconName, string])[];

export type Page = (typeof PAGES)[number][0] | "run" | "data";

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border-2 border-line bg-white">
      <div className="nav-title px-3 py-1.5">{title}</div>
      <div className="space-y-2 p-3">
        {hint && <p className="text-muted">{hint}</p>}
        {children}
      </div>
    </section>
  );
}

function Toggle({ label, hint, checked, onChange }: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-1.5 hover:bg-raised">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#0a7d70]" checked={checked}
        onChange={(event) => onChange(event.target.checked)} />
      <span>
        <span className="block">{label}</span>
        {hint && <span className="block text-muted">{hint}</span>}
      </span>
    </label>
  );
}

const BACKDROPS: [string, string][] = [
  ["Sky Blue", "#2f6c9c"], ["Deep Navy", "#1d2a4d"], ["Midnight", "#14161f"], ["Slate", "#4a5368"],
  ["Lake Teal", "#1d6b6e"], ["Forest", "#2f6240"], ["Distortion", "#3d2a63"], ["Berry", "#7a3260"],
  ["Poke Red", "#8e3236"], ["Ember", "#8a4a22"], ["Old Gold", "#7a6222"], ["Platinum", "#6d758c"],
];

const SPRITES: [Settings["sprites"], string, string, string][] = [
  ["platinum", "Platinum DS", "Still sprites, as they appear in Pokémon Platinum.", "versions/generation-iv/platinum/393.png"],
  ["animated", "Animated", "Moving sprites from Pokémon Black and White.", "versions/generation-v/black-white/animated/393.gif"],
  ["still", "Classic still", "The standard still sprites.", "393.png"],
];

/** An example sprite. Animations are cropped to the Pokémon, so they're sized to
    match the still pictures, which have space around them. */
function SpriteSample({ file }: { file: string }) {
  const [size, setSize] = useState<{ width: string; height: string }>();
  const animated = file.endsWith(".gif");
  return (
    <span className="grid size-24 place-items-center">
      <img src={`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${file}`} alt=""
        className={`sprite ${file.includes("platinum") ? "" : "scale-[1.2]"} ${animated ? (size ? "" : "opacity-0") : "size-full"}`} style={size}
        onLoad={animated ? (event) => setSize(animatedSize(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)) : undefined} />
    </span>
  );
}

/** The page open when the menu was last closed, so it opens there again. */
let lastPage: Page | null = null;

export function SettingsMenu({ settings, onChange, start = "bar", onClose, runPage, emuSize, onEmuSize }: {
  /** How much room DeSmuME mode keeps for the emulator, and the way to change it (absent with a game player: its column has a size of its own). */
  emuSize?: EmuSize;
  onEmuSize?: (size: EmuSize) => void;
  /** The website adds a page for the run itself: the invite, connecting the game and leaving. */
  runPage?: ReactNode;
  settings: Settings;
  onChange: (next: Partial<Settings>) => void;
  start?: Page;
  onClose: () => void;
}) {
  const { state } = usePreview();
  const [page, setPage] = useState<Page>(start === "run" ? start : lastPage === "run" && !runPage ? start : lastPage ?? start);
  const open = (next: Page) => { lastPage = next; setPage(next); };

  const pages: Record<Page, ReactNode> = {
    run: runPage,
    data: <YourData />,
    bar: <BannerPicker game={state.game} settings={settings} onChange={onChange} />,
    pokemon: (
      <>
        <Group title="Sprite style">
          <div role="group" aria-label="Sprite style" className="grid gap-2 sm:grid-cols-3">
            {SPRITES.map(([id, name, hint, file]) => (
              <button key={id} type="button" aria-pressed={settings.sprites === id} onClick={() => onChange({ sprites: id })}
                className={`grid justify-items-center gap-1 rounded-lg border-[3px] p-2 text-center ${settings.sprites === id ? "border-ink bg-warn-soft" : "border-line hover:border-ink"}`}>
                <SpriteSample file={file} />
                <span>{name}</span>
                <span className="text-muted">{hint}</span>
              </button>
            ))}
          </div>
        </Group>
        <Group title="Held items">
          <Toggle label="Show held item icons" checked={settings.showItems} onChange={(showItems) => onChange({ showItems })} />
        </Group>
      </>
    ),
    screens: (
      <>
        <Group title="Party screen">
          <p>Starting order</p>
          <Choices label="Party order" value={settings.partyOrder} onChange={(partyOrder) => onChange({ partyOrder })}
            options={[["linked", "Line up links"], ["game", "In-game order"]]} />
          <Toggle label="Show HP numbers" checked={settings.showHpNumbers} onChange={(showHpNumbers) => onChange({ showHpNumbers })} />
        </Group>
        <Group title="Hidden numbers" hint="The games never show these. Turn off any you'd rather not see.">
          <Toggle label="Show IVs" checked={settings.showIvs} onChange={(showIvs) => onChange({ showIvs })} />
          <Toggle label="Show EVs" checked={settings.showEvs} onChange={(showEvs) => onChange({ showEvs })} />
          <Toggle label="Show friendship" checked={settings.showFriendship} onChange={(showFriendship) => onChange({ showFriendship })} />
        </Group>
        <Group title="Trainers screen" hint="Turn this off to see only who each trainer is, not what they carry.">
          <Toggle label="Show trainers' Pokémon, moves and items" checked={settings.showTrainerTeams} onChange={(showTrainerTeams) => onChange({ showTrainerTeams })} />
        </Group>
        <Group title="Pointing at a Pokémon">
          <p>Pop-up size outside the PC screen</p>
          <Choices label="Pop-up size" value={settings.hoverSize} onChange={(hoverSize) => onChange({ hoverSize })}
            options={[["small", "Small"], ["full", "Full summary"]]} />
        </Group>
        <Group title="Pop-up delay" hint="How long the mouse rests on a Pokémon first, on every screen.">
          <Choices label="Pop-up delay" value={String(settings.popupMs)}
            onChange={(ms) => onChange({ popupMs: Number(ms) as Settings["popupMs"] })}
            options={[["0", "Pop-ups off"], ["350", "Short"], ["700", "Normal"], ["1400", "Long"]]} />
        </Group>
        <Group title="PC screen preview">
          <Choices label="When to preview" value={settings.pcPreviewWhen} onChange={(pcPreviewWhen) => onChange({ pcPreviewWhen })}
            options={[["always", "Always"], ["locked", "Only while a pair is locked"]]} />
        </Group>
      </>
    ),
    rules: <RulesPage />,
    comfort: (
      <>
        <Group title="Backdrop" hint="The color behind every screen.">
          <div role="group" aria-label="Backdrop color" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {BACKDROPS.map(([name, color]) => (
              <button key={color} type="button" aria-pressed={settings.backdrop === color}
                onClick={() => onChange({ backdrop: color })}
                className={`overflow-hidden rounded-lg border-[3px] ${settings.backdrop === color ? "border-ink ring-2 ring-[#ff9f1c]/80" : "border-line hover:border-ink"}`}>
                <span className="block h-12" style={{ background: `linear-gradient(color-mix(in srgb, ${color}, white 22%), ${color})` }} />
                <span className="block truncate bg-white px-1 py-1">{name}</span>
              </button>
            ))}
          </div>
          <PixelPicker value={settings.backdrop} onPreview={paintBackdrop}
            onPick={(backdrop) => onChange({ backdrop })} />
        </Group>
        <Group title="Movement and text">
          <Toggle label="Pop-ups and panels move" checked={settings.motion} onChange={(motion) => onChange({ motion })}
            hint="Your computer's reduced motion setting also turns this off." />
          <Toggle label="Text drop shadows" checked={settings.textShadow} onChange={(textShadow) => onChange({ textShadow })} />
        </Group>
        {emuSize && onEmuSize && (
          <Group title="DeSmuME mode" hint="The DeSmuME button in the top bar (where the game plays in its own window) squeezes the app into the left of the window. This is how much room it leaves on the right for the game.">
            <Choices label="Room for the game" value={emuSize} onChange={onEmuSize}
              options={[["small", "Small (1x screen)"], ["medium", "Medium (2x)"], ["large", "Large (3x)"]]} />
          </Group>
        )}
        <Group title="Start over" hint="Puts appearance settings back. The run's rules stay.">
          <Button onClick={() => onChange(DEFAULTS)}><Icon name="swap" />Reset appearance</Button>
        </Group>
        <Group title="Cable visitors" hint="Now and then one of Rotom's six forms drops by the Party screen.">
          <Toggle label="Rotom visits" checked={settings.rotomVisits} onChange={(rotomVisits) => onChange({ rotomVisits })} />
          <Button disabled={!settings.rotomVisits}
            onClick={() => { onClose(); setTimeout(() => window.dispatchEvent(new Event(CALL_ROTOM)), 400); }}>
            Call one now (from the Party screen)
          </Button>
        </Group>
      </>
    ),
  };

  return (
    <Dialog label="Settings" onClose={onClose}
      className="sheet rounded-2xl border-[3px]! border-ink! bg-surface! text-ink! overflow-hidden">
      <div className="nav-title flex items-center justify-between gap-2 px-4 py-2">
        <h2 className="flex items-center gap-2 text-3xl"><Icon name="gear" className="size-7" />Settings</h2>
        <button type="button" aria-label="Close" onClick={onClose}
          className="grid size-9 place-items-center rounded-lg border-2 border-ink bg-white text-ink">
          <Icon name="close" />
        </button>
      </div>
      <div className="grid h-[min(84dvh,40rem)] grid-cols-[auto_minmax(0,1fr)]">
        <nav aria-label="Settings pages" className="space-y-1 overflow-y-auto border-r-[3px] border-ink bg-[#26345c] p-2">
          {([...(runPage ? [["run", "map", "Run"] as const, ["data", "lock", "Your data"] as const] : []), ...PAGES]).map(([id, icon, label]) => (
            <button key={id} type="button" aria-current={page === id ? "page" : undefined} onClick={() => open(id)}
              className={`flex w-full items-center gap-2 rounded-lg border-2 px-3 py-2 text-left ${page === id ? "border-ink bg-white text-ink" : "border-transparent text-white hover:bg-white/15"}`}>
              <Icon name={icon} className="size-5" /><span className="hidden sm:inline">{label}</span>
              <span className="sr-only sm:hidden">{label}</span>
            </button>
          ))}
        </nav>
        <div key={page} className="space-y-3 overflow-y-auto p-4">{pages[page]}</div>
      </div>
    </Dialog>
  );
}
