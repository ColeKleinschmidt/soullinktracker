import { useFolderSync } from "../hooks/useFolderSync";
import { useTracker } from "../hooks/useTracker";
import type { Run } from "../types";
import { Collection } from "./Collection";
import { ConnectPanel } from "./ConnectPanel";
import { PartnerRun } from "./PartnerRun";
import { RunBar } from "./RunBar";
import { Alert, Spinner } from "./ui";

export function RunView({ player, run, onChanged }: {
  player: string;
  run: Run;
  onChanged: () => Promise<void>;
}) {
  const sync = useFolderSync(player);
  const { state, error } = useTracker(onChanged);
  const partner = run.players.find((p) => !p.you);

  return (
    <>
      <RunBar run={run} onChanged={onChanged} />
      {error && <Alert tone="bad">{error} Retrying…</Alert>}
      <ConnectPanel sync={sync} tracker={state} />
      {state?.unreadable.length
        ? <Alert>Could not read: {state.unreadable.join(", ")}.</Alert>
        : null}
      {partner
        // The key starts afresh if someone else takes the partner's place.
        ? <PartnerRun key={partner.name} partner={partner} state={state} onChanged={onChanged} />
        : state
          ? <Collection pokemon={state.pokemon} />
          : <Spinner label="Loading your Pokémon…" />}
    </>
  );
}
