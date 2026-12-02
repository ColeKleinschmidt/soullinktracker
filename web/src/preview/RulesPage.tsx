// The run's soul link rules, set out like the games' Options menu: a row for each
// rule, a Poké Ball marking the choice, and a message box that explains the row
// you're on.
import { useState, type CSSProperties } from "react";
import { itemUrl } from "../lib/sprites";
import { NavIcon } from "./NavIcon";
import type { Rules } from "./data";
import { Icon, type IconName } from "./icons";
import { useCap } from "./levelCap";
import { Pokeball, usePreview } from "./parts";

type Flag = Exclude<keyof Rules, "levelCap">;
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
  { key: "levelCapAuto", kind: "limits", title: "Level cap",
    detail: "The cap is the highest level of the next key trainer you haven't beaten: gym leaders, the Elite Four, the champion and Team Galactic's bosses, the ones the story won't go past. It moves on by itself as you beat them, and shows at the top of the party screen." },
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
  const [help, setHelp] = useState<string | null>(null);
  const change = (rules: Partial<Rules>) => dispatch({ type: "rules", rules });
  const cap = useCap();
  const row = "option-row flex flex-wrap items-center justify-between gap-x-2 px-3 py-0.5";
  const jump = (id: Kind) => document.getElementById(`rules-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="space-y-2" onMouseLeave={() => setHelp(null)}>
      {/* The three kinds of rule; each button jumps to where they are below. */}
      <div role="group" aria-label="Jump to a kind of rule" className="menu-bar sticky top-0 z-10 grid grid-cols-3 gap-2">
        {SECTIONS.map((one) => {
          const on = RULES.filter((rule) => rule.kind === one.id && state.rules[rule.key]).length;
          return (
            <button key={one.id} type="button" onClick={() => jump(one.id)}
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

      {SECTIONS.map((one) => (
        <div key={one.id} id={`rules-${one.id}`} className="options-window scroll-mt-20">
          <p className="options-title"><Icon name={one.icon} className="size-5" />{one.name} options</p>
          <ul className="space-y-0.5 p-1.5">
            {RULES.filter((rule) => rule.kind === one.id).map((rule) => (
              <li key={rule.key} className={row}
                onMouseEnter={() => setHelp(rule.detail)} onFocus={() => setHelp(rule.detail)}>
                <span className="flex min-w-40 flex-1 items-center gap-2">
                  {rule.title}
                  {rule.key === "levelCapAuto" && (
                    <span title="Set by the next key trainer. It can't be changed by hand."
                      aria-label={cap ? `Level cap ${cap.cap}, locked` : "No level cap yet"}
                      className="grid min-w-10 place-items-center rounded-md border-2 border-ink bg-white px-2 leading-6 text-ink">
                      {cap ? cap.cap : "–"}
                    </span>
                  )}
                </span>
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
          </ul>
        </div>
      ))}

      {/* The games explain the option under the cursor in a box like this. It stays in view. */}
      <p className="message-box sticky bottom-0 min-h-16 px-4 py-2" aria-live="polite">
        {help ?? "Point at a rule to read what it does."}
      </p>
    </div>
  );
}
