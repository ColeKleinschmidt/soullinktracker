// The run's soul link rules, set out like the games' Options menu: a row for each
// rule, a Poké Ball marking the choice, and a message box that explains the row
// you're on.
import { useState, type CSSProperties } from "react";
import { itemUrl } from "../lib/sprites";
import { NavIcon } from "./NavIcon";
import type { Rules } from "./data";
import { Icon, type IconName } from "./icons";
import { PixelArrow, Pokeball, usePreview } from "./parts";

type Flag = Exclude<keyof Rules, "levelCap" | "capTrainer">;
type Kind = "linking" | "limits" | "agreement";

interface Rule {
  key: Flag;
  kind: Kind;
  title: string;
  detail: string;
  /** What the two choices are called, if not On and Off. */
  answers?: [on: string, off: string];
}

const RULES: Rule[] = [
  { key: "autoFall", kind: "linking", title: "Auto-mark deaths",
    detail: "A pair falls as soon as either Pokémon faints. When off, you mark it yourself from the pair window." },
  { key: "autoLink", kind: "linking", title: "Auto-link same area",
    detail: "Links your catches when you each have exactly one unlinked Pokémon from an area." },
  { key: "typeClause", kind: "linking", title: "Partner type clause",
    detail: "Linked partners need different primary types. Either team may still repeat types." },
  { key: "shinyExemption", kind: "linking", title: "Shiny type exemption",
    detail: "A shiny may link to any type." },
  { key: "levelCapAuto", kind: "limits", title: "Level cap from trainers",
    detail: "The cap is the highest level of the next gym leader, Elite Four member or champion you haven't beaten. It moves on as you beat them. When off, the number below is used." },
  { key: "dupesWarning", kind: "limits", title: "Duplicate warning",
    detail: "Warns you when linking an evolution family you've already linked." },
  { key: "nicknameWarning", kind: "limits", title: "Nickname warning",
    detail: "Warns you when linking a Pokémon that has no nickname." },
  { key: "firstEncounter", kind: "agreement", title: "First encounter only",
    detail: "You may only catch the first Pokémon you meet in each area." },
  { key: "staticsCount", kind: "agreement", title: "Static encounters",
    detail: "Pokémon standing in the world may be used." },
  { key: "giftsCount", kind: "agreement", title: "Gift Pokémon",
    detail: "Pokémon given to you may be used." },
  { key: "tradesAllowed", kind: "agreement", title: "In-game trades",
    detail: "You may use Pokémon traded by characters." },
  { key: "setMode", kind: "agreement", title: "Battle style", answers: ["Set", "Switch"],
    detail: "No free switch when your opponent sends out their next Pokémon." },
  { key: "noBattleItems", kind: "agreement", title: "No bag items in battle",
    detail: "Held items are still fine." },
  { key: "wipeEndsRun", kind: "agreement", title: "Whiteout ends run",
    detail: "If either player whites out, the run is over for both." },
];

const SECTIONS: { id: Kind; name: string; icon: IconName; blurb: string }[] = [
  { id: "linking", name: "Linking", icon: "link", blurb: "How your Pokémon get paired." },
  { id: "limits", name: "Limits", icon: "alert", blurb: "Things the tracker watches for as you play." },
  { id: "agreement", name: "Honor", icon: "book", blurb: "Your promises to each other. The tracker can't check these." },
];

const CAP_HELP = "Marks party Pokémon above this level. Used when the cap isn't set from trainers.";

/** One of an option row's two answers. */
function Answer({ text, chosen, label, onClick }: {
  text: string;
  chosen: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-pressed={chosen} aria-label={label} onClick={onClick}
      className="answer-button flex items-center gap-1 px-0.5">
      {/* The ball marks the choice from outside the highlight, which holds only the word. */}
      <span className={chosen ? "" : "invisible"}><Pokeball className="size-4" /></span>
      <span className={`answer block w-[5.5rem] py-0.5 text-center ${chosen ? "answer-on" : ""}`}>{text}</span>
    </button>
  );
}

export function RulesPage() {
  const { state, dispatch } = usePreview();
  const [section, setSection] = useState<Kind>("linking");
  const [help, setHelp] = useState<string | null>(null);
  const change = (rules: Partial<Rules>) => dispatch({ type: "rules", rules });
  const current = SECTIONS.find((one) => one.id === section)!;
  const cap = state.rules.levelCap;
  const setCap = (next: number) => change({ levelCap: Math.max(0, Math.min(100, next)) });
  const row = "option-row flex flex-wrap items-center justify-between gap-x-2 px-3 py-0.5";

  return (
    <div className="space-y-2" onMouseLeave={() => setHelp(null)}>
      <div role="group" aria-label="Kind of rule" className="menu-bar grid grid-cols-3 gap-2">
        {SECTIONS.map((one) => {
          const on = RULES.filter((rule) => rule.kind === one.id && state.rules[rule.key]).length;
          return (
            <button key={one.id} type="button" aria-current={section === one.id ? "true" : undefined}
              onClick={() => { setSection(one.id); setHelp(null); }}
              style={{ "--tile": "#d23b34" } as CSSProperties}
              className="menu-tile flex items-center justify-center gap-2 px-2 pb-1.5 pt-0.5">
              <span className="grid size-8 place-items-center">
                {one.id === "agreement"
                  ? <img src={itemUrl("Journal")} alt="" className="sprite size-8" />
                  : <NavIcon name={one.id === "linking" ? "link" : "info"} className="size-7" />}
              </span>
              <span>{one.name} · {on}</span>
            </button>
          );
        })}
      </div>

      <div className="options-window">
        <p className="options-title"><Icon name={current.icon} className="size-5" />{current.name} options</p>
        <ul className="space-y-0.5 p-1.5">
        {RULES.filter((rule) => rule.kind === section).map((rule) => (
          <li key={rule.key} className={row}
            onMouseEnter={() => setHelp(rule.detail)} onFocus={() => setHelp(rule.detail)}>
            <span className="min-w-40 flex-1">{rule.title}</span>
            <span className="flex gap-1">
              {(rule.answers ? [[rule.answers[0], true], [rule.answers[1], false]] as const
                : [["On", true], ["Off", false]] as const).map(([text, value]) => (
                <Answer key={text} text={text} label={`${rule.title}: ${text}`}
                  chosen={state.rules[rule.key] === value}
                  onClick={() => state.rules[rule.key] !== value && change({ [rule.key]: value })} />
              ))}
            </span>
          </li>
        ))}
        {section === "limits" && (
          <li className={row} onMouseEnter={() => setHelp(CAP_HELP)} onFocus={() => setHelp(CAP_HELP)}>
            <span className="min-w-40 flex-1">Level cap</span>
            <span className="flex w-[10.25rem] items-center gap-1">
              <PixelArrow direction="left" label="Lower the level cap" onClick={() => setCap(cap - 1)} />
              <input type="number" min={0} max={100} aria-label="Level cap" key={cap} defaultValue={cap || ""}
                placeholder="None" onBlur={(event) => Number(event.target.value) !== cap && setCap(Math.round(Number(event.target.value) || 0))}
                onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
                className="h-10 w-0 min-w-0 flex-1 rounded-md border-[3px] border-[#3d445c] bg-white text-center text-[#c4332b] [appearance:textfield]" />
              <PixelArrow direction="right" label="Raise the level cap" onClick={() => setCap(cap + 1)} />
            </span>
          </li>
        )}
        </ul>
      </div>

      {/* The games explain the option under the cursor in a box like this. */}
      <p className="message-box min-h-16 px-4 py-2" aria-live="polite">{help ?? current.blurb}</p>
    </div>
  );
}
