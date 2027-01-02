// A way of playing as a round badge, after its name on the start page's cards: the same badge the app's run button has (a gravestone for a Nuzlocke, a chain for a Soul Link),
// so the site and the app use one picture for each (the owner, 2026-12-31: "an icon after the name or something").
import type { RunMode } from "../lib/modes";
import { Icon } from "../preview/icons";

export function ModeBadge({ mode }: { mode: RunMode }) {
  return (
    <span className="run-badge lp-badge" data-mode={mode} aria-hidden="true">
      <Icon name={mode === "nuzlocke" ? "grave" : "link"} className="size-6" />
    </span>
  );
}
