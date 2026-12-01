import type { ReactNode } from "react";
import { partnerNotice } from "../lib/partner";
import type { PartnerState, Pokemon, User } from "../types";
import { Collection } from "./Collection";
import { Alert, Spinner } from "./ui";

export function PartnerView({ partner, state, error, linkLabels, renderLink }: {
  partner: User;
  state: PartnerState | null;
  error: string | null;
  linkLabels?: Map<string, string>;
  renderLink: (mon: Pokemon) => ReactNode;
}) {
  const notice = state && partnerNotice(state.status, state.pokemon.length, partner.name);

  return (
    <div className="space-y-4">
      {error && <Alert tone="bad">{error} Retrying…</Alert>}
      {notice && <Alert>{notice}</Alert>}
      {state?.status === "ok" && !error && (
        <p role="status" className="flex items-center gap-2 px-1 text-sm">
          <span className="size-2 rounded-full bg-good shadow-[0_0_8px] shadow-good" />
          Live
          {state.trainer && (
            <span className="text-muted">
              · Trainer {state.trainer.name} (ID {state.trainer.id})
            </span>
          )}
        </p>
      )}
      {state
        ? <Collection pokemon={state.pokemon} owner={partner.name}
            linkLabels={linkLabels} renderLink={renderLink} />
        : <Spinner label={`Loading ${partner.name}'s Pokémon…`} />}
    </div>
  );
}
