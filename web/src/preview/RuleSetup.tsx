// Asked at the start of a run, before anything is linked. The rules can be
// changed later from the settings menu.
import { Dialog } from "../components/ui";
import { PARTNER } from "./data";
import { Icon } from "./icons";
import { Button, Pokeball, usePreview } from "./parts";
import { isSolo } from "./store";
import { RulesPage } from "./RulesPage";

export function RuleSetup({ onLater }: { onLater: () => void }) {
  const { state, dispatch } = usePreview();
  return (
    <Dialog label="Set your rules" onClose={onLater}
      className="sheet overflow-hidden rounded-2xl border-[3px]! border-ink! bg-surface! text-ink!">
      <div className="nav-title flex items-center gap-2 px-4 py-2"><Pokeball className="size-6" /><h2 className="text-3xl">Set your rules</h2></div>
      <div className="max-h-[calc(100dvh-9rem)] space-y-2 overflow-y-auto p-3">
        <p className="message-box px-4 py-1.5">
          <b>{state.runName}</b> is just beginning!{" "}
          {isSolo(state) ? "Choose the rules you will play by." : `Agree on the rules with ${PARTNER}.`}
          {" "}You can change them later in Settings.
        </p>
        <RulesPage />
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t-[3px] border-ink bg-raised p-3">
        <Button onClick={onLater}>Decide later</Button>
        <Button variant="primary" onClick={() => dispatch({ type: "startRun" })}>
          <Icon name="check" />Start the run
        </Button>
      </div>
    </Dialog>
  );
}
