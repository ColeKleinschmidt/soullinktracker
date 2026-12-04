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
  /** What happens with the rule on, and with it off. */
  on: string;
  off: string;
  /** What the two choices are called, if not On and Off. */
  answers?: [on: string, off: string];
}

const RULES: Rule[] = [
  { key: "autoFall", kind: "linking", title: "Auto-mark deaths",
    on: "A pair is marked fallen the moment either Pokémon in it faints.",
    off: "Nothing falls by itself. You mark a pair fallen from its pair window." },
  { key: "ignoreEarlyDeaths", kind: "linking", title: "Ignore early deaths",
    on: "Faints before either of you has caught a second Pokémon don't count. Until then you only have your starters, and no Poké Balls to replace them.",
    off: "Every faint counts from the very start, starters included." },
  { key: "autoLink", kind: "linking", title: "Auto-link same area",
    on: "When you each have exactly one unlinked Pokémon from the same area, the two are linked for you.",
    off: "You link every pair yourself." },
  { key: "typeClause", kind: "linking", title: "Partner type clause",
    on: "Linked partners must have different primary types. Each team may still repeat types among its own Pokémon.",
    off: "Partners may share a type." },
  { key: "shinyExemption", kind: "linking", title: "Shiny type exemption",
    on: "A shiny Pokémon may link to a partner of any type, even when the type clause would stop it.",
    off: "Shiny Pokémon follow the type clause like all the others." },
  { key: "levelCapAuto", kind: "limits", title: "Level cap",
    on: "A level cap shows at the top of the Party screen: the highest level of the next key trainer you haven't beaten. Key trainers are the ones the story won't go past (gym leaders, Elite Four, champion, Team Galactic's bosses). It moves on by itself as you beat them.",
    off: "No level cap is shown." },
  { key: "dupesWarning", kind: "limits", title: "Duplicate warning",
    on: "You get a warning when you link an evolution family you have already linked.",
    off: "No warning for repeated families." },
  { key: "nicknameWarning", kind: "limits", title: "Nickname warning",
    on: "You get a warning when you link a Pokémon that has no nickname.",
    off: "No warning for Pokémon without nicknames." },
  { key: "firstEncounter", kind: "agreement", title: "First encounter only",
    on: "You promise to catch only the first Pokémon you meet in each area.",
    off: "You may catch any Pokémon you meet in an area." },
  { key: "staticsCount", kind: "agreement", title: "Static encounters",
    on: "Pokémon standing in the world, such as legendaries, may be used in the run.",
    off: "Pokémon standing in the world may not be used." },
  { key: "giftsCount", kind: "agreement", title: "Gift Pokémon",
    on: "Pokémon handed to you, such as starters and eggs, may be used in the run.",
    off: "Gift Pokémon may not be used." },
  { key: "tradesAllowed", kind: "agreement", title: "In-game trades",
    on: "Pokémon you get by trading with characters in the game may be used.",
    off: "Pokémon from in-game trades may not be used." },
  { key: "setMode", kind: "agreement", title: "Battle style", answers: ["Set", "Switch"],
    on: "You may not switch Pokémon for free when your opponent sends out their next one.",
    off: "You may switch Pokémon whenever your opponent sends out their next one." },
  { key: "noBattleItems", kind: "agreement", title: "No bag items in battle",
    on: "You may not use items from the bag during battles. Held items are still fine.",
    off: "Bag items may be used in battle." },
  { key: "wipeEndsRun", kind: "agreement", title: "Whiteout ends run",
    on: "If either of you whites out, the run is over for both of you.",
    off: "A whiteout does not end the run." },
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
  // The rule being pointed at, and whether its explanation fits below the row or has to open above it.
  const [help, setHelp] = useState<{ rule: Rule; style: CSSProperties } | null>(null);
  const explain = (rule: Rule, row: HTMLElement) => {
    // Fixed to the window, so the window's rounded frame can't cut it off.
    const box = row.getBoundingClientRect();
    const above = window.innerHeight - box.bottom < 200 && box.top > 200;
    setHelp({ rule, style: { left: box.left, width: box.width, ...(above ? { bottom: window.innerHeight - box.top + 4 } : { top: box.bottom + 4 }) } });
  };
  const change = (rules: Partial<Rules>) => dispatch({ type: "rules", rules });
  const cap = useCap();
  const row = "option-row flex flex-wrap items-center justify-between gap-x-2 px-3 py-0.5";
  const jump = (id: Kind) => document.getElementById(`rules-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="space-y-2" onMouseLeave={() => setHelp(null)}>
      {/* The three kinds of rule; each button jumps to where they are below. */}
      <div role="group" aria-label="Jump to a kind of rule" className="menu-bar grid grid-cols-3 gap-2">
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
              <li key={rule.key} className={`${row} relative`}
                onMouseEnter={(event) => explain(rule, event.currentTarget)} onFocus={(event) => explain(rule, event.currentTarget)}
                onBlur={() => setHelp(null)}>
                {/* Opens right at the rule, over the rows around it, so there is nothing to scroll to. */}
                {help?.rule === rule && (
                  <div role="status" style={help.style} className="message-box pointer-events-none fixed z-40 space-y-1 px-4 py-2 shadow-[0_6px_0_#10182c66]">
                    <p className="text-lg">{rule.title}</p>
                    <p><span className="mr-1 rounded bg-[#2f9e5b] px-1.5 text-white [text-shadow:none]">{rule.answers?.[0] ?? "On"}</span>{rule.on}</p>
                    <p><span className="mr-1 rounded bg-[#8a93ab] px-1.5 text-white [text-shadow:none]">{rule.answers?.[1] ?? "Off"}</span>{rule.off}</p>
                  </div>
                )}
                <span className="flex min-w-40 flex-1 items-center gap-2">
                  {rule.title}
                  {rule.key === "levelCapAuto" && (
                    <span title="Set by the next key trainer. It can't be changed by hand."
                      aria-label={cap ? `Level cap ${cap.cap}, locked` : "No level cap yet"}
                      className="grid min-w-10 place-items-center rounded-md border-2 border-ink bg-[#cca832] px-2 leading-6 text-[#1b2540] [text-shadow:none]">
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

    </div>
  );
}
