// The frame of the pages that come after signing in and before a run is open (setting one up, answering an invite): the start page's own look, a white page under the same header,
// so going from one to the next does not change the site (the owner, 2026-12-28: "i kind of also wish the run setup had more of the same visual style consistency as the main
// website appearance does"). The app's look, the game's windows and the blue backdrop, starts when the run opens.
import { useEffect, type ReactNode } from "react";
import { DEFAULTS, paintBackdrop } from "../preview/settings";
import type { User } from "../types";
import { Brand } from "./Brand";
import "./landing.css";

export function SetupFrame({ user, onSignOut, onBack, wide = true, children }: {
  user: User;
  onSignOut: () => void;
  /** Goes back to the runs the player already has, if they have any. */
  onBack?: () => void;
  /** The page's width: a form is wide, a single question is narrow. */
  wide?: boolean;
  children: ReactNode;
}) {
  useEffect(() => paintBackdrop(DEFAULTS.backdrop), []);
  // The app paints its own backdrop when it opens, so nothing has to be put back.
  useEffect(() => { document.body.style.background = "#fff"; }, []);
  return (
    <div className="lp">
      <header className="lp-top">
        <div className="lp-wrap tight">
          <Brand />
          <span className="lp-sp" />
          <span className="lp-who lp-muted">Signed in as {user.name}</span>
          {onBack && <button type="button" className="lp-btn alt sm" onClick={onBack}>Back to my runs</button>}
          <button type="button" className="lp-btn alt sm" onClick={onSignOut}>Log out</button>
        </div>
      </header>
      <main className={`lp-wrap lp-setup ${wide ? "" : "narrow"}`}>{children}</main>
    </div>
  );
}
