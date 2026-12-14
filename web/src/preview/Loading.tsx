// Every place the site waits looks the same (the owner, 2026-12-14: "i wish the loading the run and all loading animations were a lot better and cleaner and had some spirit"): a Poké Ball
// that rocks as a thrown one does, a flat shadow under it, and a line of words with dots that come one at a time (preview.css, `.ball`). Plain words, no exclamation marks.
import { useState, type CSSProperties } from "react";

type Kind =
  /** The whole page waiting (the run, the account): a window in the middle of the blue, as in the page before the script has arrived (index.html). */
  | "page"
  /** A window where a screen's own content will be. */
  | "panel"
  /** Just the ball and the words, in whatever box it is put in. */
  | "bare"
  /** On a line of text, small. */
  | "line";

/** `label` is what is being waited for, with no dots ("Loading the map"). `problem`, when there is one, is shown instead: it is why the wait will not end. */
export function Loading({ label, problem, kind = "panel" }: { label: string; problem?: string | null; kind?: Kind }) {
  // One clock for every loader on the page: a ball that is replaced by another carries on mid-rock, instead of starting over.
  const [phase] = useState<CSSProperties>(() => ({ "--phase": `-${Math.round(performance.now())}ms` }) as CSSProperties);
  if (problem) return <p role="status" className={`panel mx-auto max-w-xl p-6 text-center ${kind === "page" ? "mt-20" : ""}`}>{problem}</p>;
  const words = <>{label}<span aria-hidden className="loading-dots" /></>;
  const ball = (size: number) => <span aria-hidden className="ball" style={{ "--ball": `${size}px` } as CSSProperties} />;
  if (kind === "line") return <span role="status" className="loading-line" style={phase}>{ball(16)}<span>{words}</span></span>;
  const picture = <>{ball(kind === "panel" ? 48 : 64)}<span aria-hidden className="loading-shadow" /><p className="loading-text">{words}</p></>;
  if (kind === "page") return <div className="boot" role="status"><div className="panel loading" style={phase}>{picture}</div></div>;
  if (kind === "panel") return <div role="status" className="panel loading mx-auto max-w-xl px-6 py-5" style={phase}>{picture}</div>;
  return <div role="status" className="loading py-12" style={phase}>{picture}</div>;
}
