// One step of a set-up list: a number (or a tick once it is done), what it is, and, while it is the one to do, how to do it.
import type { ReactNode } from "react";
import { NavIcon } from "../preview/NavIcon";

export type StageState = "done" | "current" | "problem" | "upcoming";

/** A big button, for the one thing a step asks you to do (a link that looks like a button). */
export const BIG_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-lg border-2 border-ink bg-accent px-4 py-2 text-white shadow-[0_3px_0_#1c2947] hover:brightness-110 active:translate-y-0.5 active:shadow-none";

const BADGE: Record<StageState, string> = {
  done: "bg-soul text-white",
  current: "bg-warn-soft",
  problem: "bg-bad-soft",
  upcoming: "bg-raised text-muted",
};

export function Stage({ number, step, open, children }: {
  number: number;
  step: { title: string; detail: string; state: StageState };
  open: boolean;
  children?: ReactNode;
}) {
  return (
    <li className={`rounded-xl border-2 p-3 ${step.state === "current" || step.state === "problem" ? "border-ink bg-white" : "border-line bg-white/70"}`}>
      <div className="flex items-center gap-3">
        <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-lg border-2 border-ink ${BADGE[step.state]}`}>
          {step.state === "done" ? <NavIcon name="tick" className="size-[18px]" /> : number}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-lg">{step.title}</p>
          {step.detail && <p className={step.state === "problem" ? "text-bad" : "text-muted"}>{step.detail}</p>}
        </div>
      </div>
      {open && children && <div className="mt-3 space-y-3 sm:pl-11">{children}</div>}
    </li>
  );
}
